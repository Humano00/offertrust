import type { AuditLogEntry } from '../../../../shared/types.js';
import { resolveListPagination } from '../errors.js';
import type { SqliteContext } from './schema.js';

export async function appendAuditLog(ctx: SqliteContext, entry: AuditLogEntry): Promise<void> {
  ctx.insertAuditSync(entry);
}

export async function listAuditLogs(
  ctx: SqliteContext,
  filter?: {
    companyId?: string;
    action?: string;
    limit?: number;
    offset?: number;
  }
): Promise<AuditLogEntry[]> {
  const { limit, offset } = resolveListPagination(filter, 500);
  let rows: Record<string, unknown>[];
  if (filter?.companyId && filter?.action) {
    rows = ctx.db
      .prepare(
        'SELECT * FROM audit_logs WHERE company_id = ? AND action = ? ORDER BY created_at DESC LIMIT ? OFFSET ?'
      )
      .all(filter.companyId, filter.action, limit, offset) as Record<string, unknown>[];
  } else if (filter?.companyId) {
    rows = ctx.db
      .prepare(
        'SELECT * FROM audit_logs WHERE company_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?'
      )
      .all(filter.companyId, limit, offset) as Record<string, unknown>[];
  } else if (filter?.action) {
    rows = ctx.db
      .prepare('SELECT * FROM audit_logs WHERE action = ? ORDER BY created_at DESC LIMIT ? OFFSET ?')
      .all(filter.action, limit, offset) as Record<string, unknown>[];
  } else {
    rows = ctx.db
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
