import { getFirestore, type Firestore, type WriteBatch } from 'firebase-admin/firestore';
import { config } from '../config.js';
import { computeCompanyHmac, computeOfferHmac } from '../security/crypto.js';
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
import type {
  CreateOfferInput,
  DataStore,
  ListPaginationOptions,
  ReviseOfferInput,
  RevokeOfferInput,
  StoredSalaryShare,
} from './types.js';
import { StoreConflictError, StoreNotFoundError, resolveListPagination } from './sqliteStore.js';

/**
 * Cloud Firestore implementation using Firebase Admin SDK only.
 * Enforces uniqueness via atomic transactions and lock-index documents
 * (offerRefKeys, offerHashKeys, companyDomainKeys, shareTokenKeys).
 */
export class FirestoreDataStore implements DataStore {
  private db!: Firestore;

  async init(): Promise<void> {
    this.db = getFirestore();
  }

  private clean<T extends object>(obj: T): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (v !== undefined) out[k] = v;
    }
    return out;
  }

  async getUserByUid(uid: string): Promise<UserProfile | null> {
    const snap = await this.db.collection('users').doc(uid).get();
    return snap.exists ? (snap.data() as UserProfile) : null;
  }

  async getUserByEmail(email: string): Promise<UserProfile | null> {
    const snap = await this.db
      .collection('users')
      .where('email', '==', email.trim().toLowerCase())
      .limit(1)
      .get();
    return snap.empty ? null : (snap.docs[0].data() as UserProfile);
  }

  async upsertUser(user: UserProfile): Promise<UserProfile> {
    const normalized = { ...user, email: user.email.toLowerCase() };
    await this.db.collection('users').doc(user.uid).set(this.clean(normalized), { merge: true });
    return normalized;
  }

  async migrateUserUid(oldUid: string, newUid: string): Promise<UserProfile> {
    if (oldUid === newUid) {
      const existing = await this.getUserByUid(oldUid);
      if (!existing) throw new StoreNotFoundError('User not found.');
      return existing;
    }

    return this.db.runTransaction(async (tx) => {
      const newUserRef = this.db.collection('users').doc(newUid);
      const newUserSnap = await tx.get(newUserRef);
      if (newUserSnap.exists) {
        return newUserSnap.data() as UserProfile;
      }

      const oldUserRef = this.db.collection('users').doc(oldUid);
      const oldUserSnap = await tx.get(oldUserRef);
      if (!oldUserSnap.exists) {
        throw new StoreNotFoundError('Pre-invited user not found.');
      }

      const oldUser = oldUserSnap.data() as UserProfile;
      const migrated: UserProfile = { ...oldUser, uid: newUid };

      const oldHrRef = oldUser.companyId
        ? this.db.collection('companies').doc(oldUser.companyId).collection('hrMembers').doc(oldUid)
        : null;
      const [oldHrSnap, sharesSnap, reportsSnap, offersSnap] = await Promise.all([
        oldHrRef ? tx.get(oldHrRef) : Promise.resolve(null),
        tx.get(this.db.collection('salaryShares').where('ownerUid', '==', oldUid)),
        tx.get(this.db.collection('fraudReports').where('reporterUid', '==', oldUid)),
        tx.get(this.db.collection('offers').where('issuedByUid', '==', oldUid)),
      ]);

      tx.set(newUserRef, this.clean(migrated));
      tx.delete(oldUserRef);

      if (oldHrRef && oldHrSnap && oldHrSnap.exists && oldUser.companyId) {
        const newHrRef = this.db
          .collection('companies')
          .doc(oldUser.companyId)
          .collection('hrMembers')
          .doc(newUid);
        tx.set(newHrRef, this.clean({ ...(oldHrSnap.data() as HrMember), uid: newUid }));
        tx.delete(oldHrRef);
      }

      for (const sDoc of sharesSnap.docs) {
        tx.update(sDoc.ref, { ownerUid: newUid });
      }
      for (const rDoc of reportsSnap.docs) {
        tx.update(rDoc.ref, { reporterUid: newUid });
      }
      for (const oDoc of offersSnap.docs) {
        const offer = oDoc.data() as OfferRecord;
        tx.update(oDoc.ref, {
          issuedByUid: newUid,
          versions: offer.versions.map((v) =>
            v.issuedByUid === oldUid ? { ...v, issuedByUid: newUid } : v
          ),
        });
      }

      return migrated;
    });
  }

  async updateUserRoleAndCompany(
    uid: string,
    role: UserRole,
    companyId: string | null,
    hrStatus: HrStatus | null
  ): Promise<void> {
    await this.db.collection('users').doc(uid).update({ role, companyId, hrStatus });
  }

  async createCompanyRegistration(
    company: Company,
    adminUser: UserProfile,
    auditLog: AuditLogEntry
  ): Promise<Company> {
    const domainKey = company.domain.toLowerCase();
    await this.db.runTransaction(async (tx) => {
      const keyRef = this.db.collection('companyDomainKeys').doc(domainKey);
      const keySnap = await tx.get(keyRef);
      if (keySnap.exists) {
        throw new StoreConflictError(
          `A registration already exists for domain ${company.domain}.`,
          'DOMAIN_EXISTS'
        );
      }
      tx.set(keyRef, { companyId: company.id, createdAt: company.createdAt });
      tx.set(this.db.collection('companies').doc(company.id), this.clean(company));
      tx.set(
        this.db.collection('users').doc(adminUser.uid),
        this.clean({ ...adminUser, email: adminUser.email.toLowerCase() }),
        { merge: true }
      );
      tx.set(this.db.collection('auditLogs').doc(auditLog.id), this.clean(auditLog));
    });
    return company;
  }

  async getCompanyById(companyId: string): Promise<Company | null> {
    const snap = await this.db.collection('companies').doc(companyId).get();
    return snap.exists ? (snap.data() as Company) : null;
  }

  async getCompanyByDomain(domain: string): Promise<Company | null> {
    const snap = await this.db
      .collection('companies')
      .where('domain', '==', domain.trim().toLowerCase())
      .get();
    if (snap.empty) return null;
    const sorted = snap.docs
      .map((d) => d.data() as Company)
      .sort((a, b) => {
        const aRank = a.status === 'REJECTED' ? 1 : 0;
        const bRank = b.status === 'REJECTED' ? 1 : 0;
        if (aRank !== bRank) return aRank - bRank;
        return b.createdAt.localeCompare(a.createdAt);
      });
    return sorted[0] || null;
  }

  async listCompanies(
    status?: CompanyStatus,
    pagination?: ListPaginationOptions
  ): Promise<Company[]> {
    const { limit, offset } = resolveListPagination(pagination);
    const base = status
      ? this.db.collection('companies').where('status', '==', status)
      : this.db.collection('companies');
    const snap = await base.orderBy('createdAt', 'desc').offset(offset).limit(limit).get();
    return snap.docs.map((d) => d.data() as Company);
  }

  async moderateCompany(
    companyId: string,
    status: CompanyStatus,
    moderatorUid: string,
    reason: string,
    auditLog: AuditLogEntry
  ): Promise<Company> {
    return this.db.runTransaction(async (tx) => {
      const ref = this.db.collection('companies').doc(companyId);
      const snap = await tx.get(ref);
      if (!snap.exists) throw new StoreNotFoundError('Company not found.');
      const existing = snap.data() as Company;
      if (existing.status === 'REJECTED' && status !== 'REJECTED') {
        throw new StoreConflictError(
          'Rejected company registrations are final; submit a fresh registration request.',
          'COMPANY_REJECTED_FINAL'
        );
      }

      const adminRef = this.db.collection('users').doc(existing.adminUid);
      const adminSnap = status === 'REJECTED' ? await tx.get(adminRef) : null;

      const now = new Date().toISOString();
      const updated: Company = {
        ...existing,
        status,
        moderationReason: reason,
        moderatedBy: moderatorUid,
        moderatedAt: now,
        integrityHmac: computeCompanyHmac(config.hmacSecret, {
          id: existing.id,
          domain: existing.domain,
          status,
          adminUid: existing.adminUid,
        }),
        updatedAt: now,
      };
      tx.set(ref, this.clean(updated));
      if (status === 'REJECTED') {
        tx.delete(this.db.collection('companyDomainKeys').doc(existing.domain.toLowerCase()));
        if (adminSnap && adminSnap.exists) {
          const adminData = adminSnap.data() as UserProfile;
          if (adminData.companyId === companyId) {
            tx.update(adminRef, { role: 'CANDIDATE', companyId: null, hrStatus: null });
          }
        }
      }
      tx.set(this.db.collection('auditLogs').doc(auditLog.id), this.clean(auditLog));
      return updated;
    });
  }

  async listHrMembers(
    companyId: string,
    pagination?: ListPaginationOptions
  ): Promise<HrMember[]> {
    const { limit, offset } = resolveListPagination(pagination);
    const snap = await this.db
      .collection('companies')
      .doc(companyId)
      .collection('hrMembers')
      .orderBy('createdAt', 'desc')
      .offset(offset)
      .limit(limit)
      .get();
    return snap.docs.map((d) => d.data() as HrMember);
  }

  async getHrMember(companyId: string, uid: string): Promise<HrMember | null> {
    const snap = await this.db
      .collection('companies')
      .doc(companyId)
      .collection('hrMembers')
      .doc(uid)
      .get();
    return snap.exists ? (snap.data() as HrMember) : null;
  }

  async inviteOrAuthorizeHr(
    member: HrMember,
    userProfile: UserProfile,
    auditLog: AuditLogEntry
  ): Promise<HrMember> {
    await this.db.runTransaction(async (tx) => {
      const hrCol = this.db.collection('companies').doc(member.companyId).collection('hrMembers');
      const existingSnap = await tx.get(
        hrCol.where('email', '==', member.email.toLowerCase()).limit(1)
      );
      if (!existingSnap.empty) {
        throw new StoreConflictError('HR member already exists for this company.', 'HR_EXISTS');
      }
      tx.set(hrCol.doc(member.uid), this.clean({ ...member, email: member.email.toLowerCase() }));
      tx.set(
        this.db.collection('users').doc(userProfile.uid),
        this.clean({ ...userProfile, email: userProfile.email.toLowerCase() }),
        { merge: true }
      );
      tx.set(this.db.collection('auditLogs').doc(auditLog.id), this.clean(auditLog));
    });
    return member;
  }

  async updateHrStatus(
    companyId: string,
    uid: string,
    status: HrStatus,
    auditLog: AuditLogEntry
  ): Promise<HrMember> {
    return this.db.runTransaction(async (tx) => {
      const hrRef = this.db
        .collection('companies')
        .doc(companyId)
        .collection('hrMembers')
        .doc(uid);
      const hrSnap = await tx.get(hrRef);
      if (!hrSnap.exists) throw new StoreNotFoundError('HR member not found.');
      const now = new Date().toISOString();
      const updated = { ...(hrSnap.data() as HrMember), status, updatedAt: now };
      tx.set(hrRef, this.clean(updated));
      tx.update(this.db.collection('users').doc(uid), { hrStatus: status });
      tx.set(this.db.collection('auditLogs').doc(auditLog.id), this.clean(auditLog));
      return updated;
    });
  }

  async createOfferAtomic(input: CreateOfferInput): Promise<OfferRecord> {
    const { offer, auditLog } = input;
    const refKey = `${offer.companyId}__${offer.offerReference.toUpperCase()}`;
    const hashKey = offer.currentPdfSha256;

    await this.db.runTransaction(async (tx) => {
      const refLock = this.db.collection('offerRefKeys').doc(refKey);
      const hashLock = this.db.collection('offerHashKeys').doc(hashKey);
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
        this.db.collection('offers').doc(offer.id),
        this.clean({ ...offer, offerReferenceUpper: offer.offerReference.toUpperCase() })
      );
      tx.set(this.db.collection('auditLogs').doc(auditLog.id), this.clean(auditLog));
    });
    return offer;
  }

  async reviseOfferAtomic(input: ReviseOfferInput): Promise<OfferRecord> {
    return this.db.runTransaction(async (tx) => {
      const offerRef = this.db.collection('offers').doc(input.offerId);
      const offerSnap = await tx.get(offerRef);
      if (!offerSnap.exists) throw new StoreNotFoundError('Offer not found for this company.');
      const existing = offerSnap.data() as OfferRecord;
      if (existing.companyId !== input.companyId) {
        throw new StoreNotFoundError('Offer not found for this company.');
      }
      if (existing.status === 'REVOKED') {
        throw new StoreConflictError('Cannot revise a revoked offer.', 'OFFER_REVOKED');
      }

      const hashLock = this.db.collection('offerHashKeys').doc(input.newVersion.pdfSha256);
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
        this.clean({ ...updated, offerReferenceUpper: existing.offerReference.toUpperCase() })
      );
      tx.set(this.db.collection('auditLogs').doc(input.auditLog.id), this.clean(input.auditLog));
      return updated;
    });
  }

  async revokeOfferAtomic(input: RevokeOfferInput): Promise<OfferRecord> {
    return this.db.runTransaction(async (tx) => {
      const offerRef = this.db.collection('offers').doc(input.offerId);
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
        this.db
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
        this.clean({ ...updated, offerReferenceUpper: existing.offerReference.toUpperCase() })
      );
      for (const sDoc of sharesSnap.docs) {
        tx.update(sDoc.ref, { revoked: true, revokedAt: input.revokedAt });
      }
      tx.set(this.db.collection('auditLogs').doc(input.auditLog.id), this.clean(input.auditLog));
      return updated;
    });
  }

  async getOfferById(offerId: string): Promise<OfferRecord | null> {
    const snap = await this.db.collection('offers').doc(offerId).get();
    return snap.exists ? (snap.data() as OfferRecord) : null;
  }

  async getOfferBySha256(sha256: string): Promise<OfferRecord | null> {
    const snap = await this.db
      .collection('offers')
      .where('currentPdfSha256', '==', sha256)
      .limit(1)
      .get();
    return snap.empty ? null : (snap.docs[0].data() as OfferRecord);
  }

  async findOfferVersionBySha256(
    sha256: string
  ): Promise<{ offer: OfferRecord; version: OfferVersion } | null> {
    const lockSnap = await this.db.collection('offerHashKeys').doc(sha256).get();
    if (!lockSnap.exists) return null;
    const { offerId, version: verNum } = lockSnap.data() as { offerId: string; version: number };
    const offer = await this.getOfferById(offerId);
    if (!offer) return null;
    const version = offer.versions.find((v) => v.version === verNum);
    return version ? { offer, version } : null;
  }

  async getOfferByReference(
    offerReference: string,
    companyDomain?: string
  ): Promise<OfferRecord | null> {
    const trimmed = offerReference.trim();
    const upper = trimmed.toUpperCase();
    let q = this.db.collection('offers').where('offerReferenceUpper', '==', upper);
    if (companyDomain) {
      q = q.where('companyDomain', '==', companyDomain.trim().toLowerCase());
    }
    let snap = await q.limit(1).get();
    if (snap.empty) {
      let fallback = this.db.collection('offers').where('offerReference', '==', trimmed);
      if (companyDomain) {
        fallback = fallback.where('companyDomain', '==', companyDomain.trim().toLowerCase());
      }
      snap = await fallback.limit(1).get();
    }
    return snap.empty ? null : (snap.docs[0].data() as OfferRecord);
  }

  async listOffersByCompany(
    companyId: string,
    pagination?: ListPaginationOptions
  ): Promise<OfferRecord[]> {
    const { limit, offset } = resolveListPagination(pagination);
    const snap = await this.db
      .collection('offers')
      .where('companyId', '==', companyId)
      .orderBy('createdAt', 'desc')
      .offset(offset)
      .limit(limit)
      .get();
    return snap.docs.map((d) => d.data() as OfferRecord);
  }

  async listOffersByCandidateEmail(
    emailNormalized: string,
    pagination?: ListPaginationOptions
  ): Promise<OfferRecord[]> {
    const { limit, offset } = resolveListPagination(pagination);
    const snap = await this.db
      .collection('offers')
      .where('candidateEmailNormalized', '==', emailNormalized.toLowerCase())
      .orderBy('createdAt', 'desc')
      .offset(offset)
      .limit(limit)
      .get();
    return snap.docs.map((d) => d.data() as OfferRecord);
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
      await this.db
        .collection('offers')
        .doc(offerId)
        .update({ status: 'EXPIRED', integrityHmac, updatedAt });
      return { ...offer, status: 'EXPIRED', integrityHmac, updatedAt };
    }
    return offer;
  }

  async createSalaryShare(
    share: StoredSalaryShare,
    auditLog: AuditLogEntry
  ): Promise<StoredSalaryShare> {
    await this.db.runTransaction(async (tx) => {
      tx.set(this.db.collection('salaryShares').doc(share.id), this.clean(share));
      tx.set(this.db.collection('auditLogs').doc(auditLog.id), this.clean(auditLog));
    });
    return share;
  }

  async getSalaryShareById(shareId: string): Promise<StoredSalaryShare | null> {
    const snap = await this.db.collection('salaryShares').doc(shareId).get();
    return snap.exists ? (snap.data() as StoredSalaryShare) : null;
  }

  async getSalaryShareByTokenHash(tokenHash: string): Promise<StoredSalaryShare | null> {
    const snap = await this.db
      .collection('salaryShares')
      .where('tokenHash', '==', tokenHash)
      .limit(1)
      .get();
    return snap.empty ? null : (snap.docs[0].data() as StoredSalaryShare);
  }

  async listSharesForOffer(
    offerId: string,
    pagination?: ListPaginationOptions
  ): Promise<StoredSalaryShare[]> {
    const { limit, offset } = resolveListPagination(pagination);
    const snap = await this.db
      .collection('salaryShares')
      .where('offerId', '==', offerId)
      .orderBy('createdAt', 'desc')
      .offset(offset)
      .limit(limit)
      .get();
    return snap.docs.map((d) => d.data() as StoredSalaryShare);
  }

  async listSharesByOwner(
    ownerUid: string,
    pagination?: ListPaginationOptions
  ): Promise<StoredSalaryShare[]> {
    const { limit, offset } = resolveListPagination(pagination);
    const snap = await this.db
      .collection('salaryShares')
      .where('ownerUid', '==', ownerUid)
      .orderBy('createdAt', 'desc')
      .offset(offset)
      .limit(limit)
      .get();
    return snap.docs.map((d) => d.data() as StoredSalaryShare);
  }

  async purgeExpiredShares(cutoffIso: string, auditLog: AuditLogEntry): Promise<number> {
    const snap = await this.db
      .collection('salaryShares')
      .where('expiresAt', '<', cutoffIso)
      .limit(200)
      .get();
    const batch = this.db.batch();
    for (const d of snap.docs) {
      batch.delete(d.ref);
    }
    batch.set(this.db.collection('auditLogs').doc(auditLog.id), this.clean(auditLog));
    await batch.commit();
    return snap.size;
  }

  async deleteOrAnonymizeUserAccount(
    uid: string,
    auditLog: AuditLogEntry
  ): Promise<{ revokedShares: number }> {
    const now = new Date().toISOString();
    const [userSnap, sharesSnap, reportsSnap] = await Promise.all([
      this.db.collection('users').doc(uid).get(),
      this.db
        .collection('salaryShares')
        .where('ownerUid', '==', uid)
        .where('revoked', '==', false)
        .get(),
      this.db.collection('fraudReports').where('reporterUid', '==', uid).get(),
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
        const hrRef = this.db
          .collection('companies')
          .doc(userData.companyId)
          .collection('hrMembers')
          .doc(uid);
        ops.push((b) => b.delete(hrRef));
      }
    }
    ops.push((b) => b.delete(this.db.collection('users').doc(uid)));
    ops.push((b) => b.set(this.db.collection('auditLogs').doc(auditLog.id), this.clean(auditLog)));

    const CHUNK_SIZE = 400;
    for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
      const batch = this.db.batch();
      for (const apply of ops.slice(i, i + CHUNK_SIZE)) {
        apply(batch);
      }
      await batch.commit();
    }
    return { revokedShares: sharesSnap.size };
  }

  async revokeShare(
    shareId: string,
    ownerUid: string,
    auditLog: AuditLogEntry
  ): Promise<StoredSalaryShare> {
    return this.db.runTransaction(async (tx) => {
      const ref = this.db.collection('salaryShares').doc(shareId);
      const snap = await tx.get(ref);
      if (!snap.exists) throw new StoreNotFoundError('Salary share not found.');
      const existing = snap.data() as StoredSalaryShare;
      if (existing.ownerUid !== ownerUid) {
        throw new StoreConflictError('Not authorized to revoke this share.', 'FORBIDDEN');
      }
      const revokedAt = new Date().toISOString();
      const updated = { ...existing, revoked: true, revokedAt };
      tx.set(ref, this.clean(updated));
      tx.set(this.db.collection('auditLogs').doc(auditLog.id), this.clean(auditLog));
      return updated;
    });
  }

  async recordShareAccess(shareId: string, accessedAt: string): Promise<void> {
    await this.db.runTransaction(async (tx) => {
      const ref = this.db.collection('salaryShares').doc(shareId);
      const snap = await tx.get(ref);
      if (!snap.exists) return;
      const cur = snap.data() as StoredSalaryShare;
      tx.update(ref, { accessCount: (cur.accessCount || 0) + 1, lastAccessedAt: accessedAt });
    });
  }

  async createFraudReport(report: FraudReport, auditLog: AuditLogEntry): Promise<FraudReport> {
    await this.db.runTransaction(async (tx) => {
      tx.set(this.db.collection('fraudReports').doc(report.id), this.clean(report));
      tx.set(this.db.collection('auditLogs').doc(auditLog.id), this.clean(auditLog));
    });
    return report;
  }

  async getFraudReportById(reportId: string): Promise<FraudReport | null> {
    const snap = await this.db.collection('fraudReports').doc(reportId).get();
    return snap.exists ? (snap.data() as FraudReport) : null;
  }

  async listFraudReports(
    status?: FraudReportStatus,
    pagination?: ListPaginationOptions
  ): Promise<FraudReport[]> {
    const { limit, offset } = resolveListPagination(pagination);
    const base = status
      ? this.db.collection('fraudReports').where('status', '==', status)
      : this.db.collection('fraudReports');
    const snap = await base.orderBy('createdAt', 'desc').offset(offset).limit(limit).get();
    return snap.docs.map((d) => d.data() as FraudReport);
  }

  async listFraudReportsByReporter(
    reporterUid: string,
    pagination?: ListPaginationOptions
  ): Promise<FraudReport[]> {
    const { limit, offset } = resolveListPagination(pagination);
    const snap = await this.db
      .collection('fraudReports')
      .where('reporterUid', '==', reporterUid)
      .orderBy('createdAt', 'desc')
      .offset(offset)
      .limit(limit)
      .get();
    return snap.docs.map((d) => d.data() as FraudReport);
  }

  async listFraudReportsByCompany(
    verifiedCompanyId: string,
    pagination?: ListPaginationOptions
  ): Promise<FraudReport[]> {
    const { limit, offset } = resolveListPagination(pagination);
    const snap = await this.db
      .collection('fraudReports')
      .where('verifiedCompanyId', '==', verifiedCompanyId)
      .orderBy('createdAt', 'desc')
      .offset(offset)
      .limit(limit)
      .get();
    return snap.docs.map((d) => d.data() as FraudReport);
  }

  async moderateFraudReport(params: {
    reportId: string;
    status: 'APPROVED' | 'REJECTED';
    moderatorUid: string;
    reason: string;
    blacklistEntry?: BlacklistEntry;
    auditLog: AuditLogEntry;
  }): Promise<FraudReport> {
    return this.db.runTransaction(async (tx) => {
      const ref = this.db.collection('fraudReports').doc(params.reportId);
      const snap = await tx.get(ref);
      if (!snap.exists) throw new StoreNotFoundError('Fraud report not found.');

      const linkedBlacklistSnap =
        params.status === 'REJECTED'
          ? await tx.get(
              this.db
                .collection('blacklistEntries')
                .where('sourceReportId', '==', params.reportId)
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
      tx.set(ref, this.clean(updated));
      if (params.status === 'APPROVED' && params.blacklistEntry) {
        const b = params.blacklistEntry;
        const bKey = `${b.indicatorType}__${b.normalizedValue}`;
        tx.set(this.db.collection('blacklistEntries').doc(bKey), this.clean(b));
      } else if (params.status === 'REJECTED' && linkedBlacklistSnap) {
        for (const doc of linkedBlacklistSnap.docs) {
          tx.update(doc.ref, { active: false });
        }
      }
      tx.set(this.db.collection('auditLogs').doc(params.auditLog.id), this.clean(params.auditLog));
      return updated;
    });
  }

  async submitFraudAppeal(
    reportId: string,
    appealNote: string,
    auditLog: AuditLogEntry
  ): Promise<FraudReport> {
    return this.db.runTransaction(async (tx) => {
      const ref = this.db.collection('fraudReports').doc(reportId);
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
      tx.set(ref, this.clean(updated));
      tx.set(this.db.collection('auditLogs').doc(auditLog.id), this.clean(auditLog));
      return updated;
    });
  }

  async listActiveBlacklist(
    type?: FraudIndicatorType,
    pagination?: ListPaginationOptions
  ): Promise<BlacklistEntry[]> {
    const { limit, offset } = resolveListPagination(pagination);
    let q = this.db.collection('blacklistEntries').where('active', '==', true);
    if (type) q = q.where('indicatorType', '==', type);
    const snap = await q.orderBy('approvedAt', 'desc').offset(offset).limit(limit).get();
    return snap.docs.map((d) => d.data() as BlacklistEntry);
  }

  async listAllBlacklistEntries(pagination?: ListPaginationOptions): Promise<BlacklistEntry[]> {
    const { limit, offset } = resolveListPagination(pagination);
    const snap = await this.db
      .collection('blacklistEntries')
      .orderBy('approvedAt', 'desc')
      .offset(offset)
      .limit(limit)
      .get();
    return snap.docs.map((d) => d.data() as BlacklistEntry);
  }

  async findBlacklistMatches(
    indicators: { type: FraudIndicatorType; normalizedValue: string }[]
  ): Promise<BlacklistEntry[]> {
    if (indicators.length === 0) return [];
    const docIds = Array.from(
      new Set(indicators.map((ind) => `${ind.type}__${ind.normalizedValue}`))
    );
    const refs = docIds.map((docId) => this.db.collection('blacklistEntries').doc(docId));
    const snaps = await this.db.getAll(...refs);
    const out: BlacklistEntry[] = [];
    for (const snap of snaps) {
      if (snap.exists) {
        const entry = snap.data() as BlacklistEntry;
        if (entry.active) out.push(entry);
      }
    }
    return out;
  }

  async reviewBlacklistEntry(
    entryId: string,
    active: boolean,
    nextReviewAt: string,
    auditLog: AuditLogEntry
  ): Promise<BlacklistEntry> {
    return this.db.runTransaction(async (tx) => {
      const snap = await tx.get(
        this.db.collection('blacklistEntries').where('id', '==', entryId).limit(1)
      );
      if (snap.empty) throw new StoreNotFoundError('Blacklist entry not found.');
      const docRef = snap.docs[0].ref;
      const updated = { ...(snap.docs[0].data() as BlacklistEntry), active, nextReviewAt };
      tx.set(docRef, this.clean(updated));
      tx.set(this.db.collection('auditLogs').doc(auditLog.id), this.clean(auditLog));
      return updated;
    });
  }

  async appendAuditLog(entry: AuditLogEntry): Promise<void> {
    await this.db.collection('auditLogs').doc(entry.id).set(this.clean(entry));
  }

  async listAuditLogs(filter?: {
    companyId?: string;
    action?: string;
    limit?: number;
    offset?: number;
  }): Promise<AuditLogEntry[]> {
    const { limit, offset } = resolveListPagination(filter, 500);
    let q = this.db.collection('auditLogs').orderBy('createdAt', 'desc').offset(offset).limit(limit);
    if (filter?.companyId) {
      q = this.db
        .collection('auditLogs')
        .where('companyId', '==', filter.companyId)
        .orderBy('createdAt', 'desc')
        .offset(offset)
        .limit(limit);
    } else if (filter?.action) {
      q = this.db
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
}
