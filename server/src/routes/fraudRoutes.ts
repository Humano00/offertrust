import { Router } from 'express';
import { z } from 'zod';
import type { FraudIndicatorType } from '../../../shared/types.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { noStoreMiddleware } from '../middleware/cacheControl.js';
import { generateId } from '../security/crypto.js';
import {
  FraudReportSchema,
  expandDomainHierarchy,
  extractEmailDomain,
  normalizeFraudIndicator,
  parsePaginationQuery,
} from '../security/validators.js';
import { StoreNotFoundError } from '../store/sqliteStore.js';
import type { DataStore } from '../store/types.js';

const AppealSchema = z.object({
  appealNote: z.string().trim().min(10).max(1000),
});

export function createFraudRoutes(
  store: DataStore,
  authMiddleware: ReturnType<typeof import('../middleware/auth.js').createAuthMiddleware>
) {
  const router = Router();

  // Public blacklist (exposes ONLY necessary normalized indicator, type, reason, and review timestamp)
  router.get('/blacklist', async (req, res, next) => {
    try {
      const typeParam = typeof req.query.type === 'string' ? req.query.type.toUpperCase() : undefined;
      const validType =
        typeParam === 'EMAIL' || typeParam === 'DOMAIN' || typeParam === 'PHONE'
          ? (typeParam as FraudIndicatorType)
          : undefined;

      const entries = await store.listActiveBlacklist(validType, parsePaginationQuery(req.query));
      res.json({
        entries: entries.map((e) => ({
          id: e.id,
          indicatorType: e.indicatorType,
          normalizedValue: e.normalizedValue,
          reason: e.reason,
          involvesVerifiedCompany: e.involvesVerifiedCompany,
          approvedAt: e.approvedAt,
          nextReviewAt: e.nextReviewAt,
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  // Candidate: submit a fraud indicator report (enters PENDING moderation; never auto-blacklists)
  router.post('/reports', noStoreMiddleware, authMiddleware.requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const user = req.user!;
      const parsed = FraudReportSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid fraud report fields.', details: parsed.error.flatten() });
        return;
      }

      const normalizedValue = normalizeFraudIndicator(
        parsed.data.indicatorType,
        parsed.data.rawValue
      );
      if (!normalizedValue) {
        res.status(400).json({ error: 'Unable to normalize indicator value.' });
        return;
      }

      // Check if report involves a verified company domain (allowed, but flagged for careful review)
      let involvesVerifiedCompany = false;
      let verifiedCompanyId: string | undefined;
      const domainToCheck =
        parsed.data.indicatorType === 'DOMAIN'
          ? normalizedValue
          : parsed.data.indicatorType === 'EMAIL'
            ? extractEmailDomain(normalizedValue)
            : '';

      if (domainToCheck) {
        for (const candidateDomain of expandDomainHierarchy(domainToCheck)) {
          const company = await store.getCompanyByDomain(candidateDomain);
          if (company && company.status === 'APPROVED') {
            involvesVerifiedCompany = true;
            verifiedCompanyId = company.id;
            break;
          }
        }
      }

      const now = new Date().toISOString();
      const reportId = generateId('report');
      const created = await store.createFraudReport(
        {
          id: reportId,
          reporterUid: user.uid,
          reporterEmail: user.email,
          indicatorType: parsed.data.indicatorType,
          rawValue: parsed.data.rawValue,
          normalizedValue,
          companyNameClaimed: parsed.data.companyNameClaimed,
          involvesVerifiedCompany,
          verifiedCompanyId,
          description: parsed.data.description,
          evidenceSummary: parsed.data.evidenceSummary,
          status: 'PENDING',
          createdAt: now,
          updatedAt: now,
        },
        {
          id: generateId('audit'),
          actorUid: user.uid,
          actorEmail: user.email,
          actorRole: user.role,
          action: 'FRAUD_REPORT_SUBMITTED',
          targetType: 'FRAUD_REPORT',
          targetId: reportId,
          metadata: {
            indicatorType: parsed.data.indicatorType,
            involvesVerifiedCompany,
          },
          createdAt: now,
        }
      );

      res.status(201).json({
        report: created,
        message:
          'Report submitted for moderator review. Indicators are never blacklisted automatically.',
      });
    } catch (err) {
      next(err);
    }
  });

  // Candidate: list own submitted reports (evidence stays private to reporter & moderators)
  router.get('/reports/my', noStoreMiddleware, authMiddleware.requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const user = req.user!;
      const reports = await store.listFraudReportsByReporter(user.uid, parsePaginationQuery(req.query));
      res.json({ reports });
    } catch (err) {
      next(err);
    }
  });

  // Company Admin: view reports involving their company & submit an appeal
  router.get(
    '/company-reports',
    noStoreMiddleware,
    authMiddleware.requireAuth,
    authMiddleware.requireCompanyAdmin,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const company = req.activeCompany!;
        const related = await store.listFraudReportsByCompany(
          company.id,
          parsePaginationQuery(req.query)
        );
        res.json({
          reports: related.map((r) => ({
            id: r.id,
            indicatorType: r.indicatorType,
            normalizedValue: r.normalizedValue,
            status: r.status,
            description: r.description,
            moderationReason: r.moderationReason,
            companyAppealNote: r.companyAppealNote,
            createdAt: r.createdAt,
            // Reporter email and raw evidence remain private
          })),
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/reports/:reportId/appeal',
    noStoreMiddleware,
    authMiddleware.requireAuth,
    authMiddleware.requireCompanyAdmin,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const admin = req.user!;
        const company = req.activeCompany!;
        const reportId = String(req.params.reportId);

        const parsed = AppealSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Appeal note (min 10 chars) is required.' });
          return;
        }

        const existing = await store.getFraudReportById(reportId);
        if (!existing) {
          res.status(404).json({ error: 'Report not found.', code: 'NOT_FOUND' });
          return;
        }
        if (existing.verifiedCompanyId !== company.id) {
          res.status(403).json({
            error: 'Not authorized to appeal a report unrelated to your company.',
            code: 'FORBIDDEN',
          });
          return;
        }

        const updated = await store.submitFraudAppeal(reportId, parsed.data.appealNote, {
          id: generateId('audit'),
          actorUid: admin.uid,
          actorEmail: admin.email,
          actorRole: admin.role,
          action: 'FRAUD_REPORT_APPEALED',
          targetType: 'FRAUD_REPORT',
          targetId: reportId,
          companyId: company.id,
          createdAt: new Date().toISOString(),
        });

        res.json({ report: updated });
      } catch (err) {
        if (err instanceof StoreNotFoundError) {
          res.status(404).json({ error: err.message, code: 'NOT_FOUND' });
          return;
        }
        next(err);
      }
    }
  );

  return router;
}
