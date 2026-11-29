import type { NextFunction, Request, Response } from 'express';
import type { Company, UserProfile, UserRole } from '../../../shared/types.js';
import type { AuthVerifier } from '../auth/authProvider.js';
import { AuthVerificationError } from '../auth/authProvider.js';
import type { DataStore } from '../store/types.js';
import { config } from '../config.js';
import { computeCompanyHmac, verifyRecordHmac } from '../security/crypto.js';

export interface AuthenticatedRequest extends Request {
  user?: UserProfile;
  activeCompany?: Company;
}

function extractBearer(req: Request): string | null {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) return null;
  const token = auth.slice('Bearer '.length).trim();
  return token.length > 0 ? token : null;
}

export function createAuthMiddleware(store: DataStore, verifier: AuthVerifier) {
  async function resolveUser(req: Request): Promise<UserProfile | null> {
    const token = extractBearer(req);
    if (!token) return null;

    const identity = await verifier.verifyToken(token);
    if (!identity.emailVerified) {
      throw new AuthVerificationError('Verified email address is required.');
    }

    // Look up user in server-controlled DB. Never trust role/companyId from client headers or body.
    let user = await store.getUserByUid(identity.uid);
    if (!user) {
      // Check if user was pre-invited by email (e.g., HR invite)
      const byEmail = await store.getUserByEmail(identity.email);
      if (byEmail) {
        if (byEmail.uid !== identity.uid) {
          user = await store.migrateUserUid(byEmail.uid, identity.uid);
        } else {
          user = byEmail;
        }
      } else {
        const isAllowlistedModerator = config.moderatorAllowlist.has(identity.email.toLowerCase());
        user = await store.upsertUser({
          uid: identity.uid,
          email: identity.email.toLowerCase(),
          emailVerified: identity.emailVerified,
          displayName: identity.displayName || identity.email.split('@')[0],
          role: isAllowlistedModerator ? 'MODERATOR' : 'CANDIDATE',
          companyId: null,
          hrStatus: null,
          createdAt: new Date().toISOString(),
        });
      }
    }

    // Enforce server-side moderator allowlist even if DB was tampered with
    if (user.role === 'MODERATOR' && !config.moderatorAllowlist.has(user.email.toLowerCase())) {
      throw new AuthVerificationError('Moderator account is not in server allowlist.');
    }
    if (config.moderatorAllowlist.has(user.email.toLowerCase()) && user.role !== 'MODERATOR') {
      await store.updateUserRoleAndCompany(user.uid, 'MODERATOR', null, null);
      user = { ...user, role: 'MODERATOR', companyId: null, hrStatus: null };
    }

    return user;
  }

  const requireAuth = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const user = await resolveUser(req);
      if (!user) {
        res.status(401).json({ error: 'Authentication required.', code: 'UNAUTHORIZED' });
        return;
      }
      req.user = user;
      next();
    } catch (err) {
      if (err instanceof AuthVerificationError) {
        res.status(401).json({ error: err.message, code: 'UNAUTHORIZED' });
        return;
      }
      next(err);
    }
  };

  const optionalAuth = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const user = await resolveUser(req);
      if (user) req.user = user;
      next();
    } catch (err) {
      if (err instanceof AuthVerificationError) {
        res.status(401).json({ error: err.message, code: 'UNAUTHORIZED' });
        return;
      }
      next(err);
    }
  };

  const requireRole = (...allowedRoles: UserRole[]) => {
    return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      if (!req.user) {
        res.status(401).json({ error: 'Authentication required.', code: 'UNAUTHORIZED' });
        return;
      }
      if (!allowedRoles.includes(req.user.role)) {
        res.status(403).json({ error: 'Insufficient permissions for this action.', code: 'FORBIDDEN' });
        return;
      }
      next();
    };
  };

  /**
   * Rechecks HR / Company Admin authorization and company APPROVED status on every sensitive operation.
   */
  const requireActiveIssuer = async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ) => {
    try {
      if (!req.user) {
        res.status(401).json({ error: 'Authentication required.', code: 'UNAUTHORIZED' });
        return;
      }
      if (req.user.role !== 'HR' && req.user.role !== 'COMPANY_ADMIN') {
        res.status(403).json({ error: 'Issuer role required.', code: 'FORBIDDEN' });
        return;
      }
      if (!req.user.companyId) {
        res.status(403).json({ error: 'No company linked to this account.', code: 'NO_COMPANY' });
        return;
      }

      const company = await store.getCompanyById(req.user.companyId);
      if (!company) {
        res.status(403).json({ error: 'Associated company record not found.', code: 'NO_COMPANY' });
        return;
      }
      const hmacCheckEnabled = Boolean(process.env.APP_HMAC_SECRET) || config.nodeEnv === 'production';
      if (
        hmacCheckEnabled &&
        !verifyRecordHmac(
          config.hmacSecret,
          {
            type: 'COMPANY_V1',
            id: company.id,
            domain: company.domain.toLowerCase(),
            status: company.status,
            adminUid: company.adminUid,
          },
          company.integrityHmac
        )
      ) {
        res.status(403).json({
          error: 'Company record failed integrity verification.',
          code: 'INTEGRITY_ERROR',
        });
        return;
      }
      if (company.status !== 'APPROVED') {
        res.status(403).json({
          error: `Company verification status is ${company.status}. Only APPROVED companies may perform this action.`,
          code: 'COMPANY_NOT_APPROVED',
        });
        return;
      }

      if (req.user.role === 'HR') {
        const hrRecord = await store.getHrMember(company.id, req.user.uid);
        if (!hrRecord || hrRecord.status !== 'ACTIVE' || req.user.hrStatus !== 'ACTIVE') {
          res.status(403).json({
            error: 'HR account is suspended or not active.',
            code: 'HR_SUSPENDED',
          });
          return;
        }
      }

      req.activeCompany = company;
      next();
    } catch (err) {
      next(err);
    }
  };

  const requireCompanyAdmin = async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ) => {
    try {
      if (!req.user || req.user.role !== 'COMPANY_ADMIN' || !req.user.companyId) {
        res.status(403).json({ error: 'Company Admin access required.', code: 'FORBIDDEN' });
        return;
      }
      const company = await store.getCompanyById(req.user.companyId);
      if (!company || company.adminUid !== req.user.uid) {
        res.status(403).json({ error: 'Not authorized as Company Admin.', code: 'FORBIDDEN' });
        return;
      }
      req.activeCompany = company;
      next();
    } catch (err) {
      next(err);
    }
  };

  return {
    requireAuth,
    optionalAuth,
    requireRole,
    requireActiveIssuer,
    requireCompanyAdmin,
  };
}
