import type {
  AuditLogEntry,
  Company,
  CompanyStatus,
  HrMember,
  HrStatus,
  UserProfile,
} from '../../../../shared/types.js';
import { config } from '../../config.js';
import { computeCompanyHmac } from '../../security/crypto.js';
import { StoreConflictError, StoreNotFoundError, resolveListPagination } from '../errors.js';
import type { ListPaginationOptions } from '../types.js';
import type { SqliteContext } from './schema.js';

function mapCompany(row: Record<string, unknown>): Company {
  return {
    id: String(row.id),
    name: String(row.name),
    domain: String(row.domain),
    registrationEmail: String(row.registration_email),
    website: String(row.website),
    status: row.status as CompanyStatus,
    adminUid: String(row.admin_uid),
    adminEmail: String(row.admin_email),
    moderationReason: row.moderation_reason ? String(row.moderation_reason) : undefined,
    moderatedBy: row.moderated_by ? String(row.moderated_by) : undefined,
    moderatedAt: row.moderated_at ? String(row.moderated_at) : undefined,
    isDemo: Boolean(row.is_demo),
    integrityHmac: row.integrity_hmac ? String(row.integrity_hmac) : undefined,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapHrMember(row: Record<string, unknown>): HrMember {
  return {
    uid: String(row.uid),
    companyId: String(row.company_id),
    email: String(row.email),
    displayName: String(row.display_name),
    status: row.status as HrStatus,
    invitedBy: String(row.invited_by),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export async function createCompanyRegistration(
  ctx: SqliteContext,
  company: Company,
  adminUser: UserProfile,
  auditLog: AuditLogEntry
): Promise<Company> {
  return ctx.runTransaction(() => {
    const existing = ctx.db
      .prepare(`SELECT id FROM companies WHERE LOWER(domain) = LOWER(?) AND status != 'REJECTED'`)
      .get(company.domain);
    if (existing) {
      throw new StoreConflictError(
        `A registration already exists for domain ${company.domain}.`,
        'DOMAIN_EXISTS'
      );
    }

    ctx.db
      .prepare(
        `INSERT INTO companies (id, name, domain, registration_email, website, status, admin_uid, admin_email, is_demo, integrity_hmac, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        company.id,
        company.name,
        company.domain.toLowerCase(),
        company.registrationEmail.toLowerCase(),
        company.website,
        company.status,
        company.adminUid,
        company.adminEmail.toLowerCase(),
        company.isDemo ? 1 : 0,
        company.integrityHmac ?? null,
        company.createdAt,
        company.updatedAt
      );

    ctx.db
      .prepare(
        `INSERT INTO users (uid, email, email_verified, display_name, role, company_id, hr_status, is_demo, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(uid) DO UPDATE SET
           role = excluded.role,
           company_id = excluded.company_id,
           hr_status = excluded.hr_status`
      )
      .run(
        adminUser.uid,
        adminUser.email.toLowerCase(),
        adminUser.emailVerified ? 1 : 0,
        adminUser.displayName,
        adminUser.role,
        adminUser.companyId,
        adminUser.hrStatus,
        adminUser.isDemo ? 1 : 0,
        adminUser.createdAt
      );

    ctx.insertAuditSync(auditLog);
    return company;
  });
}

export async function getCompanyById(
  ctx: SqliteContext,
  companyId: string
): Promise<Company | null> {
  const row = ctx.db.prepare('SELECT * FROM companies WHERE id = ?').get(companyId) as
    | Record<string, unknown>
    | undefined;
  return row ? mapCompany(row) : null;
}

export async function getCompanyByDomain(
  ctx: SqliteContext,
  domain: string
): Promise<Company | null> {
  const row = ctx.db
    .prepare(
      `SELECT * FROM companies
       WHERE LOWER(domain) = LOWER(?)
       ORDER BY CASE WHEN status != 'REJECTED' THEN 0 ELSE 1 END, created_at DESC
       LIMIT 1`
    )
    .get(domain.trim()) as Record<string, unknown> | undefined;
  return row ? mapCompany(row) : null;
}

export async function listCompanies(
  ctx: SqliteContext,
  status?: CompanyStatus,
  pagination?: ListPaginationOptions
): Promise<Company[]> {
  const { limit, offset } = resolveListPagination(pagination);
  const rows = status
    ? (ctx.db
        .prepare('SELECT * FROM companies WHERE status = ? ORDER BY created_at DESC LIMIT ? OFFSET ?')
        .all(status, limit, offset) as Record<string, unknown>[])
    : (ctx.db
        .prepare('SELECT * FROM companies ORDER BY created_at DESC LIMIT ? OFFSET ?')
        .all(limit, offset) as Record<string, unknown>[]);
  return rows.map((r) => mapCompany(r));
}

export async function moderateCompany(
  ctx: SqliteContext,
  companyId: string,
  status: CompanyStatus,
  moderatorUid: string,
  reason: string,
  auditLog: AuditLogEntry
): Promise<Company> {
  return ctx.runTransaction(() => {
    const existing = ctx.db.prepare('SELECT * FROM companies WHERE id = ?').get(companyId) as
      | Record<string, unknown>
      | undefined;
    if (!existing) throw new StoreNotFoundError('Company not found.');
    if (String(existing.status) === 'REJECTED' && status !== 'REJECTED') {
      throw new StoreConflictError(
        'Rejected company registrations are final; submit a fresh registration request.',
        'COMPANY_REJECTED_FINAL'
      );
    }

    const now = new Date().toISOString();
    const updatedHmac = computeCompanyHmac(config.hmacSecret, {
      id: companyId,
      domain: String(existing.domain),
      status,
      adminUid: String(existing.admin_uid),
    });

    const updated = ctx.db
      .prepare(
        `UPDATE companies SET status = ?, moderation_reason = ?, moderated_by = ?, moderated_at = ?, integrity_hmac = ?, updated_at = ? WHERE id = ? RETURNING *`
      )
      .get(status, reason, moderatorUid, now, updatedHmac, now, companyId) as Record<
      string,
      unknown
    >;

    // Release applicant user from rejected company so domain squatting/rejection never bricks accounts
    if (status === 'REJECTED') {
      ctx.db
        .prepare(
          `UPDATE users SET role = 'CANDIDATE', company_id = NULL, hr_status = NULL WHERE uid = ? AND company_id = ?`
        )
        .run(String(existing.admin_uid), companyId);
    }

    ctx.insertAuditSync(auditLog);
    return mapCompany(updated);
  });
}

export async function listHrMembers(
  ctx: SqliteContext,
  companyId: string,
  pagination?: ListPaginationOptions
): Promise<HrMember[]> {
  const { limit, offset } = resolveListPagination(pagination);
  const rows = ctx.db
    .prepare('SELECT * FROM hr_members WHERE company_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?')
    .all(companyId, limit, offset) as Record<string, unknown>[];
  return rows.map((r) => mapHrMember(r));
}

export async function getHrMember(
  ctx: SqliteContext,
  companyId: string,
  uid: string
): Promise<HrMember | null> {
  const row = ctx.db
    .prepare('SELECT * FROM hr_members WHERE company_id = ? AND uid = ?')
    .get(companyId, uid) as Record<string, unknown> | undefined;
  return row ? mapHrMember(row) : null;
}

export async function inviteOrAuthorizeHr(
  ctx: SqliteContext,
  member: HrMember,
  userProfile: UserProfile,
  auditLog: AuditLogEntry
): Promise<HrMember> {
  return ctx.runTransaction(() => {
    const existingByEmail = ctx.db
      .prepare('SELECT uid FROM hr_members WHERE company_id = ? AND LOWER(email) = LOWER(?)')
      .get(member.companyId, member.email);
    if (existingByEmail) {
      throw new StoreConflictError('HR member already exists for this company.', 'HR_EXISTS');
    }

    ctx.db
      .prepare(
        `INSERT INTO users (uid, email, email_verified, display_name, role, company_id, hr_status, is_demo, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(uid) DO UPDATE SET
           role = excluded.role,
           company_id = excluded.company_id,
           hr_status = excluded.hr_status`
      )
      .run(
        userProfile.uid,
        userProfile.email.toLowerCase(),
        userProfile.emailVerified ? 1 : 0,
        userProfile.displayName,
        userProfile.role,
        userProfile.companyId,
        userProfile.hrStatus,
        userProfile.isDemo ? 1 : 0,
        userProfile.createdAt
      );

    ctx.db
      .prepare(
        `INSERT INTO hr_members (uid, company_id, email, display_name, status, invited_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        member.uid,
        member.companyId,
        member.email.toLowerCase(),
        member.displayName,
        member.status,
        member.invitedBy,
        member.createdAt,
        member.updatedAt
      );

    ctx.insertAuditSync(auditLog);
    return member;
  });
}

export async function updateHrStatus(
  ctx: SqliteContext,
  companyId: string,
  uid: string,
  status: HrStatus,
  auditLog: AuditLogEntry
): Promise<HrMember> {
  return ctx.runTransaction(() => {
    const existing = ctx.db
      .prepare('SELECT * FROM hr_members WHERE company_id = ? AND uid = ?')
      .get(companyId, uid) as Record<string, unknown> | undefined;
    if (!existing) throw new StoreNotFoundError('HR member not found.');

    const now = new Date().toISOString();
    const updated = ctx.db
      .prepare(
        'UPDATE hr_members SET status = ?, updated_at = ? WHERE company_id = ? AND uid = ? RETURNING *'
      )
      .get(status, now, companyId, uid) as Record<string, unknown>;
    ctx.db
      .prepare('UPDATE users SET hr_status = ? WHERE uid = ? AND company_id = ?')
      .run(status, uid, companyId);

    ctx.insertAuditSync(auditLog);
    return mapHrMember(updated);
  });
}
