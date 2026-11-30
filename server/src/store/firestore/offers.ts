import type { OfferRecord, OfferVersion } from '../../../../shared/types.js';
import { config } from '../../config.js';
import { computeOfferHmac } from '../../security/crypto.js';
import { StoreConflictError, StoreNotFoundError, resolveListPagination } from '../errors.js';
import type {
  CreateOfferInput,
  ListPaginationOptions,
  ReviseOfferInput,
  RevokeOfferInput,
} from '../types.js';
import { cleanDoc, type FirestoreContext } from './helpers.js';

export async function createOfferAtomic(
  ctx: FirestoreContext,
  input: CreateOfferInput
): Promise<OfferRecord> {
  const { offer, auditLog } = input;
  const refKey = `${offer.companyId}__${offer.offerReference.toUpperCase()}`;
  const hashKey = offer.currentPdfSha256;

  await ctx.db.runTransaction(async (tx) => {
    const refLock = ctx.db.collection('offerRefKeys').doc(refKey);
    const hashLock = ctx.db.collection('offerHashKeys').doc(hashKey);
    const [refSnap, hashSnap] = await Promise.all([tx.get(refLock), tx.get(hashLock)]);

    if (refSnap.exists) {
      throw new StoreConflictError(
        `Offer reference "${offer.offerReference}" already exists for this company.`,
        'DUPLICATE_OFFER_REFERENCE'
      );
    }
    if (hashSnap.exists) {
      throw new StoreConflictError(
        'An offer with this exact PDF SHA-256 hash has already been registered.',
        'DUPLICATE_PDF_HASH'
      );
    }

    tx.set(refLock, { offerId: offer.id, createdAt: offer.createdAt });
    tx.set(hashLock, { offerId: offer.id, version: 1, createdAt: offer.createdAt });
    tx.set(
      ctx.db.collection('offers').doc(offer.id),
      cleanDoc({ ...offer, offerReferenceUpper: offer.offerReference.toUpperCase() })
    );
    tx.set(ctx.db.collection('auditLogs').doc(auditLog.id), cleanDoc(auditLog));
  });
  return offer;
}

export async function reviseOfferAtomic(
  ctx: FirestoreContext,
  input: ReviseOfferInput
): Promise<OfferRecord> {
  return ctx.db.runTransaction(async (tx) => {
    const offerRef = ctx.db.collection('offers').doc(input.offerId);
    const offerSnap = await tx.get(offerRef);
    if (!offerSnap.exists) throw new StoreNotFoundError('Offer not found for this company.');
    const existing = offerSnap.data() as OfferRecord;
    if (existing.companyId !== input.companyId) {
      throw new StoreNotFoundError('Offer not found for this company.');
    }
    if (existing.status === 'REVOKED') {
      throw new StoreConflictError('Cannot revise a revoked offer.', 'OFFER_REVOKED');
    }

    const hashLock = ctx.db.collection('offerHashKeys').doc(input.newVersion.pdfSha256);
    const hashSnap = await tx.get(hashLock);
    if (hashSnap.exists) {
      throw new StoreConflictError(
        'This exact PDF SHA-256 hash is already registered to an offer version.',
        'DUPLICATE_PDF_HASH'
      );
    }

    const now = new Date().toISOString();
    const v = input.newVersion;
    const updated: OfferRecord = {
      ...existing,
      roleTitle: v.roleTitle,
      baseSalary: v.baseSalary,
      bonus: v.bonus,
      ctc: v.ctc,
      currency: v.currency,
      joiningDate: v.joiningDate,
      issuanceDate: v.issuanceDate,
      expiryDate: v.expiryDate,
      status: 'ACTIVE',
      currentVersion: v.version,
      currentPdfSha256: v.pdfSha256,
      issuedByUid: v.issuedByUid,
      issuedByEmail: v.issuedByEmail,
      integrityHmac:
        input.updatedOfferFields.integrityHmac ||
        computeOfferHmac(config.hmacSecret, {
          id: existing.id,
          companyId: existing.companyId,
          offerReference: existing.offerReference,
          candidateEmailNormalized: existing.candidateEmailNormalized,
          currentVersion: v.version,
          currentPdfSha256: v.pdfSha256,
          status: 'ACTIVE',
          issuanceDate: v.issuanceDate,
          expiryDate: v.expiryDate,
        }),
      versions: [...existing.versions, v],
      updatedAt: now,
    };

    tx.set(hashLock, { offerId: input.offerId, version: v.version, createdAt: v.createdAt });
    tx.set(
      offerRef,
      cleanDoc({ ...updated, offerReferenceUpper: existing.offerReference.toUpperCase() })
    );
    tx.set(ctx.db.collection('auditLogs').doc(input.auditLog.id), cleanDoc(input.auditLog));
    return updated;
  });
}

