import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import type { OfferRecord } from '../../../shared/types.js';
import { config } from '../config.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { noStoreMiddleware } from '../middleware/cacheControl.js';
import {
  computeOfferHmac,
  generateId,
} from '../security/crypto.js';
import { inspectAndHashPdf } from '../security/pdf.js';
import {
  OfferIssueBaseSchema,
  OfferIssueSchema,
  normalizeEmail,
  parsePaginationQuery,
  validateOfferDates,
} from '../security/validators.js';
import { type AiAnalyzer } from '../services/riskDetection.js';
import { verifyUploadedOffer } from '../services/verificationService.js';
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
    asyncHandler<AuthenticatedRequest>(async (req, res) => {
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
    })
  );

  // HR: Revise an existing offer (immutable version history; supersedes previous PDF hash)
  router.post(
    '/:offerId/revise',
    authMiddleware.requireAuth,
    authMiddleware.requireActiveIssuer,
    upload.single('pdf'),
    asyncHandler<AuthenticatedRequest>(async (req, res) => {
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
    })
  );

  // HR: Revoke an offer (also invalidates all active salary shares)
  router.post(
    '/:offerId/revoke',
    authMiddleware.requireAuth,
    authMiddleware.requireActiveIssuer,
    asyncHandler<AuthenticatedRequest>(async (req, res) => {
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
    })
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
    asyncHandler<AuthenticatedRequest>(async (req, res) => {
      const company = req.activeCompany!;
      const offers = await store.listOffersByCompany(company.id, parsePaginationQuery(req.query));
      res.json({ offers: await syncExpiredOffers(offers) });
    })
  );

  // Candidate: list offers belonging ONLY to the authenticated candidate's verified email
  router.get(
    '/my',
    authMiddleware.requireAuth,
    asyncHandler<AuthenticatedRequest>(async (req, res) => {
      const user = req.user!;
      const offers = await store.listOffersByCandidateEmail(
        user.email.toLowerCase(),
        parsePaginationQuery(req.query)
      );
      res.json({ offers: await syncExpiredOffers(offers) });
    })
  );

  // Candidate or Company Issuer: get private offer details (strict IDOR/BOLA protection)
  router.get(
    '/:offerId',
    authMiddleware.requireAuth,
    asyncHandler<AuthenticatedRequest>(async (req, res) => {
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
    })
  );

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
    asyncHandler<AuthenticatedRequest>(async (req, res) => {
      const pdfBuffer = getMulterFile(req);
      if (!pdfBuffer) {
        res.status(400).json({ error: 'Offer PDF file is required.', code: 'MISSING_PDF' });
        return;
      }

      const response = await verifyUploadedOffer({
        store,
        aiAnalyzer,
        pdfBuffer,
        offerReference: typeof req.body?.offerReference === 'string' ? req.body.offerReference : '',
        companyDomain: typeof req.body?.companyDomain === 'string' ? req.body.companyDomain : '',
        senderEmail: typeof req.body?.senderEmail === 'string' ? req.body.senderEmail : '',
        includeAi: req.body?.includeAi !== 'false',
        viewer: req.user,
      });

      res.json(response);
    })
  );

  return router;
}
