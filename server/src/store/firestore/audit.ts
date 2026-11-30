import type { AuditLogEntry } from '../../../../shared/types.js';
import { resolveListPagination } from '../errors.js';
import { cleanDoc, type FirestoreContext } from './helpers.js';

export async function appendAuditLog(ctx: FirestoreContext, entry: AuditLogEntry): Promise<void> {
  await ctx.db.collection('auditLogs').doc(entry.id).set(cleanDoc(entry));
}

export async function listAuditLogs(
  ctx: FirestoreContext,
  filter?: {
    companyId?: string;
    action?: string;
    limit?: number;
    offset?: number;
  }
): Promise<AuditLogEntry[]> {
  const { limit, offset } = resolveListPagination(filter, 500);
  let q = ctx.db.collection('auditLogs').orderBy('createdAt', 'desc').offset(offset).limit(limit);
  if (filter?.companyId) {
    q = ctx.db
      .collection('auditLogs')
      .where('companyId', '==', filter.companyId)
      .orderBy('createdAt', 'desc')
      .offset(offset)
      .limit(limit);
  } else if (filter?.action) {
    q = ctx.db
      .collection('auditLogs')
      .where('action', '==', filter.action)
      .orderBy('createdAt', 'desc')
      .offset(offset)
      .limit(limit);
  }
  const snap = await q.get();
  let entries = snap.docs.map((d) => d.data() as AuditLogEntry);
  if (filter?.companyId && filter?.action) {
    entries = entries.filter((e) => e.action === filter.action);
  }
  return entries;
}
