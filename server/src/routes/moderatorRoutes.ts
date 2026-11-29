import { Router } from 'express';
import { z } from 'zod';
import type { CompanyStatus, FraudReportStatus } from '../../../shared/types.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { noStoreMiddleware } from '../middleware/cacheControl.js';
import { generateId } from '../security/crypto.js';
import { ModerationDecisionSchema, parsePaginationQuery } from '../security/validators.js';
import { StoreNotFoundError } from '../store/sqliteStore.js';
import type { DataStore } from '../store/types.js';

const CompanyModerateSchema = z.object({
  status: z.enum(['APPROVED', 'REJECTED', 'SUSPENDED']),
  reason: z.string().trim().min(5).max(500),
});

const BlacklistReviewSchema = z.object({
  active: z.boolean(),
  reason: z.string().trim().min(5).max(500),
});

export function createModeratorRoutes(
  store: DataStore,
  authMiddleware: ReturnType<typeof import('../middleware/auth.js').createAuthMiddleware>
) {
  const router = Router();

  router.use(noStoreMiddleware, authMiddleware.requireAuth, authMiddleware.requireRole('MODERATOR'));

  router.get('/companies', async (req, res, next) => {
    try {
      const status = typeof req.query.status === 'string'
        ? (req.query.status.toUpperCase() as CompanyStatus)
        : undefined;
      const companies = await store.listCompanies(status, parsePaginationQuery(req.query));
      res.json({ companies });
    } catch (err) {
      next(err);
    }
  });

  router.post('/companies/:companyId/moderate', async (req: AuthenticatedRequest, res, next) => {
    try {
      const mod = req.user!;
      const companyId = String(req.params.companyId);
      const parsed = CompanyModerateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid moderation decision.', details: parsed.error.flatten() });
        return;
      }

      const now = new Date().toISOString();
      const updated = await store.moderateCompany(
        companyId,
        parsed.data.status,
        mod.uid,
        parsed.data.reason,
        {
          id: generateId('audit'),
          actorUid: mod.uid,
          actorEmail: mod.email,
          actorRole: 'MODERATOR',
          action: `COMPANY_${parsed.data.status}`,
          targetType: 'COMPANY',
          targetId: companyId,
          companyId,
          metadata: { reason: parsed.data.reason },
          createdAt: now,
        }
      );

      res.json({ company: updated });
    } catch (err) {
      if (err instanceof StoreNotFoundError) {
        res.status(404).json({ error: err.message, code: 'NOT_FOUND' });
        return;
      }
      next(err);
    }
  });

  router.get('/fraud-reports', async (req, res, next) => {
    try {
      const status = typeof req.query.status === 'string'
        ? (req.query.status.toUpperCase() as FraudReportStatus)
        : undefined;
      const reports = await store.listFraudReports(status, parsePaginationQuery(req.query));
      res.json({ reports });
    } catch (err) {
      next(err);
    }
  });

  router.post('/fraud-reports/:reportId/moderate', async (req: AuthenticatedRequest, res, next) => {
    try {
      const mod = req.user!;
      const reportId = String(req.params.reportId);
      const parsed = ModerationDecisionSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid moderation decision.', details: parsed.error.flatten() });
        return;
      }

      const report = await store.getFraudReportById(reportId);
      if (!report) {
        res.status(404).json({ error: 'Fraud report not found.', code: 'NOT_FOUND' });
        return;
      }

      const now = new Date().toISOString();
      const nextReviewAt = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString();
      const status = parsed.data.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED';

      const updated = await store.moderateFraudReport({
        reportId,
        status,
        moderatorUid: mod.uid,
        reason: parsed.data.reason,
        blacklistEntry:
          status === 'APPROVED'
            ? {
                id: generateId('bl'),
                indicatorType: report.indicatorType,
                normalizedValue: report.normalizedValue,
                reason: parsed.data.reason,
                sourceReportId: report.id,
                involvesVerifiedCompany: report.involvesVerifiedCompany,
                approvedByUid: mod.uid,
                approvedAt: now,
                nextReviewAt,
                active: true,
              }
            : undefined,
        auditLog: {
          id: generateId('audit'),
          actorUid: mod.uid,
          actorEmail: mod.email,
          actorRole: 'MODERATOR',
          action: `FRAUD_REPORT_${status}`,
          targetType: 'FRAUD_REPORT',
          targetId: reportId,
          metadata: {
            indicatorType: report.indicatorType,
            normalizedValue: report.normalizedValue,
            reason: parsed.data.reason,
          },
          createdAt: now,
        },
      });

      res.json({ report: updated });
    } catch (err) {
      next(err);
    }
  });

  router.post('/blacklist/:entryId/review', async (req: AuthenticatedRequest, res, next) => {
    try {
      const mod = req.user!;
      const entryId = String(req.params.entryId);
      const parsed = BlacklistReviewSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid blacklist review payload.' });
        return;
      }

      const now = new Date().toISOString();
      const nextReviewAt = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString();
      const updated = await store.reviewBlacklistEntry(
        entryId,
        parsed.data.active,
        nextReviewAt,
        {
          id: generateId('audit'),
          actorUid: mod.uid,
          actorEmail: mod.email,
          actorRole: 'MODERATOR',
          action: 'BLACKLIST_ENTRY_REVIEWED',
          targetType: 'BLACKLIST',
          targetId: entryId,
          metadata: { active: parsed.data.active, reason: parsed.data.reason },
          createdAt: now,
        }
      );

      res.json({ entry: updated });
    } catch (err) {
      if (err instanceof StoreNotFoundError) {
        res.status(404).json({ error: err.message, code: 'NOT_FOUND' });
        return;
      }
      next(err);
    }
  });

  router.get('/blacklist', async (req, res, next) => {
    try {
      const entries = await store.listAllBlacklistEntries(parsePaginationQuery(req.query));
      res.json({ entries });
    } catch (err) {
      next(err);
    }
  });

  router.get('/cold-start-requests', async (req, res, next) => {
    try {
      const { limit, offset } = parsePaginationQuery(req.query);
      const requests = await store.listAuditLogs({
        action: 'COLD_START_ISSUER_INVITE_REQUESTED',
        limit: req.query.limit !== undefined ? limit : 200,
        offset,
      });
      res.json({ requests });
    } catch (err) {
      next(err);
    }
  });

  router.post('/maintenance/purge-expired-shares', async (req: AuthenticatedRequest, res, next) => {
    try {
      const mod = req.user!;
      const now = new Date().toISOString();
      const purgedCount = await store.purgeExpiredShares(now, {
        id: generateId('audit'),
        actorUid: mod.uid,
        actorEmail: mod.email,
        actorRole: 'MODERATOR',
        action: 'EXPIRED_SHARES_PURGED',
        targetType: 'SHARE',
        targetId: 'retention_sweep',
        createdAt: now,
      });
      res.json({ purgedCount });
    } catch (err) {
      next(err);
    }
  });

  router.get('/audit-logs', async (req, res, next) => {
    try {
      const { limit, offset } = parsePaginationQuery(req.query);
      const logs = await store.listAuditLogs({ limit, offset });
      res.json({ auditLogs: logs });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
