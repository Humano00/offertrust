import { Router } from 'express';
import { z } from 'zod';
import type { SharedOfferPublicView } from '../../../shared/types.js';
import { config } from '../config.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { noStoreMiddleware } from '../middleware/cacheControl.js';
import {
  generateDemoOtp,
  generateId,
  generateShareToken,
  safeTimingEqual,
  sha256String,
} from '../security/crypto.js';
import {
  CreateShareSchema,
  normalizeEmail,
  parsePaginationQuery,
} from '../security/validators.js';
import { StoreConflictError, StoreNotFoundError } from '../store/sqliteStore.js';
import type { DataStore } from '../store/types.js';

const RecipientVerifySchema = z.object({
  recipientEmail: z.string().trim().email().optional(),
  demoOtp: z.string().trim().max(12).optional(),
});

export function createShareRoutes(
  store: DataStore,
  authMiddleware: ReturnType<typeof import('../middleware/auth.js').createAuthMiddleware>,
  shareViewLimiter: ReturnType<typeof import('express-rate-limit').default>
) {
  const router = Router();
  router.use(noStoreMiddleware);

  // Candidate: create a private salary share bound to the current active offer version
  router.post('/', authMiddleware.requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const user = req.user!;
      const parsed = CreateShareSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid salary share parameters.', details: parsed.error.flatten() });
        return;
      }

      const offer = await store.markOfferExpiredIfNeeded(parsed.data.offerId);
      if (!offer) {
        res.status(404).json({ error: 'Offer not found.', code: 'NOT_FOUND' });
        return;
      }

      if (offer.candidateEmailNormalized !== user.email.toLowerCase()) {
        res.status(403).json({
          error: 'Only the verified candidate owner can share details of this offer.',
          code: 'FORBIDDEN',
        });
        return;
      }

      if (offer.status !== 'ACTIVE') {
        res.status(409).json({
          error: `Cannot share an offer with status ${offer.status}.`,
          code: 'OFFER_NOT_ACTIVE',
        });
        return;
      }

      const [company, hrMemberCheck, issuerUserCheck] = await Promise.all([
        store.getCompanyById(offer.companyId),
        store.getHrMember(offer.companyId, offer.issuedByUid),
        store.getUserByUid(offer.issuedByUid),
      ]);
      if (!company || company.status !== 'APPROVED') {
        res.status(409).json({
          error: 'Cannot share an offer whose issuer company is not approved.',
          code: 'ISSUER_NOT_APPROVED',
        });
        return;
      }
      const isCompanyAdminIssuerCheck = Boolean(
        company.adminUid === offer.issuedByUid &&
          issuerUserCheck &&
          issuerUserCheck.role === 'COMPANY_ADMIN' &&
          issuerUserCheck.companyId === company.id
      );
      if (
        !isCompanyAdminIssuerCheck &&
        (!hrMemberCheck ||
          hrMemberCheck.status !== 'ACTIVE' ||
          !issuerUserCheck ||
          issuerUserCheck.role !== 'HR' ||
          issuerUserCheck.hrStatus !== 'ACTIVE')
      ) {
        res.status(409).json({
          error: 'Cannot share an offer whose issuing HR account is suspended.',
          code: 'ISSUER_SUSPENDED',
        });
        return;
      }

      const rawToken = generateShareToken(); // 256-bit random token
      const tokenHash = sha256String(rawToken);
      const now = new Date();
      const expiresAt = new Date(
        now.getTime() + parsed.data.expiresInDays * 24 * 60 * 60 * 1000
      ).toISOString();

      // In local-demo mode only, generate a demo recipient verification code returned ONLY to the creator
      const demoOtp = config.mode === 'local-demo' ? generateDemoOtp() : undefined;
      const shareId = generateId('share');

      const created = await store.createSalaryShare(
        {
          id: shareId,
          tokenHash,
          offerId: offer.id,
          offerVersion: offer.currentVersion,
          ownerUid: user.uid,
          ownerEmail: user.email,
          recipientEmail: normalizeEmail(parsed.data.recipientEmail),
          allowedFields: Array.from(new Set(parsed.data.allowedFields)),
          expiresAt,
          revoked: false,
          accessCount: 0,
          recipientVerifiedDemoOtp: demoOtp,
          createdAt: now.toISOString(),
        },
        {
          id: generateId('audit'),
          actorUid: user.uid,
          actorEmail: user.email,
          actorRole: user.role,
          action: 'SALARY_SHARE_CREATED',
          targetType: 'SHARE',
          targetId: shareId,
          companyId: offer.companyId,
          metadata: {
            offerId: offer.id,
            offerVersion: offer.currentVersion,
            allowedFieldsCount: parsed.data.allowedFields.length,
          },
          createdAt: now.toISOString(),
        }
      );

      res.status(201).json({
        share: {
          id: created.id,
          offerId: created.offerId,
          offerVersion: created.offerVersion,
          recipientEmail: created.recipientEmail,
          allowedFields: created.allowedFields,
          expiresAt: created.expiresAt,
          revoked: created.revoked,
          accessCount: created.accessCount,
          createdAt: created.createdAt,
        },
        shareToken: rawToken,
        demoRecipientOtp: demoOtp,
        demoNotice: demoOtp
          ? 'DEMO ONLY: Share this one-time code with the recipient. In production Firebase mode, recipients authenticate via Firebase Auth.'
          : undefined,
      });
    } catch (err) {
      next(err);
    }
  });

  // Candidate: list shares created for their offer
  router.get('/offer/:offerId', authMiddleware.requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const user = req.user!;
      const offerId = String(req.params.offerId);
      const offer = await store.getOfferById(offerId);
      if (!offer) {
        res.status(404).json({ error: 'Offer not found.', code: 'NOT_FOUND' });
        return;
      }
      if (offer.candidateEmailNormalized !== user.email.toLowerCase()) {
        res.status(403).json({ error: 'Forbidden.', code: 'FORBIDDEN' });
        return;
      }

      const shares = await store.listSharesForOffer(offerId, parsePaginationQuery(req.query));
      res.json({
        shares: shares.map((s) => ({
          id: s.id,
          offerId: s.offerId,
          offerVersion: s.offerVersion,
          recipientEmail: s.recipientEmail,
          allowedFields: s.allowedFields,
          expiresAt: s.expiresAt,
          revoked: s.revoked,
          revokedAt: s.revokedAt,
          accessCount: s.accessCount,
          lastAccessedAt: s.lastAccessedAt,
          demoRecipientOtp: config.mode === 'local-demo' ? s.recipientVerifiedDemoOtp : undefined,
          createdAt: s.createdAt,
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  // Candidate: revoke a share
  router.post('/:shareId/revoke', authMiddleware.requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const user = req.user!;
      const shareId = String(req.params.shareId);
      const updated = await store.revokeShare(shareId, user.uid, {
        id: generateId('audit'),
        actorUid: user.uid,
        actorEmail: user.email,
        actorRole: user.role,
        action: 'SALARY_SHARE_REVOKED',
        targetType: 'SHARE',
        targetId: shareId,
        createdAt: new Date().toISOString(),
      });

      res.json({
        share: {
          id: updated.id,
          revoked: updated.revoked,
          revokedAt: updated.revokedAt,
        },
      });
    } catch (err) {
      if (err instanceof StoreNotFoundError) {
        res.status(404).json({ error: err.message, code: 'NOT_FOUND' });
        return;
      }
      if (err instanceof StoreConflictError && err.code === 'FORBIDDEN') {
        res.status(403).json({ error: err.message, code: 'FORBIDDEN' });
        return;
      }
      next(err);
    }
  });

  /**
   * Recipient: inspect share metadata (does NOT expose salary data until recipient is authorized)
   */
  router.get(
    '/meta/:token',
    shareViewLimiter,
    async (req, res, next) => {
      try {
        const token = String(req.params.token || '');
        const tokenHash = sha256String(token);
        const share = await store.getSalaryShareByTokenHash(tokenHash);
        if (!share) {
          res.status(404).json({ error: 'Share link is invalid or unavailable.', code: 'SHARE_NOT_FOUND' });
          return;
        }
        res.json({
          requiresRecipientVerification: true,
          mode: config.mode,
          expiresAt: share.expiresAt,
          revoked: share.revoked,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  /**
   * Recipient: access shared salary fields (POST so demo OTP / email is not leaked in URL query logs)
   * Enforces strict server-side allowlist, never returns hidden fields or company identifiers if disabled.
   */
  router.post(
    '/view/:token',
    shareViewLimiter,
    authMiddleware.optionalAuth,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const rawToken = String(req.params.token || '');
        if (!rawToken || rawToken.length < 16) {
          res.status(404).json({ error: 'Share link is invalid.', code: 'SHARE_NOT_FOUND' });
          return;
        }

        const tokenHash = sha256String(rawToken);
        const share = await store.getSalaryShareByTokenHash(tokenHash);
        if (!share) {
          res.status(404).json({ error: 'Share link is invalid or unavailable.', code: 'SHARE_NOT_FOUND' });
          return;
        }

        if (share.revoked) {
          res.status(410).json({ error: 'This salary share has been revoked.', code: 'SHARE_REVOKED' });
          return;
        }

        if (new Date(share.expiresAt).getTime() <= Date.now()) {
          res.status(410).json({ error: 'This salary share link has expired.', code: 'SHARE_EXPIRED' });
          return;
        }

        // Recipient authorization: authenticated email match OR (in local-demo mode only) email + OTP match
        const parsedBody = RecipientVerifySchema.safeParse(req.body || {});
        const bodyEmail = parsedBody.success && parsedBody.data.recipientEmail
          ? normalizeEmail(parsedBody.data.recipientEmail)
          : '';
        const bodyOtp = parsedBody.success && parsedBody.data.demoOtp ? parsedBody.data.demoOtp : '';

        const authenticatedRecipientMatch = Boolean(
          req.user && req.user.email.toLowerCase() === share.recipientEmail.toLowerCase()
        );

        const demoOtpMatch = Boolean(
          config.mode === 'local-demo' &&
            share.recipientVerifiedDemoOtp &&
            bodyEmail === share.recipientEmail.toLowerCase() &&
            bodyOtp.length === share.recipientVerifiedDemoOtp.length &&
            safeTimingEqual(bodyOtp, share.recipientVerifiedDemoOtp)
        );

        if (!authenticatedRecipientMatch && !demoOtpMatch) {
          res.status(403).json({
            error:
              config.mode === 'local-demo'
                ? 'Recipient verification required. Sign in as the recipient email or provide the recipient email and DEMO ONLY verification code.'
                : 'Recipient authentication required. Please sign in with the authorized recipient email.',
            code: 'RECIPIENT_UNAUTHORIZED',
          });
          return;
        }

        // Re-check offer, version binding, and issuer status on EVERY access
        const offer = await store.markOfferExpiredIfNeeded(share.offerId);
        if (!offer || offer.status !== 'ACTIVE') {
          res.status(410).json({
            error: 'The underlying offer is no longer active.',
            code: 'OFFER_INACTIVE',
          });
          return;
        }

        if (offer.currentVersion !== share.offerVersion) {
          res.status(410).json({
            error: 'This share was bound to an earlier offer version that has since been revised.',
            code: 'SHARE_VERSION_SUPERSEDED',
          });
          return;
        }

        const [company, hrMember, issuerUser] = await Promise.all([
          store.getCompanyById(offer.companyId),
          store.getHrMember(offer.companyId, offer.issuedByUid),
          req.user && req.user.uid === offer.issuedByUid
            ? Promise.resolve(req.user)
            : store.getUserByUid(offer.issuedByUid),
        ]);
        if (!company || company.status !== 'APPROVED') {
          res.status(410).json({
            error: 'The issuing company is currently suspended or not approved.',
            code: 'ISSUER_SUSPENDED',
          });
          return;
        }
        const isCompanyAdminIssuer = Boolean(
          company.adminUid === offer.issuedByUid &&
            issuerUser &&
            issuerUser.role === 'COMPANY_ADMIN' &&
            issuerUser.companyId === company.id
        );
        if (
          !isCompanyAdminIssuer &&
          (!hrMember ||
            hrMember.status !== 'ACTIVE' ||
            !issuerUser ||
            issuerUser.role !== 'HR' ||
            issuerUser.hrStatus !== 'ACTIVE')
        ) {
          res.status(410).json({
            error: 'The issuing HR account is suspended.',
            code: 'ISSUER_SUSPENDED',
          });
          return;
        }

        const nowIso = new Date().toISOString();
        await Promise.all([
          store.recordShareAccess(share.id, nowIso),
          store.appendAuditLog({
            id: generateId('audit'),
            actorUid: req.user?.uid || 'verified_recipient',
            actorEmail: share.recipientEmail,
            actorRole: req.user?.role || 'CANDIDATE',
            action: 'SALARY_SHARE_ACCESSED',
            targetType: 'SHARE',
            targetId: share.id,
            createdAt: nowIso,
          }),
        ]);

        // Strict server-side allowlisted response fields. Hidden fields are NEVER present.
        const allowed = new Set(share.allowedFields);
        const fields: SharedOfferPublicView['fields'] = {};
        if (allowed.has('company')) fields.company = offer.companyName;
        if (allowed.has('role')) fields.role = offer.roleTitle;
        if (allowed.has('baseSalary')) {
          fields.baseSalary = offer.baseSalary;
          fields.currency = offer.currency;
        }
        if (allowed.has('bonus')) {
          fields.bonus = offer.bonus;
          fields.currency = offer.currency;
        }
        if (allowed.has('ctc')) {
          fields.ctc = offer.ctc;
          fields.currency = offer.currency;
        }
        if (allowed.has('joiningDate')) fields.joiningDate = offer.joiningDate;

        const payload: SharedOfferPublicView = {
          shareId: share.id,
          offerVersion: share.offerVersion,
          expiresAt: share.expiresAt,
          watermarkText: `Shared with ${share.recipientEmail} • OfferTrust v${share.offerVersion}`,
          fields,
          issuerVerified: true,
          isDemo: offer.isDemo,
        };

        res.json(payload);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
