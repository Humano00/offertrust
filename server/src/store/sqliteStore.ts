import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  AuditLogEntry,
  BlacklistEntry,
  Company,
  CompanyStatus,
  FraudIndicatorType,
  FraudReport,
  FraudReportStatus,
  HrMember,
  HrStatus,
  OfferRecord,
  OfferVersion,
  UserProfile,
  UserRole,
} from '../../../shared/types.js';
import { config } from '../config.js';
import { computeCompanyHmac, computeOfferHmac } from '../security/crypto.js';
import type {
  CreateOfferInput,
  DataStore,
  ListPaginationOptions,
  ReviseOfferInput,
  RevokeOfferInput,
  StoredSalaryShare,
} from './types.js';

export const DEFAULT_LIST_LIMIT = 100;
export const MAX_LIST_LIMIT = 200;

export function resolveListPagination(
  pagination?: ListPaginationOptions,
  maxLimit = MAX_LIST_LIMIT
): { limit: number; offset: number } {
  const rawLimit =
    typeof pagination?.limit === 'number' && Number.isFinite(pagination.limit)
      ? Math.trunc(pagination.limit)
      : DEFAULT_LIST_LIMIT;
  const rawOffset =
    typeof pagination?.offset === 'number' && Number.isFinite(pagination.offset)
      ? Math.trunc(pagination.offset)
      : 0;
  return {
    limit: Math.max(1, Math.min(rawLimit, maxLimit)),
    offset: Math.max(0, rawOffset),
  };
}

export class StoreConflictError extends Error {
  public readonly statusCode = 409;
  public readonly code: string;

  constructor(message: string, code = 'CONFLICT') {
    super(message);
    this.name = 'StoreConflictError';
    this.code = code;
  }
}

export class StoreNotFoundError extends Error {
  public readonly statusCode = 404;
  public readonly code = 'NOT_FOUND';

  constructor(message: string) {
    super(message);
    this.name = 'StoreNotFoundError';
  }
}

export class SqliteDataStore implements DataStore {
  private db!: DatabaseSync;
  private readonly dbPath: string;

  constructor(dbPath: string) {
    this.dbPath = dbPath;
  }

