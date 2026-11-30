import type { WriteBatch } from 'firebase-admin/firestore';
import type { AuditLogEntry, UserProfile } from '../../../../shared/types.js';
import { StoreConflictError, StoreNotFoundError, resolveListPagination } from '../errors.js';
import type { ListPaginationOptions, StoredSalaryShare } from '../types.js';
import { cleanDoc, type FirestoreContext } from './helpers.js';

export async function createSalaryShare(
  ctx: FirestoreContext,
  share: StoredSalaryShare,
  auditLog: AuditLogEntry
): Promise<StoredSalaryShare> {
  await ctx.db.runTransaction(async (tx) => {
    tx.set(ctx.db.collection('salaryShares').doc(share.id), cleanDoc(share));
    tx.set(ctx.db.collection('auditLogs').doc(auditLog.id), cleanDoc(auditLog));
  });
  return share;
}

export async function getSalaryShareById(
  ctx: FirestoreContext,
  shareId: string
): Promise<StoredSalaryShare | null> {
  const snap = await ctx.db.collection('salaryShares').doc(shareId).get();
  return snap.exists ? (snap.data() as StoredSalaryShare) : null;
}

export async function getSalaryShareByTokenHash(
  ctx: FirestoreContext,
  tokenHash: string
): Promise<StoredSalaryShare | null> {
  const snap = await ctx.db
    .collection('salaryShares')
    .where('tokenHash', '==', tokenHash)
    .limit(1)
    .get();
  return snap.empty ? null : (snap.docs[0].data() as StoredSalaryShare);
}

export async function listSharesForOffer(
  ctx: FirestoreContext,
  offerId: string,
  pagination?: ListPaginationOptions
): Promise<StoredSalaryShare[]> {
  const { limit, offset } = resolveListPagination(pagination);
  const snap = await ctx.db
    .collection('salaryShares')
    .where('offerId', '==', offerId)
    .orderBy('createdAt', 'desc')
    .offset(offset)
    .limit(limit)
    .get();
  return snap.docs.map((d) => d.data() as StoredSalaryShare);
}

export async function listSharesByOwner(
  ctx: FirestoreContext,
  ownerUid: string,
  pagination?: ListPaginationOptions
): Promise<StoredSalaryShare[]> {
  const { limit, offset } = resolveListPagination(pagination);
  const snap = await ctx.db
    .collection('salaryShares')
    .where('ownerUid', '==', ownerUid)
    .orderBy('createdAt', 'desc')
    .offset(offset)
    .limit(limit)
    .get();
  return snap.docs.map((d) => d.data() as StoredSalaryShare);
}

export async function purgeExpiredShares(
  ctx: FirestoreContext,
  cutoffIso: string,
  auditLog: AuditLogEntry
): Promise<number> {
  const snap = await ctx.db
    .collection('salaryShares')
    .where('expiresAt', '<', cutoffIso)
    .limit(200)
    .get();
  const batch = ctx.db.batch();
  for (const d of snap.docs) {
    batch.delete(d.ref);
  }
  batch.set(ctx.db.collection('auditLogs').doc(auditLog.id), cleanDoc(auditLog));
  await batch.commit();
  return snap.size;
}

export async function deleteOrAnonymizeUserAccount(
  ctx: FirestoreContext,
  uid: string,
  auditLog: AuditLogEntry
): Promise<{ revokedShares: number }> {
  const now = new Date().toISOString();
  const [userSnap, sharesSnap, reportsSnap] = await Promise.all([
    ctx.db.collection('users').doc(uid).get(),
    ctx.db
      .collection('salaryShares')
      .where('ownerUid', '==', uid)
      .where('revoked', '==', false)
      .get(),
    ctx.db.collection('fraudReports').where('reporterUid', '==', uid).get(),
  ]);

  const ops: ((batch: WriteBatch) => void)[] = [];
  for (const d of sharesSnap.docs) {
    ops.push((b) => b.update(d.ref, { revoked: true, revokedAt: now }));
  }
  for (const d of reportsSnap.docs) {
    ops.push((b) => b.update(d.ref, { reporterEmail: '[DELETED_USER]' }));
  }
  if (userSnap.exists) {
    const userData = userSnap.data() as UserProfile;
    if (userData.companyId) {
      const hrRef = ctx.db
        .collection('companies')
        .doc(userData.companyId)
        .collection('hrMembers')
        .doc(uid);
      ops.push((b) => b.delete(hrRef));
    }
  }
  ops.push((b) => b.delete(ctx.db.collection('users').doc(uid)));
  ops.push((b) => b.set(ctx.db.collection('auditLogs').doc(auditLog.id), cleanDoc(auditLog)));

  const CHUNK_SIZE = 400;
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const batch = ctx.db.batch();
    for (const apply of ops.slice(i, i + CHUNK_SIZE)) {
      apply(batch);
    }
    await batch.commit();
  }
  return { revokedShares: sharesSnap.size };
}

export async function revokeShare(
  ctx: FirestoreContext,
  shareId: string,
  ownerUid: string,
  auditLog: AuditLogEntry
): Promise<StoredSalaryShare> {
  return ctx.db.runTransaction(async (tx) => {
    const ref = ctx.db.collection('salaryShares').doc(shareId);
    const snap = await tx.get(ref);
    if (!snap.exists) throw new StoreNotFoundError('Salary share not found.');
    const existing = snap.data() as StoredSalaryShare;
    if (existing.ownerUid !== ownerUid) {
      throw new StoreConflictError('Not authorized to revoke this share.', 'FORBIDDEN');
    }
    const revokedAt = new Date().toISOString();
    const updated = { ...existing, revoked: true, revokedAt };
    tx.set(ref, cleanDoc(updated));
    tx.set(ctx.db.collection('auditLogs').doc(auditLog.id), cleanDoc(auditLog));
    return updated;
  });
}

export async function recordShareAccess(
  ctx: FirestoreContext,
  shareId: string,
  accessedAt: string
): Promise<void> {
  await ctx.db.runTransaction(async (tx) => {
    const ref = ctx.db.collection('salaryShares').doc(shareId);
    const snap = await tx.get(ref);
    if (!snap.exists) return;
    const cur = snap.data() as StoredSalaryShare;
    tx.update(ref, { accessCount: (cur.accessCount || 0) + 1, lastAccessedAt: accessedAt });
  });
}
