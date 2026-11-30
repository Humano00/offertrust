import type {
  AuditLogEntry,
  BlacklistEntry,
  FraudIndicatorType,
  FraudReport,
  FraudReportStatus,
} from '../../../../shared/types.js';
import { StoreNotFoundError, resolveListPagination } from '../errors.js';
import type { ListPaginationOptions } from '../types.js';
import { cleanDoc, type FirestoreContext } from './helpers.js';

export async function createFraudReport(
  ctx: FirestoreContext,
  report: FraudReport,
  auditLog: AuditLogEntry
): Promise<FraudReport> {
  await ctx.db.runTransaction(async (tx) => {
    tx.set(ctx.db.collection('fraudReports').doc(report.id), cleanDoc(report));
    tx.set(ctx.db.collection('auditLogs').doc(auditLog.id), cleanDoc(auditLog));
  });
  return report;
}

export async function getFraudReportById(
  ctx: FirestoreContext,
  reportId: string
): Promise<FraudReport | null> {
  const snap = await ctx.db.collection('fraudReports').doc(reportId).get();
  return snap.exists ? (snap.data() as FraudReport) : null;
}

export async function listFraudReports(
  ctx: FirestoreContext,
  status?: FraudReportStatus,
  pagination?: ListPaginationOptions
): Promise<FraudReport[]> {
  const { limit, offset } = resolveListPagination(pagination);
  const base = status
    ? ctx.db.collection('fraudReports').where('status', '==', status)
    : ctx.db.collection('fraudReports');
  const snap = await base.orderBy('createdAt', 'desc').offset(offset).limit(limit).get();
  return snap.docs.map((d) => d.data() as FraudReport);
}

export async function listFraudReportsByReporter(
  ctx: FirestoreContext,
  reporterUid: string,
  pagination?: ListPaginationOptions
): Promise<FraudReport[]> {
  const { limit, offset } = resolveListPagination(pagination);
  const snap = await ctx.db
    .collection('fraudReports')
    .where('reporterUid', '==', reporterUid)
    .orderBy('createdAt', 'desc')
    .offset(offset)
    .limit(limit)
    .get();
  return snap.docs.map((d) => d.data() as FraudReport);
}

export async function listFraudReportsByCompany(
  ctx: FirestoreContext,
  verifiedCompanyId: string,
  pagination?: ListPaginationOptions
): Promise<FraudReport[]> {
  const { limit, offset } = resolveListPagination(pagination);
  const snap = await ctx.db
    .collection('fraudReports')
    .where('verifiedCompanyId', '==', verifiedCompanyId)
    .orderBy('createdAt', 'desc')
    .offset(offset)
    .limit(limit)
    .get();
  return snap.docs.map((d) => d.data() as FraudReport);
}

export async function moderateFraudReport(
  ctx: FirestoreContext,
  params: {
    reportId: string;
    status: 'APPROVED' | 'REJECTED';
    moderatorUid: string;
    reason: string;
    blacklistEntry?: BlacklistEntry;
    auditLog: AuditLogEntry;
  }
): Promise<FraudReport> {
  return ctx.db.runTransaction(async (tx) => {
    const ref = ctx.db.collection('fraudReports').doc(params.reportId);
    const snap = await tx.get(ref);
    if (!snap.exists) throw new StoreNotFoundError('Fraud report not found.');

    const linkedBlacklistSnap =
      params.status === 'REJECTED'
        ? await tx.get(
            ctx.db.collection('blacklistEntries').where('sourceReportId', '==', params.reportId)
          )
        : null;

    const now = new Date().toISOString();
    const updated: FraudReport = {
      ...(snap.data() as FraudReport),
      status: params.status,
      moderatorUid: params.moderatorUid,
      moderationReason: params.reason,
      moderatedAt: now,
      updatedAt: now,
    };
    tx.set(ref, cleanDoc(updated));
    if (params.status === 'APPROVED' && params.blacklistEntry) {
      const b = params.blacklistEntry;
      const bKey = `${b.indicatorType}__${b.normalizedValue}`;
      tx.set(ctx.db.collection('blacklistEntries').doc(bKey), cleanDoc(b));
    } else if (params.status === 'REJECTED' && linkedBlacklistSnap) {
      for (const doc of linkedBlacklistSnap.docs) {
        tx.update(doc.ref, { active: false });
      }
    }
    tx.set(ctx.db.collection('auditLogs').doc(params.auditLog.id), cleanDoc(params.auditLog));
    return updated;
  });
}