  async init(): Promise<void> {
    if (this.dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(this.dbPath);
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec('PRAGMA journal_mode = WAL;');

    this.db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        uid TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        email_verified INTEGER NOT NULL DEFAULT 1,
        display_name TEXT NOT NULL,
        role TEXT NOT NULL,
        company_id TEXT,
        hr_status TEXT,
        is_demo INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS companies (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        domain TEXT NOT NULL,
        registration_email TEXT NOT NULL,
        website TEXT NOT NULL,
        status TEXT NOT NULL,
        admin_uid TEXT NOT NULL,
        admin_email TEXT NOT NULL,
        moderation_reason TEXT,
        moderated_by TEXT,
        moderated_at TEXT,
        is_demo INTEGER NOT NULL DEFAULT 0,
        integrity_hmac TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS hr_members (
        uid TEXT NOT NULL,
        company_id TEXT NOT NULL,
        email TEXT NOT NULL,
        display_name TEXT NOT NULL,
        status TEXT NOT NULL,
        invited_by TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (company_id, uid),
        UNIQUE (company_id, email)
      );

      CREATE TABLE IF NOT EXISTS offers (
        id TEXT PRIMARY KEY,
        company_id TEXT NOT NULL,
        company_name TEXT NOT NULL,
        company_domain TEXT NOT NULL,
        offer_reference TEXT NOT NULL,
        candidate_name TEXT NOT NULL,
        candidate_email TEXT NOT NULL,
        candidate_email_normalized TEXT NOT NULL,
        role_title TEXT NOT NULL,
        base_salary REAL NOT NULL,
        bonus REAL NOT NULL,
        ctc REAL NOT NULL,
        currency TEXT NOT NULL,
        joining_date TEXT NOT NULL,
        issuance_date TEXT NOT NULL,
        expiry_date TEXT NOT NULL,
        status TEXT NOT NULL,
        current_version INTEGER NOT NULL,
        current_pdf_sha256 TEXT NOT NULL,
        issued_by_uid TEXT NOT NULL,
        issued_by_email TEXT NOT NULL,
        revocation_reason TEXT,
        revoked_at TEXT,
        is_demo INTEGER NOT NULL DEFAULT 0,
        integrity_hmac TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (company_id, offer_reference)
      );

      CREATE TABLE IF NOT EXISTS offer_versions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        offer_id TEXT NOT NULL,
        version INTEGER NOT NULL,
        pdf_sha256 TEXT NOT NULL UNIQUE,
        role_title TEXT NOT NULL,
        base_salary REAL NOT NULL,
        bonus REAL NOT NULL,
        ctc REAL NOT NULL,
        currency TEXT NOT NULL,
        joining_date TEXT NOT NULL,
        issuance_date TEXT NOT NULL,
        expiry_date TEXT NOT NULL,
        issued_by_uid TEXT NOT NULL,
        issued_by_email TEXT NOT NULL,
        revision_reason TEXT,
        created_at TEXT NOT NULL,
        UNIQUE (offer_id, version),
        FOREIGN KEY (offer_id) REFERENCES offers(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS salary_shares (
        id TEXT PRIMARY KEY,
        token_hash TEXT NOT NULL UNIQUE,
        offer_id TEXT NOT NULL,
        offer_version INTEGER NOT NULL,
        owner_uid TEXT NOT NULL,
        owner_email TEXT NOT NULL,
        recipient_email TEXT NOT NULL,
        allowed_fields_json TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        revoked INTEGER NOT NULL DEFAULT 0,
        revoked_at TEXT,
        access_count INTEGER NOT NULL DEFAULT 0,
        last_accessed_at TEXT,
        recipient_verified_demo_otp TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS fraud_reports (
        id TEXT PRIMARY KEY,
        reporter_uid TEXT NOT NULL,
        reporter_email TEXT NOT NULL,
        indicator_type TEXT NOT NULL,
        raw_value TEXT NOT NULL,
        normalized_value TEXT NOT NULL,
        company_name_claimed TEXT,
        involves_verified_company INTEGER NOT NULL DEFAULT 0,
        verified_company_id TEXT,
        description TEXT NOT NULL,
        evidence_summary TEXT NOT NULL,
        status TEXT NOT NULL,
        moderator_uid TEXT,
        moderation_reason TEXT,
        moderated_at TEXT,
        company_appeal_note TEXT,
        appealed_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS blacklist_entries (
        id TEXT PRIMARY KEY,
        indicator_type TEXT NOT NULL,
        normalized_value TEXT NOT NULL,
        reason TEXT NOT NULL,
        source_report_id TEXT NOT NULL,
        involves_verified_company INTEGER NOT NULL DEFAULT 0,
        approved_by_uid TEXT NOT NULL,
        approved_at TEXT NOT NULL,
        next_review_at TEXT NOT NULL,
        active INTEGER NOT NULL DEFAULT 1,
        UNIQUE (indicator_type, normalized_value)
      );

      CREATE TABLE IF NOT EXISTS audit_logs (
        id TEXT PRIMARY KEY,
        actor_uid TEXT NOT NULL,
        actor_email TEXT NOT NULL,
        actor_role TEXT NOT NULL,
        action TEXT NOT NULL,
        target_type TEXT NOT NULL,
        target_id TEXT NOT NULL,
        company_id TEXT,
        metadata_json TEXT,
        created_at TEXT NOT NULL
      );
    `);

    const companiesSchema = this.db
      .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'companies'`)
      .get() as { sql?: string } | undefined;
    if (companiesSchema?.sql && /domain\s+TEXT\s+NOT\s+NULL\s+UNIQUE/i.test(companiesSchema.sql)) {
      this.runTransaction(() => {
        this.db.exec(`
          ALTER TABLE companies RENAME TO companies_legacy_migrate;
          CREATE TABLE companies (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            domain TEXT NOT NULL,
            registration_email TEXT NOT NULL,
            website TEXT NOT NULL,
            status TEXT NOT NULL,
            admin_uid TEXT NOT NULL,
            admin_email TEXT NOT NULL,
            moderation_reason TEXT,
            moderated_by TEXT,
            moderated_at TEXT,
            is_demo INTEGER NOT NULL DEFAULT 0,
            integrity_hmac TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
          );
          INSERT INTO companies SELECT * FROM companies_legacy_migrate;
          DROP TABLE companies_legacy_migrate;
        `);
      });
    }

    this.db.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_companies_active_domain
      ON companies(LOWER(domain))
      WHERE status != 'REJECTED';

      CREATE INDEX IF NOT EXISTS idx_users_email_lower
      ON users(LOWER(email));

      CREATE INDEX IF NOT EXISTS idx_companies_status_created
      ON companies(status, created_at DESC);

      CREATE INDEX IF NOT EXISTS idx_companies_created
      ON companies(created_at DESC);

      CREATE INDEX IF NOT EXISTS idx_hr_members_company_created
      ON hr_members(company_id, created_at DESC);

      CREATE INDEX IF NOT EXISTS idx_offers_current_sha256
      ON offers(current_pdf_sha256);

      CREATE INDEX IF NOT EXISTS idx_offers_ref_upper_domain
      ON offers(UPPER(offer_reference), LOWER(company_domain));

      CREATE INDEX IF NOT EXISTS idx_offers_company_created
      ON offers(company_id, created_at DESC);

      CREATE INDEX IF NOT EXISTS idx_offers_candidate_email_created
      ON offers(candidate_email_normalized, created_at DESC);

      CREATE INDEX IF NOT EXISTS idx_salary_shares_offer_created
      ON salary_shares(offer_id, created_at DESC);

      CREATE INDEX IF NOT EXISTS idx_salary_shares_owner_created
      ON salary_shares(owner_uid, created_at DESC);

      CREATE INDEX IF NOT EXISTS idx_salary_shares_expires
      ON salary_shares(expires_at);

      CREATE INDEX IF NOT EXISTS idx_fraud_reports_status_created
      ON fraud_reports(status, created_at DESC);

      CREATE INDEX IF NOT EXISTS idx_fraud_reports_created
      ON fraud_reports(created_at DESC);

      CREATE INDEX IF NOT EXISTS idx_fraud_reports_reporter_created
      ON fraud_reports(reporter_uid, created_at DESC);

      CREATE INDEX IF NOT EXISTS idx_fraud_reports_company_created
      ON fraud_reports(verified_company_id, created_at DESC);

      CREATE INDEX IF NOT EXISTS idx_blacklist_active_type_approved
      ON blacklist_entries(active, indicator_type, approved_at DESC);

      CREATE INDEX IF NOT EXISTS idx_blacklist_active_approved
      ON blacklist_entries(active, approved_at DESC);

      CREATE INDEX IF NOT EXISTS idx_blacklist_approved
      ON blacklist_entries(approved_at DESC);

      CREATE INDEX IF NOT EXISTS idx_blacklist_source_report
      ON blacklist_entries(source_report_id);

      CREATE INDEX IF NOT EXISTS idx_audit_logs_company_action_created
      ON audit_logs(company_id, action, created_at DESC);

      CREATE INDEX IF NOT EXISTS idx_audit_logs_company_created
      ON audit_logs(company_id, created_at DESC);

      CREATE INDEX IF NOT EXISTS idx_audit_logs_action_created
      ON audit_logs(action, created_at DESC);

      CREATE INDEX IF NOT EXISTS idx_audit_logs_created
      ON audit_logs(created_at DESC);
    `);
  }

  private runTransaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      const result = fn();
      this.db.exec('COMMIT;');
      return result;
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }
  }

  private insertAuditSync(entry: AuditLogEntry): void {
    this.db
      .prepare(
        `INSERT INTO audit_logs (id, actor_uid, actor_email, actor_role, action, target_type, target_id, company_id, metadata_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        entry.id,
        entry.actorUid,
        entry.actorEmail,
        entry.actorRole,
        entry.action,
        entry.targetType,
        entry.targetId,
        entry.companyId ?? null,
        entry.metadata ? JSON.stringify(entry.metadata) : null,
        entry.createdAt
      );
  }

  private mapUser(row: Record<string, unknown>): UserProfile {
    return {
      uid: String(row.uid),
      email: String(row.email),
      emailVerified: Boolean(row.email_verified),
      displayName: String(row.display_name),
      role: row.role as UserRole,
      companyId: row.company_id ? String(row.company_id) : null,
      hrStatus: row.hr_status ? (String(row.hr_status) as HrStatus) : null,
      isDemo: Boolean(row.is_demo),
      createdAt: String(row.created_at),
    };
  }

  private mapCompany(row: Record<string, unknown>): Company {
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

  private mapOffer(row: Record<string, unknown>, versions: OfferVersion[]): OfferRecord {
    return {
      id: String(row.id),
      companyId: String(row.company_id),
      companyName: String(row.company_name),
      companyDomain: String(row.company_domain),
      offerReference: String(row.offer_reference),
      candidateName: String(row.candidate_name),
      candidateEmail: String(row.candidate_email),
      candidateEmailNormalized: String(row.candidate_email_normalized),
      roleTitle: String(row.role_title),
      baseSalary: Number(row.base_salary),
      bonus: Number(row.bonus),
      ctc: Number(row.ctc),
      currency: String(row.currency),
      joiningDate: String(row.joining_date),
      issuanceDate: String(row.issuance_date),
      expiryDate: String(row.expiry_date),
      status: row.status as OfferRecord['status'],
      currentVersion: Number(row.current_version),
      currentPdfSha256: String(row.current_pdf_sha256),
      issuedByUid: String(row.issued_by_uid),
      issuedByEmail: String(row.issued_by_email),
      revocationReason: row.revocation_reason ? String(row.revocation_reason) : undefined,
      revokedAt: row.revoked_at ? String(row.revoked_at) : undefined,
      versions,
      isDemo: Boolean(row.is_demo),
      integrityHmac: row.integrity_hmac ? String(row.integrity_hmac) : undefined,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  private mapOfferVersion(r: Record<string, unknown>): OfferVersion {
    return {
      version: Number(r.version),
      pdfSha256: String(r.pdf_sha256),
      roleTitle: String(r.role_title),
      baseSalary: Number(r.base_salary),
      bonus: Number(r.bonus),
      ctc: Number(r.ctc),
      currency: String(r.currency),
      joiningDate: String(r.joining_date),
      issuanceDate: String(r.issuance_date),
      expiryDate: String(r.expiry_date),
      issuedByUid: String(r.issued_by_uid),
      issuedByEmail: String(r.issued_by_email),
      revisionReason: r.revision_reason ? String(r.revision_reason) : undefined,
      createdAt: String(r.created_at),
    };
  }

  private loadOfferVersions(offerId: string): OfferVersion[] {
    const rows = this.db
      .prepare('SELECT * FROM offer_versions WHERE offer_id = ? ORDER BY version ASC')
      .all(offerId) as Record<string, unknown>[];
    return rows.map((r) => this.mapOfferVersion(r));
  }

  private loadVersionsForOfferIds(offerIds: string[]): Map<string, OfferVersion[]> {
    const map = new Map<string, OfferVersion[]>();
    if (offerIds.length === 0) return map;
    const placeholders = offerIds.map(() => '?').join(', ');
    const rows = this.db
      .prepare(
        `SELECT * FROM offer_versions WHERE offer_id IN (${placeholders}) ORDER BY offer_id ASC, version ASC`
      )
      .all(...offerIds) as Record<string, unknown>[];
    for (const r of rows) {
      const oid = String(r.offer_id);
      const list = map.get(oid);
      const mapped = this.mapOfferVersion(r);
      if (list) list.push(mapped);
      else map.set(oid, [mapped]);
    }
    return map;
  }

  private mapShare(row: Record<string, unknown>): StoredSalaryShare {
    return {
      id: String(row.id),
      tokenHash: String(row.token_hash),
      offerId: String(row.offer_id),
      offerVersion: Number(row.offer_version),
      ownerUid: String(row.owner_uid),
      ownerEmail: String(row.owner_email),
      recipientEmail: String(row.recipient_email),
      allowedFields: JSON.parse(String(row.allowed_fields_json)),
      expiresAt: String(row.expires_at),
      revoked: Boolean(row.revoked),
      revokedAt: row.revoked_at ? String(row.revoked_at) : undefined,
      accessCount: Number(row.access_count),
      lastAccessedAt: row.last_accessed_at ? String(row.last_accessed_at) : undefined,
      recipientVerifiedDemoOtp: row.recipient_verified_demo_otp
        ? String(row.recipient_verified_demo_otp)
        : undefined,
      createdAt: String(row.created_at),
    };
  }

  private mapFraudReport(row: Record<string, unknown>): FraudReport {
    return {
      id: String(row.id),
      reporterUid: String(row.reporter_uid),
      reporterEmail: String(row.reporter_email),
      indicatorType: row.indicator_type as FraudIndicatorType,
      rawValue: String(row.raw_value),
      normalizedValue: String(row.normalized_value),
      companyNameClaimed: row.company_name_claimed ? String(row.company_name_claimed) : undefined,
      involvesVerifiedCompany: Boolean(row.involves_verified_company),
      verifiedCompanyId: row.verified_company_id ? String(row.verified_company_id) : undefined,
      description: String(row.description),
      evidenceSummary: String(row.evidence_summary),
      status: row.status as FraudReportStatus,
      moderatorUid: row.moderator_uid ? String(row.moderator_uid) : undefined,
      moderationReason: row.moderation_reason ? String(row.moderation_reason) : undefined,
      moderatedAt: row.moderated_at ? String(row.moderated_at) : undefined,
      companyAppealNote: row.company_appeal_note ? String(row.company_appeal_note) : undefined,
      appealedAt: row.appealed_at ? String(row.appealed_at) : undefined,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  private mapBlacklistEntry(row: Record<string, unknown>): BlacklistEntry {
    return {
      id: String(row.id),
      indicatorType: row.indicator_type as FraudIndicatorType,
      normalizedValue: String(row.normalized_value),
      reason: String(row.reason),
      sourceReportId: String(row.source_report_id),
      involvesVerifiedCompany: Boolean(row.involves_verified_company),
      approvedByUid: String(row.approved_by_uid),
      approvedAt: String(row.approved_at),
      nextReviewAt: String(row.next_review_at),
      active: Boolean(row.active),
    };
  }

  async getUserByUid(uid: string): Promise<UserProfile | null> {
    const row = this.db.prepare('SELECT * FROM users WHERE uid = ?').get(uid) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapUser(row) : null;
  }

  async getUserByEmail(email: string): Promise<UserProfile | null> {
    const row = this.db
      .prepare('SELECT * FROM users WHERE LOWER(email) = LOWER(?)')
      .get(email.trim()) as Record<string, unknown> | undefined;
    return row ? this.mapUser(row) : null;
  }

  async upsertUser(user: UserProfile): Promise<UserProfile> {
    const row = this.db
      .prepare(
        `INSERT INTO users (uid, email, email_verified, display_name, role, company_id, hr_status, is_demo, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(uid) DO UPDATE SET
           email = excluded.email,
           email_verified = excluded.email_verified,
           display_name = excluded.display_name,
           role = excluded.role,
           company_id = excluded.company_id,
           hr_status = excluded.hr_status
         RETURNING *`
      )
      .get(
        user.uid,
        user.email.toLowerCase(),
        user.emailVerified ? 1 : 0,
        user.displayName,
        user.role,
        user.companyId,
        user.hrStatus,
        user.isDemo ? 1 : 0,
        user.createdAt
      ) as Record<string, unknown>;
    return this.mapUser(row);
  }

  async migrateUserUid(oldUid: string, newUid: string): Promise<UserProfile> {
    return this.runTransaction(() => {
      if (oldUid === newUid) {
        const current = this.db.prepare('SELECT * FROM users WHERE uid = ?').get(oldUid) as
          | Record<string, unknown>
          | undefined;
        if (!current) throw new StoreNotFoundError('User not found.');
        return this.mapUser(current);
      }

      const existingNew = this.db.prepare('SELECT * FROM users WHERE uid = ?').get(newUid) as
        | Record<string, unknown>
        | undefined;
      if (existingNew) {
        return this.mapUser(existingNew);
      }

      const oldRow = this.db.prepare('SELECT * FROM users WHERE uid = ?').get(oldUid) as
        | Record<string, unknown>
        | undefined;
      if (!oldRow) throw new StoreNotFoundError('Pre-invited user not found.');

      this.db.prepare('UPDATE users SET uid = ? WHERE uid = ?').run(newUid, oldUid);
      this.db.prepare('UPDATE hr_members SET uid = ? WHERE uid = ?').run(newUid, oldUid);
      this.db.prepare('UPDATE salary_shares SET owner_uid = ? WHERE owner_uid = ?').run(newUid, oldUid);
      this.db.prepare('UPDATE fraud_reports SET reporter_uid = ? WHERE reporter_uid = ?').run(newUid, oldUid);
      this.db.prepare('UPDATE offers SET issued_by_uid = ? WHERE issued_by_uid = ?').run(newUid, oldUid);
      this.db.prepare('UPDATE offer_versions SET issued_by_uid = ? WHERE issued_by_uid = ?').run(newUid, oldUid);

      const updated = this.db.prepare('SELECT * FROM users WHERE uid = ?').get(newUid) as Record<
        string,
        unknown
      >;
      return this.mapUser(updated);
    });
  }

  async updateUserRoleAndCompany(
    uid: string,
    role: UserRole,
    companyId: string | null,
    hrStatus: HrStatus | null
  ): Promise<void> {
    this.db
      .prepare('UPDATE users SET role = ?, company_id = ?, hr_status = ? WHERE uid = ?')
      .run(role, companyId, hrStatus, uid);
  }

  async createCompanyRegistration(
    company: Company,
    adminUser: UserProfile,
    auditLog: AuditLogEntry
  ): Promise<Company> {
    return this.runTransaction(() => {
      const existing = this.db
        .prepare(`SELECT id FROM companies WHERE LOWER(domain) = LOWER(?) AND status != 'REJECTED'`)
        .get(company.domain);
      if (existing) {
        throw new StoreConflictError(
          `A registration already exists for domain ${company.domain}.`,
          'DOMAIN_EXISTS'
        );
      }

      this.db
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

      this.db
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

      this.insertAuditSync(auditLog);
      return company;
    });
  }

  async getCompanyById(companyId: string): Promise<Company | null> {
    const row = this.db.prepare('SELECT * FROM companies WHERE id = ?').get(companyId) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapCompany(row) : null;
  }

  async getCompanyByDomain(domain: string): Promise<Company | null> {
    const row = this.db
      .prepare(
        `SELECT * FROM companies
         WHERE LOWER(domain) = LOWER(?)
         ORDER BY CASE WHEN status != 'REJECTED' THEN 0 ELSE 1 END, created_at DESC
         LIMIT 1`
      )
      .get(domain.trim()) as Record<string, unknown> | undefined;
    return row ? this.mapCompany(row) : null;
  }

  async listCompanies(
    status?: CompanyStatus,
    pagination?: ListPaginationOptions
  ): Promise<Company[]> {
    const { limit, offset } = resolveListPagination(pagination);
    const rows = status
      ? (this.db
          .prepare('SELECT * FROM companies WHERE status = ? ORDER BY created_at DESC LIMIT ? OFFSET ?')
          .all(status, limit, offset) as Record<string, unknown>[])
      : (this.db
          .prepare('SELECT * FROM companies ORDER BY created_at DESC LIMIT ? OFFSET ?')
          .all(limit, offset) as Record<string, unknown>[]);
    return rows.map((r) => this.mapCompany(r));
  }

  async moderateCompany(
    companyId: string,
    status: CompanyStatus,
    moderatorUid: string,
    reason: string,
    auditLog: AuditLogEntry
  ): Promise<Company> {
    return this.runTransaction(() => {
      const existing = this.db.prepare('SELECT * FROM companies WHERE id = ?').get(companyId) as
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

      const updated = this.db
        .prepare(
          `UPDATE companies SET status = ?, moderation_reason = ?, moderated_by = ?, moderated_at = ?, integrity_hmac = ?, updated_at = ? WHERE id = ? RETURNING *`
        )
        .get(status, reason, moderatorUid, now, updatedHmac, now, companyId) as Record<
        string,
        unknown
      >;

      // Release applicant user from rejected company so domain squatting/rejection never bricks accounts
      if (status === 'REJECTED') {
        this.db
          .prepare(
            `UPDATE users SET role = 'CANDIDATE', company_id = NULL, hr_status = NULL WHERE uid = ? AND company_id = ?`
          )
          .run(String(existing.admin_uid), companyId);
      }

      this.insertAuditSync(auditLog);
      return this.mapCompany(updated);
    });
  }

  async listHrMembers(
    companyId: string,
    pagination?: ListPaginationOptions
  ): Promise<HrMember[]> {
    const { limit, offset } = resolveListPagination(pagination);
    const rows = this.db
      .prepare('SELECT * FROM hr_members WHERE company_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?')
      .all(companyId, limit, offset) as Record<string, unknown>[];
    return rows.map((r) => ({
      uid: String(r.uid),
      companyId: String(r.company_id),
      email: String(r.email),
      displayName: String(r.display_name),
      status: r.status as HrStatus,
      invitedBy: String(r.invited_by),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));
  }

  async getHrMember(companyId: string, uid: string): Promise<HrMember | null> {
    const r = this.db
      .prepare('SELECT * FROM hr_members WHERE company_id = ? AND uid = ?')
      .get(companyId, uid) as Record<string, unknown> | undefined;
    if (!r) return null;
    return {
      uid: String(r.uid),
      companyId: String(r.company_id),
      email: String(r.email),
      displayName: String(r.display_name),
      status: r.status as HrStatus,
      invitedBy: String(r.invited_by),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  async inviteOrAuthorizeHr(
    member: HrMember,
    userProfile: UserProfile,
    auditLog: AuditLogEntry
  ): Promise<HrMember> {
    return this.runTransaction(() => {
      const existingByEmail = this.db
        .prepare('SELECT uid FROM hr_members WHERE company_id = ? AND LOWER(email) = LOWER(?)')
        .get(member.companyId, member.email);
      if (existingByEmail) {
        throw new StoreConflictError('HR member already exists for this company.', 'HR_EXISTS');
      }

      this.db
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

      this.db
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

      this.insertAuditSync(auditLog);
      return member;
    });
  }

  async updateHrStatus(
    companyId: string,
    uid: string,
    status: HrStatus,
    auditLog: AuditLogEntry
  ): Promise<HrMember> {
    return this.runTransaction(() => {
      const existing = this.db
        .prepare('SELECT * FROM hr_members WHERE company_id = ? AND uid = ?')
        .get(companyId, uid) as Record<string, unknown> | undefined;
      if (!existing) throw new StoreNotFoundError('HR member not found.');

      const now = new Date().toISOString();
      const updated = this.db
        .prepare(
          'UPDATE hr_members SET status = ?, updated_at = ? WHERE company_id = ? AND uid = ? RETURNING *'
        )
        .get(status, now, companyId, uid) as Record<string, unknown>;
      this.db
        .prepare('UPDATE users SET hr_status = ? WHERE uid = ? AND company_id = ?')
        .run(status, uid, companyId);

      this.insertAuditSync(auditLog);
      return {
        uid: String(updated.uid),
        companyId: String(updated.company_id),
        email: String(updated.email),
        displayName: String(updated.display_name),
        status: updated.status as HrStatus,
        invitedBy: String(updated.invited_by),
        createdAt: String(updated.created_at),
        updatedAt: String(updated.updated_at),
      };
    });
  }

  async createOfferAtomic(input: CreateOfferInput): Promise<OfferRecord> {
    const { offer, auditLog } = input;
    return this.runTransaction(() => {
      const dupRef = this.db
        .prepare('SELECT id FROM offers WHERE company_id = ? AND UPPER(offer_reference) = UPPER(?)')
        .get(offer.companyId, offer.offerReference);
      if (dupRef) {
        throw new StoreConflictError(
          `Offer reference "${offer.offerReference}" already exists for this company.`,
          'DUPLICATE_OFFER_REFERENCE'
        );
      }

      const dupHash = this.db
        .prepare('SELECT offer_id FROM offer_versions WHERE pdf_sha256 = ?')
        .get(offer.currentPdfSha256);
      if (dupHash) {
        throw new StoreConflictError(
          'An offer with this exact PDF SHA-256 hash has already been registered.',
          'DUPLICATE_PDF_HASH'
        );
      }

      this.db
        .prepare(
          `INSERT INTO offers (
            id, company_id, company_name, company_domain, offer_reference,
            candidate_name, candidate_email, candidate_email_normalized,
            role_title, base_salary, bonus, ctc, currency,
            joining_date, issuance_date, expiry_date, status,
            current_version, current_pdf_sha256, issued_by_uid, issued_by_email,
            is_demo, integrity_hmac, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          offer.id,
          offer.companyId,
          offer.companyName,
          offer.companyDomain,
          offer.offerReference,
          offer.candidateName,
          offer.candidateEmail,
          offer.candidateEmailNormalized,
          offer.roleTitle,
          offer.baseSalary,
          offer.bonus,
          offer.ctc,
          offer.currency,
          offer.joiningDate,
          offer.issuanceDate,
          offer.expiryDate,
          offer.status,
          offer.currentVersion,
          offer.currentPdfSha256,
          offer.issuedByUid,
          offer.issuedByEmail,
          offer.isDemo ? 1 : 0,
          offer.integrityHmac ?? null,
          offer.createdAt,
          offer.updatedAt
        );

      const v = offer.versions[0];
      this.db
        .prepare(
          `INSERT INTO offer_versions (
            offer_id, version, pdf_sha256, role_title, base_salary, bonus, ctc, currency,
            joining_date, issuance_date, expiry_date, issued_by_uid, issued_by_email, revision_reason, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          offer.id,
          v.version,
          v.pdfSha256,
          v.roleTitle,
          v.baseSalary,
          v.bonus,
          v.ctc,
          v.currency,
          v.joiningDate,
          v.issuanceDate,
          v.expiryDate,
          v.issuedByUid,
          v.issuedByEmail,
          v.revisionReason ?? null,
          v.createdAt
        );

      this.insertAuditSync(auditLog);
      return offer;
    });
  }

  async reviseOfferAtomic(input: ReviseOfferInput): Promise<OfferRecord> {
    return this.runTransaction(() => {
      const existingRow = this.db
        .prepare('SELECT * FROM offers WHERE id = ? AND company_id = ?')
        .get(input.offerId, input.companyId) as Record<string, unknown> | undefined;
      if (!existingRow) throw new StoreNotFoundError('Offer not found for this company.');
      if (existingRow.status === 'REVOKED') {
        throw new StoreConflictError('Cannot revise a revoked offer.', 'OFFER_REVOKED');
      }

      const dupHash = this.db
        .prepare('SELECT offer_id FROM offer_versions WHERE pdf_sha256 = ?')
        .get(input.newVersion.pdfSha256);
      if (dupHash) {
        throw new StoreConflictError(
          'This exact PDF SHA-256 hash is already registered to an offer version.',
          'DUPLICATE_PDF_HASH'
        );
      }

      const now = new Date().toISOString();
      const v = input.newVersion;

      const updated = this.db
        .prepare(
          `UPDATE offers SET
            role_title = ?, base_salary = ?, bonus = ?, ctc = ?, currency = ?,
            joining_date = ?, issuance_date = ?, expiry_date = ?,
            status = 'ACTIVE', current_version = ?, current_pdf_sha256 = ?,
            issued_by_uid = ?, issued_by_email = ?, integrity_hmac = ?, updated_at = ?
           WHERE id = ?
           RETURNING *`
        )
        .get(
          v.roleTitle,
          v.baseSalary,
          v.bonus,
          v.ctc,
          v.currency,
          v.joiningDate,
          v.issuanceDate,
          v.expiryDate,
          v.version,
          v.pdfSha256,
          v.issuedByUid,
          v.issuedByEmail,
          input.updatedOfferFields.integrityHmac ?? null,
          now,
          input.offerId
        ) as Record<string, unknown>;

      this.db
        .prepare(
          `INSERT INTO offer_versions (
            offer_id, version, pdf_sha256, role_title, base_salary, bonus, ctc, currency,
            joining_date, issuance_date, expiry_date, issued_by_uid, issued_by_email, revision_reason, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          input.offerId,
          v.version,
          v.pdfSha256,
          v.roleTitle,
          v.baseSalary,
          v.bonus,
          v.ctc,
          v.currency,
          v.joiningDate,
          v.issuanceDate,
          v.expiryDate,
          v.issuedByUid,
          v.issuedByEmail,
          v.revisionReason ?? null,
          v.createdAt
        );

      this.insertAuditSync(input.auditLog);
      return this.mapOffer(updated, this.loadOfferVersions(input.offerId));
    });
  }

  async revokeOfferAtomic(input: RevokeOfferInput): Promise<OfferRecord> {
    return this.runTransaction(() => {
      const existingRow = this.db
        .prepare('SELECT * FROM offers WHERE id = ? AND company_id = ?')
        .get(input.offerId, input.companyId) as Record<string, unknown> | undefined;
      if (!existingRow) throw new StoreNotFoundError('Offer not found for this company.');
      if (existingRow.status === 'REVOKED') {
        throw new StoreConflictError('Offer is already revoked.', 'ALREADY_REVOKED');
      }

      const updatedHmac = computeOfferHmac(config.hmacSecret, {
        id: input.offerId,
        companyId: String(existingRow.company_id),
        offerReference: String(existingRow.offer_reference),
        candidateEmailNormalized: String(existingRow.candidate_email_normalized),
        currentVersion: Number(existingRow.current_version),
        currentPdfSha256: String(existingRow.current_pdf_sha256),
        status: 'REVOKED',
        issuanceDate: String(existingRow.issuance_date),
        expiryDate: String(existingRow.expiry_date),
      });

      const updated = this.db
        .prepare(
          `UPDATE offers SET status = 'REVOKED', revocation_reason = ?, revoked_at = ?, integrity_hmac = ?, updated_at = ? WHERE id = ? RETURNING *`
        )
        .get(input.reason, input.revokedAt, updatedHmac, input.revokedAt, input.offerId) as Record<
        string,
        unknown
      >;

      // Revocation immediately invalidates all active salary shares for this offer
      this.db
        .prepare(
          `UPDATE salary_shares SET revoked = 1, revoked_at = ? WHERE offer_id = ? AND revoked = 0`
        )
        .run(input.revokedAt, input.offerId);

      this.insertAuditSync(input.auditLog);
      return this.mapOffer(updated, this.loadOfferVersions(input.offerId));
    });
  }

  async getOfferById(offerId: string): Promise<OfferRecord | null> {
    const row = this.db.prepare('SELECT * FROM offers WHERE id = ?').get(offerId) as
      | Record<string, unknown>
      | undefined;
    if (!row) return null;
    return this.mapOffer(row, this.loadOfferVersions(offerId));
  }

  async getOfferBySha256(sha256: string): Promise<OfferRecord | null> {
    const row = this.db
      .prepare('SELECT * FROM offers WHERE current_pdf_sha256 = ?')
      .get(sha256) as Record<string, unknown> | undefined;
    if (!row) return null;
    return this.mapOffer(row, this.loadOfferVersions(String(row.id)));
  }

  async findOfferVersionBySha256(
    sha256: string
  ): Promise<{ offer: OfferRecord; version: OfferVersion } | null> {
    const row = this.db
      .prepare(
        `SELECT o.*, ov.version AS matched_version
         FROM offer_versions ov
         JOIN offers o ON o.id = ov.offer_id
         WHERE ov.pdf_sha256 = ?`
      )
      .get(sha256) as Record<string, unknown> | undefined;
    if (!row) return null;
    const versions = this.loadOfferVersions(String(row.id));
    const matchedVersionNum = Number(row.matched_version);
    const offer = this.mapOffer(row, versions);
    const version = offer.versions.find((v) => v.version === matchedVersionNum);
    if (!version) return null;
    return { offer, version };
  }

  async getOfferByReference(
    offerReference: string,
    companyDomain?: string
  ): Promise<OfferRecord | null> {
    const row = companyDomain
      ? (this.db
          .prepare(
            'SELECT * FROM offers WHERE UPPER(offer_reference) = UPPER(?) AND LOWER(company_domain) = LOWER(?)'
          )
          .get(offerReference.trim(), companyDomain.trim()) as Record<string, unknown> | undefined)
      : (this.db
          .prepare('SELECT * FROM offers WHERE UPPER(offer_reference) = UPPER(?) LIMIT 1')
          .get(offerReference.trim()) as Record<string, unknown> | undefined);
    if (!row) return null;
    return this.mapOffer(row, this.loadOfferVersions(String(row.id)));
  }

  async listOffersByCompany(
    companyId: string,
    pagination?: ListPaginationOptions
  ): Promise<OfferRecord[]> {
    const { limit, offset } = resolveListPagination(pagination);
    const rows = this.db
      .prepare('SELECT * FROM offers WHERE company_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?')
      .all(companyId, limit, offset) as Record<string, unknown>[];
    if (rows.length === 0) return [];
    const versionsByOffer = this.loadVersionsForOfferIds(rows.map((r) => String(r.id)));
    return rows.map((r) => this.mapOffer(r, versionsByOffer.get(String(r.id)) ?? []));
  }

  async listOffersByCandidateEmail(
    emailNormalized: string,
    pagination?: ListPaginationOptions
  ): Promise<OfferRecord[]> {
    const { limit, offset } = resolveListPagination(pagination);
    const rows = this.db
      .prepare(
        'SELECT * FROM offers WHERE candidate_email_normalized = ? ORDER BY created_at DESC LIMIT ? OFFSET ?'
      )
      .all(emailNormalized.toLowerCase(), limit, offset) as Record<string, unknown>[];
    if (rows.length === 0) return [];
    const versionsByOffer = this.loadVersionsForOfferIds(rows.map((r) => String(r.id)));
    return rows.map((r) => this.mapOffer(r, versionsByOffer.get(String(r.id)) ?? []));
  }

  async markOfferExpiredIfNeeded(
    offerId: string,
    knownOffer?: OfferRecord
  ): Promise<OfferRecord | null> {
    const offer = knownOffer ?? (await this.getOfferById(offerId));
    if (!offer) return null;
    const today = new Date().toISOString().slice(0, 10);
    if (offer.status === 'ACTIVE' && offer.expiryDate < today) {
      const updatedAt = new Date().toISOString();
      const updatedHmac = computeOfferHmac(config.hmacSecret, {
        id: offer.id,
        companyId: offer.companyId,
        offerReference: offer.offerReference,
        candidateEmailNormalized: offer.candidateEmailNormalized,
        currentVersion: offer.currentVersion,
        currentPdfSha256: offer.currentPdfSha256,
        status: 'EXPIRED',
        issuanceDate: offer.issuanceDate,
        expiryDate: offer.expiryDate,
      });
      this.db
        .prepare(`UPDATE offers SET status = 'EXPIRED', integrity_hmac = ?, updated_at = ? WHERE id = ?`)
        .run(updatedHmac, updatedAt, offerId);
      return { ...offer, status: 'EXPIRED', integrityHmac: updatedHmac, updatedAt };
    }
    return offer;
  }

  async createSalaryShare(
    share: StoredSalaryShare,
    auditLog: AuditLogEntry
  ): Promise<StoredSalaryShare> {
    return this.runTransaction(() => {
      this.db
        .prepare(
          `INSERT INTO salary_shares (
            id, token_hash, offer_id, offer_version, owner_uid, owner_email,
            recipient_email, allowed_fields_json, expires_at, revoked, access_count,
            recipient_verified_demo_otp, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          share.id,
          share.tokenHash,
          share.offerId,
          share.offerVersion,
          share.ownerUid,
          share.ownerEmail.toLowerCase(),
          share.recipientEmail.toLowerCase(),
          JSON.stringify(share.allowedFields),
          share.expiresAt,
          share.revoked ? 1 : 0,
          share.accessCount,
          share.recipientVerifiedDemoOtp ?? null,
          share.createdAt
        );
      this.insertAuditSync(auditLog);
      return share;
    });
  }

  async getSalaryShareById(shareId: string): Promise<StoredSalaryShare | null> {
    const row = this.db.prepare('SELECT * FROM salary_shares WHERE id = ?').get(shareId) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapShare(row) : null;
  }

  async getSalaryShareByTokenHash(tokenHash: string): Promise<StoredSalaryShare | null> {
    const row = this.db
      .prepare('SELECT * FROM salary_shares WHERE token_hash = ?')
      .get(tokenHash) as Record<string, unknown> | undefined;
    return row ? this.mapShare(row) : null;
  }

  async listSharesForOffer(
    offerId: string,
    pagination?: ListPaginationOptions
  ): Promise<StoredSalaryShare[]> {
    const { limit, offset } = resolveListPagination(pagination);
    const rows = this.db
      .prepare('SELECT * FROM salary_shares WHERE offer_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?')
      .all(offerId, limit, offset) as Record<string, unknown>[];
    return rows.map((r) => this.mapShare(r));
  }

  async listSharesByOwner(
    ownerUid: string,
    pagination?: ListPaginationOptions
  ): Promise<StoredSalaryShare[]> {
    const { limit, offset } = resolveListPagination(pagination);
    const rows = this.db
      .prepare('SELECT * FROM salary_shares WHERE owner_uid = ? ORDER BY created_at DESC LIMIT ? OFFSET ?')
      .all(ownerUid, limit, offset) as Record<string, unknown>[];
    return rows.map((r) => this.mapShare(r));
  }

  async purgeExpiredShares(cutoffIso: string, auditLog: AuditLogEntry): Promise<number> {
    return this.runTransaction(() => {
      const info = this.db
        .prepare('DELETE FROM salary_shares WHERE expires_at < ?')
        .run(cutoffIso);
      this.insertAuditSync(auditLog);
      return Number(info.changes || 0);
    });
  }

  async deleteOrAnonymizeUserAccount(
    uid: string,
    auditLog: AuditLogEntry
  ): Promise<{ revokedShares: number }> {
    return this.runTransaction(() => {
      const now = new Date().toISOString();
      const shareRes = this.db
        .prepare('UPDATE salary_shares SET revoked = 1, revoked_at = ? WHERE owner_uid = ? AND revoked = 0')
        .run(now, uid);
      this.db
        .prepare(
          `UPDATE fraud_reports SET reporter_email = '[DELETED_USER]' WHERE reporter_uid = ?`
        )
        .run(uid);
      this.db.prepare('DELETE FROM hr_members WHERE uid = ?').run(uid);
      this.db.prepare('DELETE FROM users WHERE uid = ?').run(uid);
      this.insertAuditSync(auditLog);
      return { revokedShares: Number(shareRes.changes || 0) };
    });
  }

  async revokeShare(
    shareId: string,
    ownerUid: string,
    auditLog: AuditLogEntry
  ): Promise<StoredSalaryShare> {
    return this.runTransaction(() => {
      const existing = this.db
        .prepare('SELECT * FROM salary_shares WHERE id = ?')
        .get(shareId) as Record<string, unknown> | undefined;
      if (!existing) throw new StoreNotFoundError('Salary share not found.');
      if (String(existing.owner_uid) !== ownerUid) {
        throw new StoreConflictError('Not authorized to revoke this share.', 'FORBIDDEN');
      }
      const now = new Date().toISOString();
      const updated = this.db
        .prepare('UPDATE salary_shares SET revoked = 1, revoked_at = ? WHERE id = ? RETURNING *')
        .get(now, shareId) as Record<string, unknown>;
      this.insertAuditSync(auditLog);
      return this.mapShare(updated);
    });
  }

  async recordShareAccess(shareId: string, accessedAt: string): Promise<void> {
    this.db
      .prepare(
        'UPDATE salary_shares SET access_count = access_count + 1, last_accessed_at = ? WHERE id = ?'
      )
      .run(accessedAt, shareId);
  }

  async createFraudReport(report: FraudReport, auditLog: AuditLogEntry): Promise<FraudReport> {
    return this.runTransaction(() => {
      this.db
        .prepare(
          `INSERT INTO fraud_reports (
            id, reporter_uid, reporter_email, indicator_type, raw_value, normalized_value,
            company_name_claimed, involves_verified_company, verified_company_id,
            description, evidence_summary, status, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          report.id,
          report.reporterUid,
          report.reporterEmail.toLowerCase(),
          report.indicatorType,
          report.rawValue,
          report.normalizedValue,
          report.companyNameClaimed ?? null,
          report.involvesVerifiedCompany ? 1 : 0,
          report.verifiedCompanyId ?? null,
          report.description,
          report.evidenceSummary,
          report.status,
          report.createdAt,
          report.updatedAt
        );
      this.insertAuditSync(auditLog);
      return report;
    });
  }

  async getFraudReportById(reportId: string): Promise<FraudReport | null> {
    const row = this.db.prepare('SELECT * FROM fraud_reports WHERE id = ?').get(reportId) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapFraudReport(row) : null;
  }

  async listFraudReports(
    status?: FraudReportStatus,
    pagination?: ListPaginationOptions
  ): Promise<FraudReport[]> {
    const { limit, offset } = resolveListPagination(pagination);
    const rows = status
      ? (this.db
          .prepare('SELECT * FROM fraud_reports WHERE status = ? ORDER BY created_at DESC LIMIT ? OFFSET ?')
          .all(status, limit, offset) as Record<string, unknown>[])
      : (this.db
          .prepare('SELECT * FROM fraud_reports ORDER BY created_at DESC LIMIT ? OFFSET ?')
          .all(limit, offset) as Record<string, unknown>[]);
    return rows.map((r) => this.mapFraudReport(r));
  }

  async listFraudReportsByReporter(
    reporterUid: string,
    pagination?: ListPaginationOptions
  ): Promise<FraudReport[]> {
    const { limit, offset } = resolveListPagination(pagination);
    const rows = this.db
      .prepare('SELECT * FROM fraud_reports WHERE reporter_uid = ? ORDER BY created_at DESC LIMIT ? OFFSET ?')
      .all(reporterUid, limit, offset) as Record<string, unknown>[];
    return rows.map((r) => this.mapFraudReport(r));
  }

  async listFraudReportsByCompany(
    verifiedCompanyId: string,
    pagination?: ListPaginationOptions
  ): Promise<FraudReport[]> {
    const { limit, offset } = resolveListPagination(pagination);
    const rows = this.db
      .prepare(
        'SELECT * FROM fraud_reports WHERE verified_company_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?'
      )
      .all(verifiedCompanyId, limit, offset) as Record<string, unknown>[];
    return rows.map((r) => this.mapFraudReport(r));
  }

  async moderateFraudReport(params: {
    reportId: string;
    status: 'APPROVED' | 'REJECTED';
    moderatorUid: string;
    reason: string;
    blacklistEntry?: BlacklistEntry;
    auditLog: AuditLogEntry;
  }): Promise<FraudReport> {
    return this.runTransaction(() => {
      const now = new Date().toISOString();
      const updated = this.db
        .prepare(
          `UPDATE fraud_reports SET status = ?, moderator_uid = ?, moderation_reason = ?, moderated_at = ?, updated_at = ? WHERE id = ? RETURNING *`
        )
        .get(params.status, params.moderatorUid, params.reason, now, now, params.reportId) as
        | Record<string, unknown>
        | undefined;
      if (!updated) throw new StoreNotFoundError('Fraud report not found.');

      if (params.status === 'APPROVED' && params.blacklistEntry) {
        const b = params.blacklistEntry;
        this.db
          .prepare(
            `INSERT INTO blacklist_entries (
              id, indicator_type, normalized_value, reason, source_report_id,
              involves_verified_company, approved_by_uid, approved_at, next_review_at, active
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(indicator_type, normalized_value) DO UPDATE SET
              reason = excluded.reason,
              source_report_id = excluded.source_report_id,
              approved_by_uid = excluded.approved_by_uid,
              approved_at = excluded.approved_at,
              next_review_at = excluded.next_review_at,
              active = 1`
          )
          .run(
            b.id,
            b.indicatorType,
            b.normalizedValue,
            b.reason,
            b.sourceReportId,
            b.involvesVerifiedCompany ? 1 : 0,
            b.approvedByUid,
            b.approvedAt,
            b.nextReviewAt,
            b.active ? 1 : 0
          );
      } else if (params.status === 'REJECTED') {
        this.db
          .prepare('UPDATE blacklist_entries SET active = 0 WHERE source_report_id = ?')
          .run(params.reportId);
      }

      this.insertAuditSync(params.auditLog);
      return this.mapFraudReport(updated);
    });
  }

  async submitFraudAppeal(
    reportId: string,
    appealNote: string,
    auditLog: AuditLogEntry
  ): Promise<FraudReport> {
    return this.runTransaction(() => {
      const now = new Date().toISOString();
      const updated = this.db
        .prepare(
          `UPDATE fraud_reports SET status = 'APPEALED', company_appeal_note = ?, appealed_at = ?, updated_at = ? WHERE id = ? RETURNING *`
        )
        .get(appealNote, now, now, reportId) as Record<string, unknown> | undefined;
      if (!updated) throw new StoreNotFoundError('Fraud report not found.');

      this.insertAuditSync(auditLog);
      return this.mapFraudReport(updated);
    });
  }

  async listActiveBlacklist(
    type?: FraudIndicatorType,
    pagination?: ListPaginationOptions
  ): Promise<BlacklistEntry[]> {
    const { limit, offset } = resolveListPagination(pagination);
    const rows = type
      ? (this.db
          .prepare(
            'SELECT * FROM blacklist_entries WHERE active = 1 AND indicator_type = ? ORDER BY approved_at DESC LIMIT ? OFFSET ?'
          )
          .all(type, limit, offset) as Record<string, unknown>[])
      : (this.db
          .prepare(
            'SELECT * FROM blacklist_entries WHERE active = 1 ORDER BY approved_at DESC LIMIT ? OFFSET ?'
          )
          .all(limit, offset) as Record<string, unknown>[]);
    return rows.map((r) => this.mapBlacklistEntry(r));
  }

  async listAllBlacklistEntries(pagination?: ListPaginationOptions): Promise<BlacklistEntry[]> {
    const { limit, offset } = resolveListPagination(pagination);
    const rows = this.db
      .prepare('SELECT * FROM blacklist_entries ORDER BY approved_at DESC LIMIT ? OFFSET ?')
      .all(limit, offset) as Record<string, unknown>[];
    return rows.map((r) => this.mapBlacklistEntry(r));
  }

  async findBlacklistMatches(
    indicators: { type: FraudIndicatorType; normalizedValue: string }[]
  ): Promise<BlacklistEntry[]> {
    if (indicators.length === 0) return [];
    const grouped = new Map<FraudIndicatorType, string[]>();
    for (const ind of indicators) {
      const list = grouped.get(ind.type);
      if (list) {
        if (!list.includes(ind.normalizedValue)) list.push(ind.normalizedValue);
      } else {
        grouped.set(ind.type, [ind.normalizedValue]);
      }
    }
    const results: BlacklistEntry[] = [];
    const seen = new Set<string>();
    for (const [indicatorType, values] of grouped) {
      const placeholders = values.map(() => '?').join(', ');
      const rows = this.db
        .prepare(
          `SELECT * FROM blacklist_entries WHERE active = 1 AND indicator_type = ? AND normalized_value IN (${placeholders})`
        )
        .all(indicatorType, ...values) as Record<string, unknown>[];
      for (const row of rows) {
        const id = String(row.id);
        if (!seen.has(id)) {
          seen.add(id);
          results.push(this.mapBlacklistEntry(row));
        }
      }
    }
    return results;
  }

  async reviewBlacklistEntry(
    entryId: string,
    active: boolean,
    nextReviewAt: string,
    auditLog: AuditLogEntry
  ): Promise<BlacklistEntry> {
    return this.runTransaction(() => {
      const updated = this.db
        .prepare(
          'UPDATE blacklist_entries SET active = ?, next_review_at = ? WHERE id = ? RETURNING *'
        )
        .get(active ? 1 : 0, nextReviewAt, entryId) as Record<string, unknown> | undefined;
      if (!updated) throw new StoreNotFoundError('Blacklist entry not found.');
      this.insertAuditSync(auditLog);
      return this.mapBlacklistEntry(updated);
    });
  }

  async appendAuditLog(entry: AuditLogEntry): Promise<void> {
    this.insertAuditSync(entry);
  }

  async listAuditLogs(filter?: {
    companyId?: string;
    action?: string;
    limit?: number;
    offset?: number;
  }): Promise<AuditLogEntry[]> {
    const { limit, offset } = resolveListPagination(filter, 500);
    let rows: Record<string, unknown>[];
    if (filter?.companyId && filter?.action) {
      rows = this.db
        .prepare(
          'SELECT * FROM audit_logs WHERE company_id = ? AND action = ? ORDER BY created_at DESC LIMIT ? OFFSET ?'
        )
        .all(filter.companyId, filter.action, limit, offset) as Record<string, unknown>[];
    } else if (filter?.companyId) {
      rows = this.db
        .prepare(
          'SELECT * FROM audit_logs WHERE company_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?'
        )
        .all(filter.companyId, limit, offset) as Record<string, unknown>[];
    } else if (filter?.action) {
      rows = this.db
        .prepare(
          'SELECT * FROM audit_logs WHERE action = ? ORDER BY created_at DESC LIMIT ? OFFSET ?'
        )
        .all(filter.action, limit, offset) as Record<string, unknown>[];
    } else {
      rows = this.db
        .prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT ? OFFSET ?')
        .all(limit, offset) as Record<string, unknown>[];
    }

    return rows.map((r) => ({
      id: String(r.id),
      actorUid: String(r.actor_uid),
      actorEmail: String(r.actor_email),
      actorRole: r.actor_role as AuditLogEntry['actorRole'],
      action: String(r.action),
      targetType: r.target_type as AuditLogEntry['targetType'],
      targetId: String(r.target_id),
      companyId: r.company_id ? String(r.company_id) : undefined,
      metadata: r.metadata_json ? JSON.parse(String(r.metadata_json)) : undefined,
      createdAt: String(r.created_at),
    }));
  }
}
