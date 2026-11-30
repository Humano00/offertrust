import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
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
import {
  DEFAULT_LIST_LIMIT,
  MAX_LIST_LIMIT,
  StoreConflictError,
  StoreNotFoundError,
  resolveListPagination,
} from './errors.js';
import * as auditRepo from './sqlite/audit.js';
import * as companiesRepo from './sqlite/companies.js';
import * as fraudRepo from './sqlite/fraud.js';
import * as offersRepo from './sqlite/offers.js';
import { createSqliteContext, initSqliteSchema, type SqliteContext } from './sqlite/schema.js';
import * as sharesRepo from './sqlite/shares.js';
import * as usersRepo from './sqlite/users.js';
import type {
  CreateOfferInput,
  DataStore,
  ListPaginationOptions,
  ReviseOfferInput,
  RevokeOfferInput,
  StoredSalaryShare,
} from './types.js';

export {
  DEFAULT_LIST_LIMIT,
  MAX_LIST_LIMIT,
  StoreConflictError,
  StoreNotFoundError,
  resolveListPagination,
};

export class SqliteDataStore implements DataStore {
  private db!: DatabaseSync;
  private ctx!: SqliteContext;
  private readonly dbPath: string;

  constructor(dbPath: string) {
    this.dbPath = dbPath;
  }