export async function revokeOfferAtomic(
  ctx: FirestoreContext,
  input: RevokeOfferInput
): Promise<OfferRecord> {
  return ctx.db.runTransaction(async (tx) => {
    const offerRef = ctx.db.collection('offers').doc(input.offerId);
    const offerSnap = await tx.get(offerRef);
    if (!offerSnap.exists) throw new StoreNotFoundError('Offer not found for this company.');
    const existing = offerSnap.data() as OfferRecord;
    if (existing.companyId !== input.companyId) {
      throw new StoreNotFoundError('Offer not found for this company.');
    }
    if (existing.status === 'REVOKED') {
      throw new StoreConflictError('Offer is already revoked.', 'ALREADY_REVOKED');
    }

    const sharesSnap = await tx.get(
      ctx.db
        .collection('salaryShares')
        .where('offerId', '==', input.offerId)
        .where('revoked', '==', false)
    );

    const updated: OfferRecord = {
      ...existing,
      status: 'REVOKED',
      revocationReason: input.reason,
      revokedAt: input.revokedAt,
      integrityHmac: computeOfferHmac(config.hmacSecret, {
        id: existing.id,
        companyId: existing.companyId,
        offerReference: existing.offerReference,
        candidateEmailNormalized: existing.candidateEmailNormalized,
        currentVersion: existing.currentVersion,
        currentPdfSha256: existing.currentPdfSha256,
        status: 'REVOKED',
        issuanceDate: existing.issuanceDate,
        expiryDate: existing.expiryDate,
      }),
      updatedAt: input.revokedAt,
    };
    tx.set(
      offerRef,
      cleanDoc({ ...updated, offerReferenceUpper: existing.offerReference.toUpperCase() })
    );
    for (const sDoc of sharesSnap.docs) {
      tx.update(sDoc.ref, { revoked: true, revokedAt: input.revokedAt });
    }
    tx.set(ctx.db.collection('auditLogs').doc(input.auditLog.id), cleanDoc(input.auditLog));
    return updated;
  });
}

export async function getOfferById(
  ctx: FirestoreContext,
  offerId: string
): Promise<OfferRecord | null> {
  const snap = await ctx.db.collection('offers').doc(offerId).get();
  return snap.exists ? (snap.data() as OfferRecord) : null;
}

export async function findOfferVersionBySha256(
  ctx: FirestoreContext,
  sha256: string
): Promise<{ offer: OfferRecord; version: OfferVersion } | null> {
  const lockSnap = await ctx.db.collection('offerHashKeys').doc(sha256).get();
  if (!lockSnap.exists) return null;
  const { offerId, version: verNum } = lockSnap.data() as { offerId: string; version: number };
  const offer = await getOfferById(ctx, offerId);
  if (!offer) return null;
  const version = offer.versions.find((v) => v.version === verNum);
  return version ? { offer, version } : null;
}

export async function getOfferByReference(
  ctx: FirestoreContext,
  offerReference: string,
  companyDomain?: string
): Promise<OfferRecord | null> {
  const trimmed = offerReference.trim();
  const upper = trimmed.toUpperCase();
  let q = ctx.db.collection('offers').where('offerReferenceUpper', '==', upper);
  if (companyDomain) {
    q = q.where('companyDomain', '==', companyDomain.trim().toLowerCase());
  }
  let snap = await q.limit(1).get();
  if (snap.empty) {
    let fallback = ctx.db.collection('offers').where('offerReference', '==', trimmed);
    if (companyDomain) {
      fallback = fallback.where('companyDomain', '==', companyDomain.trim().toLowerCase());
    }
    snap = await fallback.limit(1).get();
  }
  return snap.empty ? null : (snap.docs[0].data() as OfferRecord);
}

export async function listOffersByCompany(
  ctx: FirestoreContext,
  companyId: string,
  pagination?: ListPaginationOptions
): Promise<OfferRecord[]> {
  const { limit, offset } = resolveListPagination(pagination);
  const snap = await ctx.db
    .collection('offers')
    .where('companyId', '==', companyId)
    .orderBy('createdAt', 'desc')
    .offset(offset)
    .limit(limit)
    .get();
  return snap.docs.map((d) => d.data() as OfferRecord);
}

export async function listOffersByCandidateEmail(
  ctx: FirestoreContext,
  emailNormalized: string,
  pagination?: ListPaginationOptions
): Promise<OfferRecord[]> {
  const { limit, offset } = resolveListPagination(pagination);
  const snap = await ctx.db
    .collection('offers')
    .where('candidateEmailNormalized', '==', emailNormalized.toLowerCase())
    .orderBy('createdAt', 'desc')
    .offset(offset)
    .limit(limit)
    .get();
  return snap.docs.map((d) => d.data() as OfferRecord);
}

export async function markOfferExpiredIfNeeded(
  ctx: FirestoreContext,
  offerId: string,
  knownOffer?: OfferRecord
): Promise<OfferRecord | null> {
  const offer = knownOffer ?? (await getOfferById(ctx, offerId));
  if (!offer) return null;
  const today = new Date().toISOString().slice(0, 10);
  if (offer.status === 'ACTIVE' && offer.expiryDate < today) {
    const updatedAt = new Date().toISOString();
    const integrityHmac = computeOfferHmac(config.hmacSecret, {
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
    await ctx.db
      .collection('offers')
      .doc(offerId)
      .update({ status: 'EXPIRED', integrityHmac, updatedAt });
    return { ...offer, status: 'EXPIRED', integrityHmac, updatedAt };
  }
  return offer;
}
