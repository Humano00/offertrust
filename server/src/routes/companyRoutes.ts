import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { noStoreMiddleware } from '../middleware/cacheControl.js';
import { computeCompanyHmac, generateId } from '../security/crypto.js';
import {
  CompanyRegistrationSchema,
  HrInviteSchema,
  isCorporateDomainValid,
  normalizeEmail,
  parsePaginationQuery,
} from '../security/validators.js';
import { StoreConflictError, StoreNotFoundError } from '../store/sqliteStore.js';
import type { DataStore } from '../store/types.js';

const HrStatusUpdateSchema = z.object({
  status: z.enum(['ACTIVE', 'SUSPENDED']),
});

const ColdStartInviteSchema = z.object({
  companyName: z.string().trim().min(2).max(120),
  companyDomain: z.string().trim().min(3).max(120),
  hrContactEmail: z.string().trim().email().max(180).optional(),
  note: z.string().trim().max(500).optional(),
});

export function createCompanyRoutes(
  store: DataStore,
  authMiddleware: ReturnType<typeof import('../middleware/auth.js').createAuthMiddleware>
) {
  const router = Router();

  router.post('/register', noStoreMiddleware, authMiddleware.requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const user = req.user!;
      if (user.role === 'MODERATOR') {
        res.status(403).json({ error: 'Moderators cannot register a company.', code: 'FORBIDDEN' });
        return;
      }
      if (user.companyId) {
        res.status(409).json({
          error: 'Account is already associated with a company.',
          code: 'ALREADY_LINKED',
        });
        return;
      }

      const parsed = CompanyRegistrationSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid registration details.', details: parsed.error.flatten() });
        return;
      }

      // Corporate domain validation: reject public providers & verify email matches domain
      const domainCheck = isCorporateDomainValid(parsed.data.domain, parsed.data.registrationEmail);
      if (!domainCheck.valid) {
        res.status(400).json({ error: domainCheck.reason, code: 'INVALID_CORPORATE_DOMAIN' });
        return;
      }

      // Also verify authenticated user's own email belongs to this corporate domain
      const userDomainCheck = isCorporateDomainValid(parsed.data.domain, user.email);
      if (!userDomainCheck.valid) {
        res.status(400).json({
          error: 'Your signed-in corporate email must belong to the company domain you are registering.',
          code: 'EMAIL_DOMAIN_MISMATCH',
        });
        return;
      }

      const now = new Date().toISOString();
      const companyId = generateId('comp');
      const company = {
        id: companyId,
        name: parsed.data.name,
        domain: domainCheck.normalizedDomain,
        registrationEmail: normalizeEmail(parsed.data.registrationEmail),
        website: parsed.data.website,
        status: 'PENDING' as const,
        adminUid: user.uid,
        adminEmail: user.email,
        integrityHmac: computeCompanyHmac(config.hmacSecret, {
          id: companyId,
          domain: domainCheck.normalizedDomain,
          status: 'PENDING',
          adminUid: user.uid,
        }),
        createdAt: now,
        updatedAt: now,
      };

      const updatedAdmin = {
        ...user,
        role: 'COMPANY_ADMIN' as const,
        companyId,
        hrStatus: null,
      };

      const created = await store.createCompanyRegistration(company, updatedAdmin, {
        id: generateId('audit'),
        actorUid: user.uid,
        actorEmail: user.email,
        actorRole: 'COMPANY_ADMIN',
        action: 'COMPANY_REGISTRATION_REQUESTED',
        targetType: 'COMPANY',
        targetId: companyId,
        companyId,
        metadata: { domain: company.domain },
        createdAt: now,
      });

      res.status(201).json({
        company: created,
        message:
          'Company registration submitted for moderator review. Domain matching alone does not grant issuance privileges.',
      });
    } catch (err) {
      if (err instanceof StoreConflictError) {
        res.status(409).json({ error: err.message, code: err.code });
        return;
      }
      next(err);
    }
  });

  router.get('/my', noStoreMiddleware, authMiddleware.requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const user = req.user!;
      if (!user.companyId) {
        res.json({ company: null, hrMembers: [], auditLogs: [] });
        return;
      }
      const company = await store.getCompanyById(user.companyId);
      if (!company) {
        res.json({ company: null, hrMembers: [], auditLogs: [] });
        return;
      }
      const [hrMembers, auditLogs] =
        user.role === 'COMPANY_ADMIN'
          ? await Promise.all([
              store.listHrMembers(company.id, parsePaginationQuery(req.query)),
              store.listAuditLogs({ companyId: company.id, limit: 50 }),
            ])
          : [[], []];

      res.json({ company, hrMembers, auditLogs });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/hr',
    noStoreMiddleware,
    authMiddleware.requireAuth,
    authMiddleware.requireCompanyAdmin,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const admin = req.user!;
        const company = req.activeCompany!;

        if (company.status !== 'APPROVED') {
          res.status(403).json({
            error: `Company must be APPROVED by a moderator before authorizing HR accounts (current: ${company.status}).`,
            code: 'COMPANY_NOT_APPROVED',
          });
          return;
        }

        const parsed = HrInviteSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Invalid HR invite payload.', details: parsed.error.flatten() });
          return;
        }

        const hrEmail = normalizeEmail(parsed.data.email);
        const domainCheck = isCorporateDomainValid(company.domain, hrEmail);
        if (!domainCheck.valid) {
          res.status(400).json({
            error: `HR email must belong to approved corporate domain ${company.domain} and cannot be a public provider.`,
            code: 'INVALID_HR_EMAIL_DOMAIN',
          });
          return;
        }

        const existingUser = await store.getUserByEmail(hrEmail);
        if (existingUser && existingUser.companyId && existingUser.companyId !== company.id) {
          res.status(409).json({
            error: 'This email is already linked to a different company.',
            code: 'USER_BELONGS_TO_OTHER_COMPANY',
          });
          return;
        }
        if (
          existingUser &&
          (existingUser.role === 'MODERATOR' || existingUser.role === 'COMPANY_ADMIN')
        ) {
          res.status(409).json({
            error: `${existingUser.role === 'MODERATOR' ? 'Moderator' : 'Company Admin'} accounts cannot be reassigned as company HR.`,
            code: 'ROLE_CONFLICT',
          });
          return;
        }

        const now = new Date().toISOString();
        const hrUid = existingUser ? existingUser.uid : generateId('hr');

        const member = await store.inviteOrAuthorizeHr(
          {
            uid: hrUid,
            companyId: company.id,
            email: hrEmail,
            displayName: parsed.data.displayName,
            status: 'ACTIVE',
            invitedBy: admin.uid,
            createdAt: now,
            updatedAt: now,
          },
          {
            uid: hrUid,
            email: hrEmail,
            emailVerified: true,
            displayName: parsed.data.displayName,
            role: 'HR',
            companyId: company.id,
            hrStatus: 'ACTIVE',
            createdAt: existingUser?.createdAt || now,
          },
          {
            id: generateId('audit'),
            actorUid: admin.uid,
            actorEmail: admin.email,
            actorRole: 'COMPANY_ADMIN',
            action: 'HR_AUTHORIZED',
            targetType: 'HR',
            targetId: hrUid,
            companyId: company.id,
            metadata: { hrEmail },
            createdAt: now,
          }
        );

        res.status(201).json({ hrMember: member });
      } catch (err) {
        if (err instanceof StoreConflictError) {
          res.status(409).json({ error: err.message, code: err.code });
          return;
        }
        next(err);
      }
    }
  );

  router.patch(
    '/hr/:uid/status',
    noStoreMiddleware,
    authMiddleware.requireAuth,
    authMiddleware.requireCompanyAdmin,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const admin = req.user!;
        const company = req.activeCompany!;
        const hrUid = String(req.params.uid);

        const parsed = HrStatusUpdateSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Invalid HR status.', details: parsed.error.flatten() });
          return;
        }

        const now = new Date().toISOString();
        const updated = await store.updateHrStatus(company.id, hrUid, parsed.data.status, {
          id: generateId('audit'),
          actorUid: admin.uid,
          actorEmail: admin.email,
          actorRole: 'COMPANY_ADMIN',
          action: parsed.data.status === 'SUSPENDED' ? 'HR_SUSPENDED' : 'HR_REACTIVATED',
          targetType: 'HR',
          targetId: hrUid,
          companyId: company.id,
          metadata: { newStatus: parsed.data.status },
          createdAt: now,
        });

        res.json({ hrMember: updated });
      } catch (err) {
        if (err instanceof StoreNotFoundError) {
          res.status(404).json({ error: err.message, code: 'NOT_FOUND' });
          return;
        }
        next(err);
      }
    }
  );

  router.get(
    '/audit-logs',
    noStoreMiddleware,
    authMiddleware.requireAuth,
    authMiddleware.requireCompanyAdmin,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const company = req.activeCompany!;
        const { limit, offset } = parsePaginationQuery(req.query);
        const logs = await store.listAuditLogs({ companyId: company.id, limit, offset });
        res.json({ auditLogs: logs });
      } catch (err) {
        next(err);
      }
    }
  );

  /**
   * Cold-start support: allow candidates to submit a verification invitation request for an unregistered company.
   */
  router.post(
    '/invite-request',
    authMiddleware.optionalAuth,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = ColdStartInviteSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Invalid company invitation request.', details: parsed.error.flatten() });
          return;
        }
        const now = new Date().toISOString();
        await store.appendAuditLog({
          id: generateId('audit'),
          actorUid: req.user?.uid || 'anonymous_candidate',
          actorEmail: req.user?.email || 'anonymous@candidate.local',
          actorRole: req.user?.role || 'CANDIDATE',
          action: 'COLD_START_ISSUER_INVITE_REQUESTED',
          targetType: 'COMPANY',
          targetId: parsed.data.companyDomain.toLowerCase(),
          metadata: {
            companyName: parsed.data.companyName,
            companyDomain: parsed.data.companyDomain.toLowerCase(),
            hrContactEmail: parsed.data.hrContactEmail ? normalizeEmail(parsed.data.hrContactEmail) : null,
            note: parsed.data.note || null,
          },
          createdAt: now,
        });

        res.status(201).json({
          recorded: true,
          message:
            'Issuer verification invitation logged. An authorized company admin can register and request moderator approval.',
        });
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
