import type { AuditLogEntry } from '../../../../shared/types.js';
import { StoreConflictError, StoreNotFoundError, resolveListPagination } from '../errors.js';
import type { ListPaginationOptions, StoredSalaryShare } from '../types.js';
import type { SqliteContext } from './schema.js';

function mapShare(row: Record<string, unknown>): StoredSalaryShare {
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

export async function createSalaryShare(
  ctx: SqliteContext,
  share: StoredSalaryShare,
  auditLog: AuditLogEntry
): Promise<StoredSalaryShare> {
  return ctx.runTransaction(() => {
    ctx.db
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
    ctx.insertAuditSync(auditLog);
    return share;
  });
}

export async function getSalaryShareById(
  ctx: SqliteContext,
  shareId: string
): Promise<StoredSalaryShare | null> {
  const row = ctx.db.prepare('SELECT * FROM salary_shares WHERE id = ?').get(shareId) as
    | Record<string, unknown>
    | undefined;
  return row ? mapShare(row) : null;
}

export async function getSalaryShareByTokenHash(
  ctx: SqliteContext,
  tokenHash: string
): Promise<StoredSalaryShare | null> {
  const row = ctx.db.prepare('SELECT * FROM salary_shares WHERE token_hash = ?').get(tokenHash) as
    | Record<string, unknown>
    | undefined;
  return row ? mapShare(row) : null;
}

export async function listSharesForOffer(
  ctx: SqliteContext,
  offerId: string,
  pagination?: ListPaginationOptions
): Promise<StoredSalaryShare[]> {
  const { limit, offset } = resolveListPagination(pagination);
  const rows = ctx.db
    .prepare('SELECT * FROM salary_shares WHERE offer_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?')
    .all(offerId, limit, offset) as Record<string, unknown>[];
  return rows.map((r) => mapShare(r));
}

export async function listSharesByOwner(
  ctx: SqliteContext,
  ownerUid: string,
  pagination?: ListPaginationOptions
): Promise<StoredSalaryShare[]> {
  const { limit, offset } = resolveListPagination(pagination);
  const rows = ctx.db
    .prepare('SELECT * FROM salary_shares WHERE owner_uid = ? ORDER BY created_at DESC LIMIT ? OFFSET ?')
    .all(ownerUid, limit, offset) as Record<string, unknown>[];
  return rows.map((r) => mapShare(r));
}

export async function purgeExpiredShares(
  ctx: SqliteContext,
  cutoffIso: string,
  auditLog: AuditLogEntry
): Promise<number> {
  return ctx.runTransaction(() => {
    const info = ctx.db.prepare('DELETE FROM salary_shares WHERE expires_at < ?').run(cutoffIso);
    ctx.insertAuditSync(auditLog);
    return Number(info.changes || 0);
  });
}

export async function deleteOrAnonymizeUserAccount(
  ctx: SqliteContext,
  uid: string,
  auditLog: AuditLogEntry
): Promise<{ revokedShares: number }> {
  return ctx.runTransaction(() => {
    const now = new Date().toISOString();
    const shareRes = ctx.db
      .prepare('UPDATE salary_shares SET revoked = 1, revoked_at = ? WHERE owner_uid = ? AND revoked = 0')
      .run(now, uid);
    ctx.db
      .prepare(`UPDATE fraud_reports SET reporter_email = '[DELETED_USER]' WHERE reporter_uid = ?`)
      .run(uid);
    ctx.db.prepare('DELETE FROM hr_members WHERE uid = ?').run(uid);
    ctx.db.prepare('DELETE FROM users WHERE uid = ?').run(uid);
    ctx.insertAuditSync(auditLog);
    return { revokedShares: Number(shareRes.changes || 0) };
  });
}

export async function revokeShare(
  ctx: SqliteContext,
  shareId: string,
  ownerUid: string,
  auditLog: AuditLogEntry
): Promise<StoredSalaryShare> {
  return ctx.runTransaction(() => {
    const existing = ctx.db.prepare('SELECT * FROM salary_shares WHERE id = ?').get(shareId) as
      | Record<string, unknown>
      | undefined;
    if (!existing) throw new StoreNotFoundError('Salary share not found.');
    if (String(existing.owner_uid) !== ownerUid) {
      throw new StoreConflictError('Not authorized to revoke this share.', 'FORBIDDEN');
    }
    const now = new Date().toISOString();
    const updated = ctx.db
      .prepare('UPDATE salary_shares SET revoked = 1, revoked_at = ? WHERE id = ? RETURNING *')
      .get(now, shareId) as Record<string, unknown>;
    ctx.insertAuditSync(auditLog);
    return mapShare(updated);
  });
}

export async function recordShareAccess(
  ctx: SqliteContext,
  shareId: string,
  accessedAt: string
): Promise<void> {
  ctx.db
    .prepare(
      'UPDATE salary_shares SET access_count = access_count + 1, last_accessed_at = ? WHERE id = ?'
    )
    .run(accessedAt, shareId);
}
