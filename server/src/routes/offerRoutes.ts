import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import type {
  OfferRecord,
  VerificationResultResponse,
  VerificationVerdict,
} from '../../../shared/types.js';
import { config } from '../config.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { noStoreMiddleware } from '../middleware/cacheControl.js';
import {
  computeCompanyHmac,
  computeOfferHmac,
  generateId,
  verifyRecordHmac,
} from '../security/crypto.js';
import { PdfValidationError, inspectAndHashPdf } from '../security/pdf.js';
import {
  OfferIssueBaseSchema,
  OfferIssueSchema,
  normalizeDomain,
  normalizeEmail,
  parsePaginationQuery,
  validateOfferDates,
} from '../security/validators.js';
import { runRiskAndAiPipeline, type AiAnalyzer } from '../services/riskDetection.js';
import { StoreConflictError, StoreNotFoundError } from '../store/sqliteStore.js';
import type { DataStore } from '../store/types.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: config.maxPdfBytes + 1024, // allow inspectAndHashPdf to return clean 413 message
    files: 1,
  },
});

const RevokeSchema = z.object({
  reason: z.string().trim().min(5).max(500),
});

export function createOfferRoutes(
  store: DataStore,
  authMiddleware: ReturnType<typeof import('../middleware/auth.js').createAuthMiddleware>,
  aiAnalyzer: AiAnalyzer,
  verifyLimiter: ReturnType<typeof import('express-rate-limit').default>
) {
  const router = Router();
  router.use(noStoreMiddleware);

  function getMulterFile(req: AuthenticatedRequest): Buffer | null {
    return req.file?.buffer ?? null;
  }

  // HR: Issue a new offer with exact SHA-256 PDF hash
  router.post(
    '/',
    authMiddleware.requireAuth,
    authMiddleware.requireActiveIssuer,
    upload.single('pdf'),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const issuer = req.user!;
        const company = req.activeCompany!;

        const pdfBuffer = getMulterFile(req);
        if (!pdfBuffer) {
          res.status(400).json({ error: 'Final offer PDF file is required.', code: 'MISSING_PDF' });
          return;
        }

        const parsedBody = OfferIssueSchema.safeParse(req.body);
        if (!parsedBody.success) {
          res.status(400).json({
            error: 'Invalid offer metadata.',
            details: parsedBody.error.flatten(),
          });
          return;
        }

        const dateErr = validateOfferDates(parsedBody.data.issuanceDate, parsedBody.data.expiryDate);
        if (dateErr) {
          res.status(400).json({ error: dateErr, code: 'INVALID_DATES' });
          return;
        }

        const pdfMeta = await inspectAndHashPdf(pdfBuffer, { skipTextExtraction: true });
        const now = new Date().toISOString();
        const offerId = generateId('offer');
        const candidateEmailNormalized = normalizeEmail(parsedBody.data.candidateEmail);

        const offer: OfferRecord = {
          id: offerId,
          companyId: company.id,
          companyName: company.name,
          companyDomain: company.domain,
          offerReference: parsedBody.data.offerReference,
          candidateName: parsedBody.data.candidateName,
          candidateEmail: parsedBody.data.candidateEmail.trim(),
          candidateEmailNormalized,
          roleTitle: parsedBody.data.roleTitle,
          baseSalary: parsedBody.data.baseSalary,
          bonus: parsedBody.data.bonus,
          ctc: parsedBody.data.ctc,
          currency: parsedBody.data.currency.toUpperCase(),
          joiningDate: parsedBody.data.joiningDate,
          issuanceDate: parsedBody.data.issuanceDate,
          expiryDate: parsedBody.data.expiryDate,
          status: 'ACTIVE',
          currentVersion: 1,
          currentPdfSha256: pdfMeta.sha256,
          issuedByUid: issuer.uid,
          issuedByEmail: issuer.email,
          versions: [
            {
              version: 1,
              pdfSha256: pdfMeta.sha256,
              roleTitle: parsedBody.data.roleTitle,
              baseSalary: parsedBody.data.baseSalary,
              bonus: parsedBody.data.bonus,
              ctc: parsedBody.data.ctc,
              currency: parsedBody.data.currency.toUpperCase(),
              joiningDate: parsedBody.data.joiningDate,
              issuanceDate: parsedBody.data.issuanceDate,
              expiryDate: parsedBody.data.expiryDate,
              issuedByUid: issuer.uid,
              issuedByEmail: issuer.email,
              createdAt: now,
            },
          ],
          integrityHmac: computeOfferHmac(config.hmacSecret, {
            id: offerId,
            companyId: company.id,
            offerReference: parsedBody.data.offerReference,
            candidateEmailNormalized,
            currentVersion: 1,
            currentPdfSha256: pdfMeta.sha256,
            status: 'ACTIVE',
            issuanceDate: parsedBody.data.issuanceDate,
            expiryDate: parsedBody.data.expiryDate,
          }),
          createdAt: now,
          updatedAt: now,
        };

        const created = await store.createOfferAtomic({
          offer,
          auditLog: {
            id: generateId('audit'),
            actorUid: issuer.uid,
            actorEmail: issuer.email,
            actorRole: issuer.role,
            action: 'OFFER_ISSUED',
            targetType: 'OFFER',
            targetId: offerId,
            companyId: company.id,
            metadata: {
              offerReference: offer.offerReference,
              pdfSha256Prefix: pdfMeta.sha256.slice(0, 12),
            },
            createdAt: now,
          },
        });

        res.status(201).json({ offer: created });
      } catch (err) {
        if (err instanceof PdfValidationError) {
          res.status(err.statusCode).json({ error: err.message, code: err.code });
          return;
        }
        if (err instanceof StoreConflictError) {
          res.status(409).json({ error: err.message, code: err.code });
          return;
        }
        next(err);
      }
    }
  );

  // HR: Revise an existing offer (immutable version history; supersedes previous PDF hash)
  router.post(
    '/:offerId/revise',
    authMiddleware.requireAuth,
    authMiddleware.requireActiveIssuer,
    upload.single('pdf'),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const issuer = req.user!;
        const company = req.activeCompany!;
        const offerId = String(req.params.offerId);

        const existing = await store.getOfferById(offerId);
        if (!existing || existing.companyId !== company.id) {
          res.status(404).json({ error: 'Offer not found for your company.', code: 'NOT_FOUND' });
          return;
        }

        const pdfBuffer = getMulterFile(req);
        if (!pdfBuffer) {
          res.status(400).json({ error: 'Revised offer PDF file is required.', code: 'MISSING_PDF' });
          return;
        }

        const parsedBody = OfferIssueBaseSchema.partial().safeParse(req.body);
        if (!parsedBody.success) {
          res.status(400).json({ error: 'Invalid revision fields.', details: parsedBody.error.flatten() });
          return;
        }

        const nextIssuanceDate = parsedBody.data.issuanceDate ?? existing.issuanceDate;
        const nextExpiryDate = parsedBody.data.expiryDate ?? existing.expiryDate;
        const revDateErr = validateOfferDates(nextIssuanceDate, nextExpiryDate);
        if (revDateErr) {
          res.status(400).json({ error: revDateErr, code: 'INVALID_DATES' });
          return;
        }

        const nextBaseSalary = parsedBody.data.baseSalary ?? existing.baseSalary;
        const nextCtc = parsedBody.data.ctc ?? existing.ctc;
        if (nextCtc < nextBaseSalary) {
          res.status(400).json({
            error: 'Total CTC cannot be less than base salary.',
            code: 'INVALID_COMPENSATION',
          });
          return;
        }

        const pdfMeta = await inspectAndHashPdf(pdfBuffer, { skipTextExtraction: true });
        const now = new Date().toISOString();
        const nextVersionNum = existing.currentVersion + 1;

        const newVersion = {
          version: nextVersionNum,
          pdfSha256: pdfMeta.sha256,
          roleTitle: parsedBody.data.roleTitle ?? existing.roleTitle,
          baseSalary: nextBaseSalary,
          bonus: parsedBody.data.bonus ?? existing.bonus,
          ctc: nextCtc,
          currency: (parsedBody.data.currency ?? existing.currency).toUpperCase(),
          joiningDate: parsedBody.data.joiningDate ?? existing.joiningDate,
          issuanceDate: nextIssuanceDate,
          expiryDate: nextExpiryDate,
          issuedByUid: issuer.uid,
          issuedByEmail: issuer.email,
          revisionReason: parsedBody.data.revisionReason || 'Updated offer terms issued by HR.',
          createdAt: now,
        };

        const updated = await store.reviseOfferAtomic({
          offerId,
          companyId: company.id,
          newVersion,
          updatedOfferFields: {
            integrityHmac: computeOfferHmac(config.hmacSecret, {
              id: offerId,
              companyId: company.id,
              offerReference: existing.offerReference,
              candidateEmailNormalized: existing.candidateEmailNormalized,
              currentVersion: nextVersionNum,
              currentPdfSha256: pdfMeta.sha256,
              status: 'ACTIVE',
              issuanceDate: nextIssuanceDate,
              expiryDate: nextExpiryDate,
            }),
          },
          auditLog: {
            id: generateId('audit'),
            actorUid: issuer.uid,
            actorEmail: issuer.email,
            actorRole: issuer.role,
            action: 'OFFER_REVISED',
            targetType: 'OFFER',
            targetId: offerId,
            companyId: company.id,
            metadata: {
              offerReference: existing.offerReference,
              newVersion: nextVersionNum,
              pdfSha256Prefix: pdfMeta.sha256.slice(0, 12),
            },
            createdAt: now,
          },
        });

        res.json({ offer: updated });
      } catch (err) {
        if (err instanceof PdfValidationError) {
          res.status(err.statusCode).json({ error: err.message, code: err.code });
          return;
        }
        if (err instanceof StoreConflictError) {
          res.status(409).json({ error: err.message, code: err.code });
          return;
        }
        if (err instanceof StoreNotFoundError) {
          res.status(404).json({ error: err.message, code: 'NOT_FOUND' });
          return;
        }
        next(err);
      }
    }
  );

  // HR: Revoke an offer (also invalidates all active salary shares)
  router.post(
    '/:offerId/revoke',
    authMiddleware.requireAuth,
    authMiddleware.requireActiveIssuer,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const issuer = req.user!;
        const company = req.activeCompany!;
        const offerId = String(req.params.offerId);

        const parsed = RevokeSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Revocation reason (min 5 chars) is required.' });
          return;
        }

        const now = new Date().toISOString();
        const updated = await store.revokeOfferAtomic({
          offerId,
          companyId: company.id,
          reason: parsed.data.reason,
          revokedAt: now,
          auditLog: {
            id: generateId('audit'),
            actorUid: issuer.uid,
            actorEmail: issuer.email,
            actorRole: issuer.role,
            action: 'OFFER_REVOKED',
            targetType: 'OFFER',
            targetId: offerId,
            companyId: company.id,
            metadata: { reason: parsed.data.reason },
            createdAt: now,
          },
        });

        res.json({ offer: updated });
      } catch (err) {
        if (err instanceof StoreConflictError) {
          res.status(409).json({ error: err.message, code: err.code });
          return;
        }
        if (err instanceof StoreNotFoundError) {
          res.status(404).json({ error: err.message, code: 'NOT_FOUND' });
          return;
        }
        next(err);
      }
    }
  );

  async function syncExpiredOffers(offers: OfferRecord[]): Promise<OfferRecord[]> {
    const today = new Date().toISOString().slice(0, 10);
    return Promise.all(
      offers.map((offer) =>
        offer.status === 'ACTIVE' && offer.expiryDate < today
          ? store.markOfferExpiredIfNeeded(offer.id, offer).then((updated) => updated || offer)
          : Promise.resolve(offer)
      )
    );
  }

  // HR / Company Admin: list issued offers for their company
  router.get(
    '/issued',
    authMiddleware.requireAuth,
    authMiddleware.requireActiveIssuer,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const company = req.activeCompany!;
        const offers = await store.listOffersByCompany(company.id, parsePaginationQuery(req.query));
        res.json({ offers: await syncExpiredOffers(offers) });
      } catch (err) {
        next(err);
      }
    }
  );

  // Candidate: list offers belonging ONLY to the authenticated candidate's verified email
  router.get('/my', authMiddleware.requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const user = req.user!;
      const offers = await store.listOffersByCandidateEmail(
        user.email.toLowerCase(),
        parsePaginationQuery(req.query)
      );
      res.json({ offers: await syncExpiredOffers(offers) });
    } catch (err) {
      next(err);
    }
  });

  // Candidate or Company Issuer: get private offer details (strict IDOR/BOLA protection)
  router.get('/:offerId', authMiddleware.requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const user = req.user!;
      const offerId = String(req.params.offerId);
      const offer = await store.markOfferExpiredIfNeeded(offerId);
      if (!offer) {
        res.status(404).json({ error: 'Offer not found.', code: 'NOT_FOUND' });
        return;
      }

      const isCandidateOwner = offer.candidateEmailNormalized === user.email.toLowerCase();
      const isCompanyIssuer =
        (user.role === 'HR' || user.role === 'COMPANY_ADMIN') && user.companyId === offer.companyId;

      if (!isCandidateOwner && !isCompanyIssuer) {
        res.status(403).json({
          error: 'You are not authorized to view this private offer record.',
          code: 'FORBIDDEN',
        });
        return;
      }

      const company = await store.getCompanyById(offer.companyId);
      res.json({ offer, companyStatus: company?.status || 'UNKNOWN' });
    } catch (err) {
      next(err);
    }
  });

  /**
   * Candidate Offer Verification Endpoint
   * Exact SHA-256 match is the ONLY route to VERIFIED.
   * Reference number is strictly a lookup key for distinguishing NOT_ORIGINAL vs UNVERIFIED,
   * and private fields are NEVER returned unless authenticated user's verified email matches candidateEmail.
   */
  router.post(
    '/verify',
    verifyLimiter,
    authMiddleware.optionalAuth,
    upload.single('pdf'),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const pdfBuffer = getMulterFile(req);
        if (!pdfBuffer) {
          res.status(400).json({ error: 'Offer PDF file is required.', code: 'MISSING_PDF' });
          return;
        }

        const offerReference =
          typeof req.body?.offerReference === 'string' ? req.body.offerReference.trim() : '';
        const companyDomain =
          typeof req.body?.companyDomain === 'string'
            ? normalizeDomain(req.body.companyDomain)
            : '';
        const senderEmail =
          typeof req.body?.senderEmail === 'string' ? req.body.senderEmail.trim() : '';
        const includeAi = req.body?.includeAi !== 'false';

        const pdfMeta = await inspectAndHashPdf(pdfBuffer);

        let verdict: VerificationVerdict = 'UNVERIFIED';
        let explanation =
          'No matching authenticated issuer record was found for this PDF SHA-256 hash.';
        let coldStartGuidance: string | undefined;
        let matchedOffer: OfferRecord | null = null;
        let companyStatus: 'PENDING' | 'APPROVED' | 'REJECTED' | 'SUSPENDED' = 'PENDING';

        const hmacCheckEnabled = Boolean(process.env.APP_HMAC_SECRET) || config.nodeEnv === 'production';

        // 1. Exact SHA-256 lookup across all versions
        const versionMatch = await store.findOfferVersionBySha256(pdfMeta.sha256);

        if (versionMatch) {
          const [expChecked, company, issuerHr, issuerUser] = await Promise.all([
            store.markOfferExpiredIfNeeded(versionMatch.offer.id, versionMatch.offer),
            store.getCompanyById(versionMatch.offer.companyId),
            store.getHrMember(versionMatch.offer.companyId, versionMatch.offer.issuedByUid),
            req.user && req.user.uid === versionMatch.offer.issuedByUid
              ? Promise.resolve(req.user)
              : store.getUserByUid(versionMatch.offer.issuedByUid),
          ]);
          matchedOffer = expChecked || versionMatch.offer;
          companyStatus = company?.status ?? 'SUSPENDED';
          const isCompanyAdminIssuer = Boolean(
            company &&
              company.adminUid === matchedOffer.issuedByUid &&
              issuerUser &&
              issuerUser.role === 'COMPANY_ADMIN' &&
              issuerUser.companyId === company.id
          );
          const hrSuspended =
            !isCompanyAdminIssuer &&
            (!issuerHr ||
              issuerHr.status !== 'ACTIVE' ||
              !issuerUser ||
              issuerUser.role !== 'HR' ||
              issuerUser.hrStatus !== 'ACTIVE');

          const companyIntegrityOk =
            !hmacCheckEnabled ||
            (company &&
              verifyRecordHmac(
                config.hmacSecret,
                {
                  type: 'COMPANY_V1',
                  id: company.id,
                  domain: company.domain.toLowerCase(),
                  status: company.status,
                  adminUid: company.adminUid,
                },
                company.integrityHmac
              ));

          const offerIntegrityOk =
            !hmacCheckEnabled ||
            verifyRecordHmac(
              config.hmacSecret,
              {
                type: 'OFFER_V1',
                id: matchedOffer.id,
                companyId: matchedOffer.companyId,
                offerReference: matchedOffer.offerReference,
                candidateEmailNormalized: matchedOffer.candidateEmailNormalized,
                currentVersion: matchedOffer.currentVersion,
                currentPdfSha256: matchedOffer.currentPdfSha256,
                status: matchedOffer.status,
                issuanceDate: matchedOffer.issuanceDate,
                expiryDate: matchedOffer.expiryDate,
              },
              matchedOffer.integrityHmac
            );

          if (!companyIntegrityOk || !offerIntegrityOk) {
            verdict = 'ISSUER_SUSPENDED';
            explanation =
              'Offer or issuer record failed server-side integrity verification. Contact OfferTrust support.';
          } else if (companyStatus !== 'APPROVED' || hrSuspended) {
            verdict = 'ISSUER_SUSPENDED';
            explanation =
              companyStatus !== 'APPROVED'
                ? `The issuing company's verification status is currently ${companyStatus}.`
                : 'The HR account that issued this offer is currently suspended or deactivated.';
          } else if (matchedOffer.status === 'REVOKED') {
            verdict = 'REVOKED';
            explanation =
              'This offer PDF matches a registered record, but the issuer has REVOKED this offer.';
          } else if (versionMatch.version.version < matchedOffer.currentVersion) {
            verdict = 'REVISED';
            explanation = `This PDF matches version v${versionMatch.version.version}, which has been superseded by v${matchedOffer.currentVersion}. Request the latest PDF from your HR contact.`;
          } else if (matchedOffer.status === 'EXPIRED') {
            verdict = 'EXPIRED';
            explanation = `This offer expired on ${matchedOffer.expiryDate}.`;
          } else {
            verdict = 'VERIFIED';
            explanation =
              'Exact SHA-256 cryptographic hash matches an active offer record issued by an approved employer.';
          }
        } else if (offerReference && companyDomain) {
          // 2. Scoped Reference + Company Domain lookup ONLY to inform NOT_ORIGINAL — never grants VERIFIED
          //    and never leaks company/date metadata unless exact hash matched or authenticated owner.
          const refOffer = await store.getOfferByReference(offerReference, companyDomain);
          if (refOffer) {
            const [expChecked, company] = await Promise.all([
              store.markOfferExpiredIfNeeded(refOffer.id, refOffer),
              store.getCompanyById(refOffer.companyId),
            ]);
            matchedOffer = expChecked || refOffer;
            companyStatus = company?.status ?? 'SUSPENDED';

            if (matchedOffer.status === 'REVOKED') {
              verdict = 'REVOKED';
              explanation =
                'The referenced offer record has been REVOKED by the issuer, and the uploaded PDF hash does not match.';
            } else {
              verdict = 'NOT_ORIGINAL';
              explanation =
                'An offer record exists for the supplied reference and domain, but the uploaded PDF SHA-256 hash does NOT match the issuer’s record. Note: Re-saving, printing to PDF, or adding annotations alters the file hash and does not automatically prove fraud — ask HR to verify or resend the original file.';
            }
          }
        }

        if (verdict === 'UNVERIFIED') {
          coldStartGuidance =
            offerReference && !companyDomain
              ? 'UNVERIFIED: When checking by offer reference, also provide the employer’s corporate domain. Note that UNVERIFIED does not automatically mean fraudulent — many employers are not yet registered.'
              : 'UNVERIFIED does not automatically mean this offer is fraudulent. Most employers are not yet registered on OfferTrust. You can review deterministic risk checks below or invite the employer to register.';
        }

        const isAuthorizedOwner = Boolean(
          matchedOffer &&
            req.user &&
            req.user.email.toLowerCase() === matchedOffer.candidateEmailNormalized
        );

        const canExposeRecordSummary = Boolean(versionMatch) || isAuthorizedOwner;

        const riskResult = await runRiskAndAiPipeline({
          store,
          aiAnalyzer,
          extractedText: pdfMeta.extractedText,
          senderEmail: senderEmail || undefined,
          verdict,
          ownerOffer: isAuthorizedOwner && matchedOffer ? matchedOffer : undefined,
          includeAi,
        });

        // Never leak candidate PII, salary, or unauthenticated issuer metadata!
        const response: VerificationResultResponse = {
          verdict,
          explanation,
          coldStartGuidance,
          uploadedPdfSha256: pdfMeta.sha256,
          pageCount: pdfMeta.pageCount,
          fileSizeBytes: pdfMeta.sizeBytes,
          isAuthorizedOwner,
          publicRecordSummary:
            matchedOffer && verdict !== 'UNVERIFIED'
              ? {
                  companyName: canExposeRecordSummary ? matchedOffer.companyName : undefined,
                  status: matchedOffer.status,
                  companyStatus,
                  issuanceDate: canExposeRecordSummary ? matchedOffer.issuanceDate : undefined,
                  expiryDate: canExposeRecordSummary ? matchedOffer.expiryDate : undefined,
                  currentVersion: canExposeRecordSummary ? matchedOffer.currentVersion : undefined,
                  isDemo: matchedOffer.isDemo,
                }
              : undefined,
          privateOfferDetails: isAuthorizedOwner && matchedOffer ? matchedOffer : undefined,
          deterministicSignals: riskResult.deterministicSignals,
          blacklistMatches: riskResult.blacklistMatches,
          aiAnalysis: riskResult.aiAnalysis,
        };

        res.json(response);
      } catch (err) {
        if (err instanceof PdfValidationError) {
          res.status(err.statusCode).json({ error: err.message, code: err.code });
          return;
        }
        next(err);
      }
    }
  );

  return router;
}