  async init(): Promise<void> {
    if (this.dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(this.dbPath);
    this.ctx = createSqliteContext(this.db);
    initSqliteSchema(this.ctx);
  }

  getUserByUid(uid: string): Promise<UserProfile | null> {
    return usersRepo.getUserByUid(this.ctx, uid);
  }

  getUserByEmail(email: string): Promise<UserProfile | null> {
    return usersRepo.getUserByEmail(this.ctx, email);
  }

  upsertUser(user: UserProfile): Promise<UserProfile> {
    return usersRepo.upsertUser(this.ctx, user);
  }

  migrateUserUid(oldUid: string, newUid: string): Promise<UserProfile> {
    return usersRepo.migrateUserUid(this.ctx, oldUid, newUid);
  }

  updateUserRoleAndCompany(
    uid: string,
    role: UserRole,
    companyId: string | null,
    hrStatus: HrStatus | null
  ): Promise<void> {
    return usersRepo.updateUserRoleAndCompany(this.ctx, uid, role, companyId, hrStatus);
  }

  createCompanyRegistration(
    company: Company,
    adminUser: UserProfile,
    auditLog: AuditLogEntry
  ): Promise<Company> {
    return companiesRepo.createCompanyRegistration(this.ctx, company, adminUser, auditLog);
  }

  getCompanyById(companyId: string): Promise<Company | null> {
    return companiesRepo.getCompanyById(this.ctx, companyId);
  }

  getCompanyByDomain(domain: string): Promise<Company | null> {
    return companiesRepo.getCompanyByDomain(this.ctx, domain);
  }

  listCompanies(status?: CompanyStatus, pagination?: ListPaginationOptions): Promise<Company[]> {
    return companiesRepo.listCompanies(this.ctx, status, pagination);
  }

  moderateCompany(
    companyId: string,
    status: CompanyStatus,
    moderatorUid: string,
    reason: string,
    auditLog: AuditLogEntry
  ): Promise<Company> {
    return companiesRepo.moderateCompany(this.ctx, companyId, status, moderatorUid, reason, auditLog);
  }

  listHrMembers(companyId: string, pagination?: ListPaginationOptions): Promise<HrMember[]> {
    return companiesRepo.listHrMembers(this.ctx, companyId, pagination);
  }

  getHrMember(companyId: string, uid: string): Promise<HrMember | null> {
    return companiesRepo.getHrMember(this.ctx, companyId, uid);
  }

  inviteOrAuthorizeHr(
    member: HrMember,
    userProfile: UserProfile,
    auditLog: AuditLogEntry
  ): Promise<HrMember> {
    return companiesRepo.inviteOrAuthorizeHr(this.ctx, member, userProfile, auditLog);
  }

  updateHrStatus(
    companyId: string,
    uid: string,
    status: HrStatus,
    auditLog: AuditLogEntry
  ): Promise<HrMember> {
    return companiesRepo.updateHrStatus(this.ctx, companyId, uid, status, auditLog);
  }

  createOfferAtomic(input: CreateOfferInput): Promise<OfferRecord> {
    return offersRepo.createOfferAtomic(this.ctx, input);
  }

  reviseOfferAtomic(input: ReviseOfferInput): Promise<OfferRecord> {
    return offersRepo.reviseOfferAtomic(this.ctx, input);
  }

  revokeOfferAtomic(input: RevokeOfferInput): Promise<OfferRecord> {
    return offersRepo.revokeOfferAtomic(this.ctx, input);
  }

  getOfferById(offerId: string): Promise<OfferRecord | null> {
    return offersRepo.getOfferById(this.ctx, offerId);
  }

  findOfferVersionBySha256(
    sha256: string
  ): Promise<{ offer: OfferRecord; version: OfferVersion } | null> {
    return offersRepo.findOfferVersionBySha256(this.ctx, sha256);
  }

  getOfferByReference(offerReference: string, companyDomain?: string): Promise<OfferRecord | null> {
    return offersRepo.getOfferByReference(this.ctx, offerReference, companyDomain);
  }

  listOffersByCompany(companyId: string, pagination?: ListPaginationOptions): Promise<OfferRecord[]> {
    return offersRepo.listOffersByCompany(this.ctx, companyId, pagination);
  }

  listOffersByCandidateEmail(
    emailNormalized: string,
    pagination?: ListPaginationOptions
  ): Promise<OfferRecord[]> {
    return offersRepo.listOffersByCandidateEmail(this.ctx, emailNormalized, pagination);
  }

  async markOfferExpiredIfNeeded(
    offerId: string,
    knownOffer?: OfferRecord
  ): Promise<OfferRecord | null> {
    const resolvedOffer = knownOffer ?? (await this.getOfferById(offerId));
    if (!resolvedOffer) return null;
    return offersRepo.markOfferExpiredIfNeeded(this.ctx, offerId, resolvedOffer);
  }

  createSalaryShare(
    share: StoredSalaryShare,
    auditLog: AuditLogEntry
  ): Promise<StoredSalaryShare> {
    return sharesRepo.createSalaryShare(this.ctx, share, auditLog);
  }

  getSalaryShareById(shareId: string): Promise<StoredSalaryShare | null> {
    return sharesRepo.getSalaryShareById(this.ctx, shareId);
  }

  getSalaryShareByTokenHash(tokenHash: string): Promise<StoredSalaryShare | null> {
    return sharesRepo.getSalaryShareByTokenHash(this.ctx, tokenHash);
  }

  listSharesForOffer(
    offerId: string,
    pagination?: ListPaginationOptions
  ): Promise<StoredSalaryShare[]> {
    return sharesRepo.listSharesForOffer(this.ctx, offerId, pagination);
  }

  listSharesByOwner(
    ownerUid: string,
    pagination?: ListPaginationOptions
  ): Promise<StoredSalaryShare[]> {
    return sharesRepo.listSharesByOwner(this.ctx, ownerUid, pagination);
  }

  purgeExpiredShares(cutoffIso: string, auditLog: AuditLogEntry): Promise<number> {
    return sharesRepo.purgeExpiredShares(this.ctx, cutoffIso, auditLog);
  }

  deleteOrAnonymizeUserAccount(
    uid: string,
    auditLog: AuditLogEntry
  ): Promise<{ revokedShares: number }> {
    return sharesRepo.deleteOrAnonymizeUserAccount(this.ctx, uid, auditLog);
  }

  revokeShare(
    shareId: string,
    ownerUid: string,
    auditLog: AuditLogEntry
  ): Promise<StoredSalaryShare> {
    return sharesRepo.revokeShare(this.ctx, shareId, ownerUid, auditLog);
  }

  recordShareAccess(shareId: string, accessedAt: string): Promise<void> {
    return sharesRepo.recordShareAccess(this.ctx, shareId, accessedAt);
  }

  createFraudReport(report: FraudReport, auditLog: AuditLogEntry): Promise<FraudReport> {
    return fraudRepo.createFraudReport(this.ctx, report, auditLog);
  }

  getFraudReportById(reportId: string): Promise<FraudReport | null> {
    return fraudRepo.getFraudReportById(this.ctx, reportId);
  }

  listFraudReports(
    status?: FraudReportStatus,
    pagination?: ListPaginationOptions
  ): Promise<FraudReport[]> {
    return fraudRepo.listFraudReports(this.ctx, status, pagination);
  }

  listFraudReportsByReporter(
    reporterUid: string,
    pagination?: ListPaginationOptions
  ): Promise<FraudReport[]> {
    return fraudRepo.listFraudReportsByReporter(this.ctx, reporterUid, pagination);
  }

  listFraudReportsByCompany(
    verifiedCompanyId: string,
    pagination?: ListPaginationOptions
  ): Promise<FraudReport[]> {
    return fraudRepo.listFraudReportsByCompany(this.ctx, verifiedCompanyId, pagination);
  }

  moderateFraudReport(params: {
    reportId: string;
    status: 'APPROVED' | 'REJECTED';
    moderatorUid: string;
    reason: string;
    blacklistEntry?: BlacklistEntry;
    auditLog: AuditLogEntry;
  }): Promise<FraudReport> {
    return fraudRepo.moderateFraudReport(this.ctx, params);
  }

  submitFraudAppeal(
    reportId: string,
    appealNote: string,
    auditLog: AuditLogEntry
  ): Promise<FraudReport> {
    return fraudRepo.submitFraudAppeal(this.ctx, reportId, appealNote, auditLog);
  }

  listActiveBlacklist(
    type?: FraudIndicatorType,
    pagination?: ListPaginationOptions
  ): Promise<BlacklistEntry[]> {
    return fraudRepo.listActiveBlacklist(this.ctx, type, pagination);
  }

  listAllBlacklistEntries(pagination?: ListPaginationOptions): Promise<BlacklistEntry[]> {
    return fraudRepo.listAllBlacklistEntries(this.ctx, pagination);
  }

  findBlacklistMatches(
    indicators: { type: FraudIndicatorType; normalizedValue: string }[]
  ): Promise<BlacklistEntry[]> {
    return fraudRepo.findBlacklistMatches(this.ctx, indicators);
  }

  reviewBlacklistEntry(
    entryId: string,
    active: boolean,
    nextReviewAt: string,
    auditLog: AuditLogEntry
  ): Promise<BlacklistEntry> {
    return fraudRepo.reviewBlacklistEntry(this.ctx, entryId, active, nextReviewAt, auditLog);
  }

  appendAuditLog(entry: AuditLogEntry): Promise<void> {
    return auditRepo.appendAuditLog(this.ctx, entry);
  }

  listAuditLogs(filter?: {
    companyId?: string;
    action?: string;
    limit?: number;
    offset?: number;
  }): Promise<AuditLogEntry[]> {
    return auditRepo.listAuditLogs(this.ctx, filter);
  }
}
