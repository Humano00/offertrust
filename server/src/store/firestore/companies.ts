import type {
  AuditLogEntry,
  Company,
  CompanyStatus,
  HrMember,
  HrStatus,
  UserProfile,
} from '../../../../shared/types.js';
import { config } from '../../config.js';
import { computeCompanyHmac } from '../../security/crypto.js';
import { StoreConflictError, StoreNotFoundError, resolveListPagination } from '../errors.js';
import type { ListPaginationOptions } from '../types.js';
import { cleanDoc, type FirestoreContext } from './helpers.js';

export async function createCompanyRegistration(
  ctx: FirestoreContext,
  company: Company,
  adminUser: UserProfile,
  auditLog: AuditLogEntry
): Promise<Company> {
  const domainKey = company.domain.toLowerCase();
  await ctx.db.runTransaction(async (tx) => {
    const keyRef = ctx.db.collection('companyDomainKeys').doc(domainKey);
    const keySnap = await tx.get(keyRef);
    if (keySnap.exists) {
      throw new StoreConflictError(
        `A registration already exists for domain ${company.domain}.`,
        'DOMAIN_EXISTS'
      );
    }
    tx.set(keyRef, { companyId: company.id, createdAt: company.createdAt });
    tx.set(ctx.db.collection('companies').doc(company.id), cleanDoc(company));
    tx.set(
      ctx.db.collection('users').doc(adminUser.uid),
      cleanDoc({ ...adminUser, email: adminUser.email.toLowerCase() }),
      { merge: true }
    );
    tx.set(ctx.db.collection('auditLogs').doc(auditLog.id), cleanDoc(auditLog));
  });
  return company;
}

export async function getCompanyById(
  ctx: FirestoreContext,
  companyId: string
): Promise<Company | null> {
  const snap = await ctx.db.collection('companies').doc(companyId).get();
  return snap.exists ? (snap.data() as Company) : null;
}

export async function getCompanyByDomain(
  ctx: FirestoreContext,
  domain: string
): Promise<Company | null> {
  const snap = await ctx.db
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

export async function listCompanies(
  ctx: FirestoreContext,
  status?: CompanyStatus,
  pagination?: ListPaginationOptions
): Promise<Company[]> {
  const { limit, offset } = resolveListPagination(pagination);
  const base = status
    ? ctx.db.collection('companies').where('status', '==', status)
    : ctx.db.collection('companies');
  const snap = await base.orderBy('createdAt', 'desc').offset(offset).limit(limit).get();
  return snap.docs.map((d) => d.data() as Company);
}

export async function moderateCompany(
  ctx: FirestoreContext,
  companyId: string,
  status: CompanyStatus,
  moderatorUid: string,
  reason: string,
  auditLog: AuditLogEntry
): Promise<Company> {
  return ctx.db.runTransaction(async (tx) => {
    const ref = ctx.db.collection('companies').doc(companyId);
    const snap = await tx.get(ref);
    if (!snap.exists) throw new StoreNotFoundError('Company not found.');
    const existing = snap.data() as Company;
    if (existing.status === 'REJECTED' && status !== 'REJECTED') {
      throw new StoreConflictError(
        'Rejected company registrations are final; submit a fresh registration request.',
        'COMPANY_REJECTED_FINAL'
      );
    }

    const adminRef = ctx.db.collection('users').doc(existing.adminUid);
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
    tx.set(ref, cleanDoc(updated));
    if (status === 'REJECTED') {
      tx.delete(ctx.db.collection('companyDomainKeys').doc(existing.domain.toLowerCase()));
      if (adminSnap && adminSnap.exists) {
        const adminData = adminSnap.data() as UserProfile;
        if (adminData.companyId === companyId) {
          tx.update(adminRef, { role: 'CANDIDATE', companyId: null, hrStatus: null });
        }
      }
    }
    tx.set(ctx.db.collection('auditLogs').doc(auditLog.id), cleanDoc(auditLog));
    return updated;
  });
}

export async function listHrMembers(
  ctx: FirestoreContext,
  companyId: string,
  pagination?: ListPaginationOptions
): Promise<HrMember[]> {
  const { limit, offset } = resolveListPagination(pagination);
  const snap = await ctx.db
    .collection('companies')
    .doc(companyId)
    .collection('hrMembers')
    .orderBy('createdAt', 'desc')
    .offset(offset)
    .limit(limit)
    .get();
  return snap.docs.map((d) => d.data() as HrMember);
}

export async function getHrMember(
  ctx: FirestoreContext,
  companyId: string,
  uid: string
): Promise<HrMember | null> {
  const snap = await ctx.db
    .collection('companies')
    .doc(companyId)
    .collection('hrMembers')
    .doc(uid)
    .get();
  return snap.exists ? (snap.data() as HrMember) : null;
}

export async function inviteOrAuthorizeHr(
  ctx: FirestoreContext,
  member: HrMember,
  userProfile: UserProfile,
  auditLog: AuditLogEntry
): Promise<HrMember> {
  await ctx.db.runTransaction(async (tx) => {
    const hrCol = ctx.db.collection('companies').doc(member.companyId).collection('hrMembers');
    const existingSnap = await tx.get(hrCol.where('email', '==', member.email.toLowerCase()).limit(1));
    if (!existingSnap.empty) {
      throw new StoreConflictError('HR member already exists for this company.', 'HR_EXISTS');
    }
    tx.set(hrCol.doc(member.uid), cleanDoc({ ...member, email: member.email.toLowerCase() }));
    tx.set(
      ctx.db.collection('users').doc(userProfile.uid),
      cleanDoc({ ...userProfile, email: userProfile.email.toLowerCase() }),
      { merge: true }
    );
    tx.set(ctx.db.collection('auditLogs').doc(auditLog.id), cleanDoc(auditLog));
  });
  return member;
}

export async function updateHrStatus(
  ctx: FirestoreContext,
  companyId: string,
  uid: string,
  status: HrStatus,
  auditLog: AuditLogEntry
): Promise<HrMember> {
  return ctx.db.runTransaction(async (tx) => {
    const hrRef = ctx.db.collection('companies').doc(companyId).collection('hrMembers').doc(uid);
    const hrSnap = await tx.get(hrRef);
    if (!hrSnap.exists) throw new StoreNotFoundError('HR member not found.');
    const now = new Date().toISOString();
    const updated = { ...(hrSnap.data() as HrMember), status, updatedAt: now };
    tx.set(hrRef, cleanDoc(updated));
    tx.update(ctx.db.collection('users').doc(uid), { hrStatus: status });
    tx.set(ctx.db.collection('auditLogs').doc(auditLog.id), cleanDoc(auditLog));
    return updated;
  });
}
