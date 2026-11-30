import type { DatabaseSync } from 'node:sqlite';
import type { AuditLogEntry } from '../../../../shared/types.js';

export interface SqliteContext {
  db: DatabaseSync;
  runTransaction: <T>(fn: () => T) => T;
  insertAuditSync: (entry: AuditLogEntry) => void;
}

export function createSqliteContext(db: DatabaseSync): SqliteContext {
  const runTransaction = <T>(fn: () => T): T => {
    db.exec('BEGIN IMMEDIATE;');
    try {
      const result = fn();
      db.exec('COMMIT;');
      return result;
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  };

  const insertAuditSync = (entry: AuditLogEntry): void => {
    db.prepare(
      `INSERT INTO audit_logs (id, actor_uid, actor_email, actor_role, action, target_type, target_id, company_id, metadata_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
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
  };

  return { db, runTransaction, insertAuditSync };
}

export function initSqliteSchema(ctx: SqliteContext): void {
  const { db, runTransaction } = ctx;
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA journal_mode = WAL;');

  db.exec(`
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

  const companiesSchema = db
    .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'companies'`)
    .get() as { sql?: string } | undefined;
  if (companiesSchema?.sql && /domain\s+TEXT\s+NOT\s+NULL\s+UNIQUE/i.test(companiesSchema.sql)) {
    runTransaction(() => {
      db.exec(`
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

  db.exec(`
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
