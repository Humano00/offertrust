import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import type { AuthVerifier } from '../auth/authProvider.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { noStoreMiddleware } from '../middleware/cacheControl.js';
import type { DataStore } from '../store/types.js';
import { generateId } from '../security/crypto.js';

const DemoLoginSchema = z.object({
  email: z.string().trim().email().max(180),
  displayName: z.string().trim().min(2).max(100).optional(),
});

export function createAuthRoutes(
  store: DataStore,
  verifier: AuthVerifier,
  authMiddleware: ReturnType<typeof import('../middleware/auth.js').createAuthMiddleware>
) {
  const router = Router();

  router.get('/config', (_req, res) => {
    res.json({
      mode: config.mode,
      aiConfigured: Boolean(config.geminiApiKey),
      firebaseConfigured: config.hasFirebaseCreds,
    });
  });

  router.get(
    '/me',
    noStoreMiddleware,
    authMiddleware.requireAuth,
    asyncHandler<AuthenticatedRequest>(async (req, res) => {
      const user = req.user!;
      const company = user.companyId ? await store.getCompanyById(user.companyId) : null;
      res.json({
        user,
        company,
        mode: config.mode,
      });
    })
  );

  /**
   * Privacy data export: returns authenticated user's profile, offers, shares (without token hashes), and reports.
   */
  router.get(
    '/export',
    noStoreMiddleware,
    authMiddleware.requireAuth,
    asyncHandler<AuthenticatedRequest>(async (req, res) => {
      const user = req.user!;
      const [offers, shares, fraudReports] = await Promise.all([
        store.listOffersByCandidateEmail(user.email.toLowerCase(), { limit: 200 }),
        store.listSharesByOwner(user.uid, { limit: 200 }),
        store.listFraudReportsByReporter(user.uid, { limit: 200 }),
      ]);

      res.setHeader('Content-Disposition', 'attachment; filename="offertrust-my-data.json"');
      res.json({
        exportedAt: new Date().toISOString(),
        profile: user,
        offers,
        salaryShares: shares.map((s) => ({
          id: s.id,
          offerId: s.offerId,
          offerVersion: s.offerVersion,
          recipientEmail: s.recipientEmail,
          allowedFields: s.allowedFields,
          expiresAt: s.expiresAt,
          revoked: s.revoked,
          accessCount: s.accessCount,
          createdAt: s.createdAt,
        })),
        fraudReports,
      });
    })
  );

  /**
   * Self-service account deletion & anonymization workflow.
   * Immediately revokes all active salary shares owned by the user.
   */
  router.delete(
    '/me',
    noStoreMiddleware,
    authMiddleware.requireAuth,
    asyncHandler<AuthenticatedRequest>(async (req, res) => {
      const user = req.user!;
      if (user.role === 'COMPANY_ADMIN' || user.role === 'MODERATOR') {
        res.status(409).json({
          error:
            'Company Admin and Moderator accounts require administrative handover before deletion so active company records are not orphaned.',
          code: 'ADMIN_HANDOVER_REQUIRED',
        });
        return;
      }

      const result = await store.deleteOrAnonymizeUserAccount(user.uid, {
        id: generateId('audit'),
        actorUid: user.uid,
        actorEmail: '[DELETED_USER]',
        actorRole: user.role,
        action: 'USER_ACCOUNT_DELETED',
        targetType: 'AUTH',
        targetId: user.uid,
        companyId: user.companyId ?? undefined,
        createdAt: new Date().toISOString(),
      });

      if (verifier.deleteUser) {
        await verifier.deleteUser(user.uid);
      }

      res.json({
        deleted: true,
        revokedShares: result.revokedShares,
        message: 'Your account has been deleted and all active salary shares have been revoked.',
      });
    })
  );

  /**
   * Local demo sign-in endpoint. Disabled in Firebase production mode.
   * Role & companyId are NEVER accepted from the request; they are always resolved server-side.
   */
  router.post(
    '/demo-login',
    noStoreMiddleware,
    asyncHandler(async (req, res) => {
      if (config.mode !== 'local-demo' || !verifier.issueDemoToken) {
        res.status(403).json({
          error: 'Demo login is disabled when Firebase Authentication mode is active.',
          code: 'DEMO_AUTH_DISABLED',
        });
        return;
      }

      const parsed = DemoLoginSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Valid email is required.', details: parsed.error.flatten() });
        return;
      }

      const email = parsed.data.email.toLowerCase();
      let user = await store.getUserByEmail(email);

      if (!user) {
        const isMod = config.moderatorAllowlist.has(email);
        user = await store.upsertUser({
          uid: generateId('demo_user'),
          email,
          emailVerified: true,
          displayName: parsed.data.displayName || email.split('@')[0],
          role: isMod ? 'MODERATOR' : 'CANDIDATE',
          companyId: null,
          hrStatus: null,
          isDemo: true,
          createdAt: new Date().toISOString(),
        });
      } else if (config.moderatorAllowlist.has(email) && user.role !== 'MODERATOR') {
        await store.updateUserRoleAndCompany(user.uid, 'MODERATOR', null, null);
        user = { ...user, role: 'MODERATOR', companyId: null, hrStatus: null };
      }

      const token = verifier.issueDemoToken({
        uid: user.uid,
        email: user.email,
        emailVerified: true,
        displayName: user.displayName,
      });

      const company = user.companyId ? await store.getCompanyById(user.companyId) : null;

      res.json({
        token,
        user,
        company,
        mode: config.mode,
        notice: 'DEMO ONLY: Local authentication token for development and evaluation.',
      });
    })
  );

  return router;
}
