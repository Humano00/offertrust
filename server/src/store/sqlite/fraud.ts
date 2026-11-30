import type {
  AuditLogEntry,
  BlacklistEntry,
  FraudIndicatorType,
  FraudReport,
  FraudReportStatus,
} from '../../../../shared/types.js';
import { StoreNotFoundError, resolveListPagination } from '../errors.js';
import type { ListPaginationOptions } from '../types.js';
import type { SqliteContext } from './schema.js';

function mapFraudReport(row: Record<string, unknown>): FraudReport {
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

function mapBlacklistEntry(row: Record<string, unknown>): BlacklistEntry {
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

export async function createFraudReport(
  ctx: SqliteContext,
  report: FraudReport,
  auditLog: AuditLogEntry
): Promise<FraudReport> {
  return ctx.runTransaction(() => {
    ctx.db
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
    ctx.insertAuditSync(auditLog);
    return report;
  });
}

export async function getFraudReportById(
  ctx: SqliteContext,
  reportId: string
): Promise<FraudReport | null> {
  const row = ctx.db.prepare('SELECT * FROM fraud_reports WHERE id = ?').get(reportId) as
    | Record<string, unknown>
    | undefined;
  return row ? mapFraudReport(row) : null;
}

export async function listFraudReports(
  ctx: SqliteContext,
  status?: FraudReportStatus,
  pagination?: ListPaginationOptions
): Promise<FraudReport[]> {
  const { limit, offset } = resolveListPagination(pagination);
  const rows = status
    ? (ctx.db
        .prepare('SELECT * FROM fraud_reports WHERE status = ? ORDER BY created_at DESC LIMIT ? OFFSET ?')
        .all(status, limit, offset) as Record<string, unknown>[])
    : (ctx.db
        .prepare('SELECT * FROM fraud_reports ORDER BY created_at DESC LIMIT ? OFFSET ?')
        .all(limit, offset) as Record<string, unknown>[]);
  return rows.map((r) => mapFraudReport(r));
}

export async function listFraudReportsByReporter(
  ctx: SqliteContext,
  reporterUid: string,
  pagination?: ListPaginationOptions
): Promise<FraudReport[]> {
  const { limit, offset } = resolveListPagination(pagination);
  const rows = ctx.db
    .prepare('SELECT * FROM fraud_reports WHERE reporter_uid = ? ORDER BY created_at DESC LIMIT ? OFFSET ?')
    .all(reporterUid, limit, offset) as Record<string, unknown>[];
  return rows.map((r) => mapFraudReport(r));
}

export async function listFraudReportsByCompany(
  ctx: SqliteContext,
  verifiedCompanyId: string,
  pagination?: ListPaginationOptions
): Promise<FraudReport[]> {
  const { limit, offset } = resolveListPagination(pagination);
  const rows = ctx.db
    .prepare(
      'SELECT * FROM fraud_reports WHERE verified_company_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?'
    )
    .all(verifiedCompanyId, limit, offset) as Record<string, unknown>[];
  return rows.map((r) => mapFraudReport(r));
}

export async function moderateFraudReport(
  ctx: SqliteContext,
  params: {
    reportId: string;
    status: 'APPROVED' | 'REJECTED';
    moderatorUid: string;
    reason: string;
    blacklistEntry?: BlacklistEntry;
    auditLog: AuditLogEntry;
  }
): Promise<FraudReport> {
  return ctx.runTransaction(() => {
    const now = new Date().toISOString();
    const updated = ctx.db
      .prepare(
        `UPDATE fraud_reports SET status = ?, moderator_uid = ?, moderation_reason = ?, moderated_at = ?, updated_at = ? WHERE id = ? RETURNING *`
      )
      .get(params.status, params.moderatorUid, params.reason, now, now, params.reportId) as
      | Record<string, unknown>
      | undefined;
    if (!updated) throw new StoreNotFoundError('Fraud report not found.');

    if (params.status === 'APPROVED' && params.blacklistEntry) {
      const b = params.blacklistEntry;
      ctx.db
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
      ctx.db
        .prepare('UPDATE blacklist_entries SET active = 0 WHERE source_report_id = ?')
        .run(params.reportId);
    }

    ctx.insertAuditSync(params.auditLog);
    return mapFraudReport(updated);
  });
}

export async function submitFraudAppeal(
  ctx: SqliteContext,
  reportId: string,
  appealNote: string,
  auditLog: AuditLogEntry
): Promise<FraudReport> {
  return ctx.runTransaction(() => {
    const now = new Date().toISOString();
    const updated = ctx.db
      .prepare(
        `UPDATE fraud_reports SET status = 'APPEALED', company_appeal_note = ?, appealed_at = ?, updated_at = ? WHERE id = ? RETURNING *`
      )
      .get(appealNote, now, now, reportId) as Record<string, unknown> | undefined;
    if (!updated) throw new StoreNotFoundError('Fraud report not found.');

    ctx.insertAuditSync(auditLog);
    return mapFraudReport(updated);
  });
}

export async function listActiveBlacklist(
  ctx: SqliteContext,
  type?: FraudIndicatorType,
  pagination?: ListPaginationOptions
): Promise<BlacklistEntry[]> {
  const { limit, offset } = resolveListPagination(pagination);
  const rows = type
    ? (ctx.db
        .prepare(
          'SELECT * FROM blacklist_entries WHERE active = 1 AND indicator_type = ? ORDER BY approved_at DESC LIMIT ? OFFSET ?'
        )
        .all(type, limit, offset) as Record<string, unknown>[])
    : (ctx.db
        .prepare(
          'SELECT * FROM blacklist_entries WHERE active = 1 ORDER BY approved_at DESC LIMIT ? OFFSET ?'
        )
        .all(limit, offset) as Record<string, unknown>[]);
  return rows.map((r) => mapBlacklistEntry(r));
}

export async function listAllBlacklistEntries(
  ctx: SqliteContext,
  pagination?: ListPaginationOptions
): Promise<BlacklistEntry[]> {
  const { limit, offset } = resolveListPagination(pagination);
  const rows = ctx.db
    .prepare('SELECT * FROM blacklist_entries ORDER BY approved_at DESC LIMIT ? OFFSET ?')
    .all(limit, offset) as Record<string, unknown>[];
  return rows.map((r) => mapBlacklistEntry(r));
}

export async function findBlacklistMatches(
  ctx: SqliteContext,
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
    const rows = ctx.db
      .prepare(
        `SELECT * FROM blacklist_entries WHERE active = 1 AND indicator_type = ? AND normalized_value IN (${placeholders})`
      )
      .all(indicatorType, ...values) as Record<string, unknown>[];
    for (const row of rows) {
      const id = String(row.id);
      if (!seen.has(id)) {
        seen.add(id);
        results.push(mapBlacklistEntry(row));
      }
    }
  }
  return results;
}

export async function reviewBlacklistEntry(
  ctx: SqliteContext,
  entryId: string,
  active: boolean,
  nextReviewAt: string,
  auditLog: AuditLogEntry
): Promise<BlacklistEntry> {
  return ctx.runTransaction(() => {
    const updated = ctx.db
      .prepare(
        'UPDATE blacklist_entries SET active = ?, next_review_at = ? WHERE id = ? RETURNING *'
      )
      .get(active ? 1 : 0, nextReviewAt, entryId) as Record<string, unknown> | undefined;
    if (!updated) throw new StoreNotFoundError('Blacklist entry not found.');
    ctx.insertAuditSync(auditLog);
    return mapBlacklistEntry(updated);
  });
}