export async function submitFraudAppeal(
  ctx: FirestoreContext,
  reportId: string,
  appealNote: string,
  auditLog: AuditLogEntry
): Promise<FraudReport> {
  return ctx.db.runTransaction(async (tx) => {
    const ref = ctx.db.collection('fraudReports').doc(reportId);
    const snap = await tx.get(ref);
    if (!snap.exists) throw new StoreNotFoundError('Fraud report not found.');
    const now = new Date().toISOString();
    const updated: FraudReport = {
      ...(snap.data() as FraudReport),
      status: 'APPEALED',
      companyAppealNote: appealNote,
      appealedAt: now,
      updatedAt: now,
    };
    tx.set(ref, cleanDoc(updated));
    tx.set(ctx.db.collection('auditLogs').doc(auditLog.id), cleanDoc(auditLog));
    return updated;
  });
}

export async function listActiveBlacklist(
  ctx: FirestoreContext,
  type?: FraudIndicatorType,
  pagination?: ListPaginationOptions
): Promise<BlacklistEntry[]> {
  const { limit, offset } = resolveListPagination(pagination);
  let q = ctx.db.collection('blacklistEntries').where('active', '==', true);
  if (type) q = q.where('indicatorType', '==', type);
  const snap = await q.orderBy('approvedAt', 'desc').offset(offset).limit(limit).get();
  return snap.docs.map((d) => d.data() as BlacklistEntry);
}

export async function listAllBlacklistEntries(
  ctx: FirestoreContext,
  pagination?: ListPaginationOptions
): Promise<BlacklistEntry[]> {
  const { limit, offset } = resolveListPagination(pagination);
  const snap = await ctx.db
    .collection('blacklistEntries')
    .orderBy('approvedAt', 'desc')
    .offset(offset)
    .limit(limit)
    .get();
  return snap.docs.map((d) => d.data() as BlacklistEntry);
}

export async function findBlacklistMatches(
  ctx: FirestoreContext,
  indicators: { type: FraudIndicatorType; normalizedValue: string }[]
): Promise<BlacklistEntry[]> {
  if (indicators.length === 0) return [];
  const docIds = Array.from(
    new Set(indicators.map((ind) => `${ind.type}__${ind.normalizedValue}`))
  );
  const refs = docIds.map((docId) => ctx.db.collection('blacklistEntries').doc(docId));
  const snaps = await ctx.db.getAll(...refs);
  const out: BlacklistEntry[] = [];
  for (const snap of snaps) {
    if (snap.exists) {
      const entry = snap.data() as BlacklistEntry;
      if (entry.active) out.push(entry);
    }
  }
  return out;
}

export async function reviewBlacklistEntry(
  ctx: FirestoreContext,
  entryId: string,
  active: boolean,
  nextReviewAt: string,
  auditLog: AuditLogEntry
): Promise<BlacklistEntry> {
  return ctx.db.runTransaction(async (tx) => {
    const snap = await tx.get(
      ctx.db.collection('blacklistEntries').where('id', '==', entryId).limit(1)
    );
    if (snap.empty) throw new StoreNotFoundError('Blacklist entry not found.');
    const docRef = snap.docs[0].ref;
    const updated = { ...(snap.docs[0].data() as BlacklistEntry), active, nextReviewAt };
    tx.set(docRef, cleanDoc(updated));
    tx.set(ctx.db.collection('auditLogs').doc(auditLog.id), cleanDoc(auditLog));
    return updated;
  });
}
