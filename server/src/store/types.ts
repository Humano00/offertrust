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
  SalaryShare,
  UserProfile,
  UserRole,
} from '../../../shared/types.js';

export interface ListPaginationOptions {
  limit?: number;
  offset?: number;
}

export interface StoredSalaryShare extends SalaryShare {
  tokenHash: string;
}

export interface CreateOfferInput {
  offer: OfferRecord;
  auditLog: AuditLogEntry;
}

export interface ReviseOfferInput {
  offerId: string;
  companyId: string;
  newVersion: OfferVersion;
  updatedOfferFields: Partial<OfferRecord>;
  auditLog: AuditLogEntry;
}

export interface RevokeOfferInput {
  offerId: string;
  companyId: string;
  reason: string;
  revokedAt: string;
  auditLog: AuditLogEntry;
}

export interface DataStore {
  init(): Promise<void>;

  // Users
  getUserByUid(uid: string): Promise<UserProfile | null>;
  getUserByEmail(email: string): Promise<UserProfile | null>;
  upsertUser(user: UserProfile): Promise<UserProfile>;
  migrateUserUid(oldUid: string, newUid: string): Promise<UserProfile>;
  updateUserRoleAndCompany(
    uid: string,
    role: UserRole,
    companyId: string | null,
    hrStatus: HrStatus | null
  ): Promise<void>;

  // Companies & HR
  createCompanyRegistration(company: Company, adminUser: UserProfile, auditLog: AuditLogEntry): Promise<Company>;
  getCompanyById(companyId: string): Promise<Company | null>;
  getCompanyByDomain(domain: string): Promise<Company | null>;
  listCompanies(status?: CompanyStatus, pagination?: ListPaginationOptions): Promise<Company[]>;
  moderateCompany(
    companyId: string,
    status: CompanyStatus,
    moderatorUid: string,
    reason: string,
    auditLog: AuditLogEntry
  ): Promise<Company>;

  // HR Members
  listHrMembers(companyId: string, pagination?: ListPaginationOptions): Promise<HrMember[]>;
  getHrMember(companyId: string, uid: string): Promise<HrMember | null>;
  inviteOrAuthorizeHr(member: HrMember, userProfile: UserProfile, auditLog: AuditLogEntry): Promise<HrMember>;
  updateHrStatus(
    companyId: string,
    uid: string,
    status: HrStatus,
    auditLog: AuditLogEntry
  ): Promise<HrMember>;

  // Offers (Atomic transactions & uniqueness)
  createOfferAtomic(input: CreateOfferInput): Promise<OfferRecord>;
  reviseOfferAtomic(input: ReviseOfferInput): Promise<OfferRecord>;
  revokeOfferAtomic(input: RevokeOfferInput): Promise<OfferRecord>;
  getOfferById(offerId: string): Promise<OfferRecord | null>;
  getOfferBySha256(sha256: string): Promise<OfferRecord | null>;
  getOfferByReference(offerReference: string, companyDomain?: string): Promise<OfferRecord | null>;
  listOffersByCompany(companyId: string, pagination?: ListPaginationOptions): Promise<OfferRecord[]>;
  listOffersByCandidateEmail(
    emailNormalized: string,
    pagination?: ListPaginationOptions
  ): Promise<OfferRecord[]>;
  findOfferVersionBySha256(sha256: string): Promise<{ offer: OfferRecord; version: OfferVersion } | null>;
  markOfferExpiredIfNeeded(offerId: string, knownOffer?: OfferRecord): Promise<OfferRecord | null>;

  // Salary Shares
  createSalaryShare(share: StoredSalaryShare, auditLog: AuditLogEntry): Promise<StoredSalaryShare>;
  getSalaryShareById(shareId: string): Promise<StoredSalaryShare | null>;
  getSalaryShareByTokenHash(tokenHash: string): Promise<StoredSalaryShare | null>;
  listSharesForOffer(offerId: string, pagination?: ListPaginationOptions): Promise<StoredSalaryShare[]>;
  listSharesByOwner(ownerUid: string, pagination?: ListPaginationOptions): Promise<StoredSalaryShare[]>;
  revokeShare(shareId: string, ownerUid: string, auditLog: AuditLogEntry): Promise<StoredSalaryShare>;
  recordShareAccess(shareId: string, accessedAt: string): Promise<void>;
  purgeExpiredShares(cutoffIso: string, auditLog: AuditLogEntry): Promise<number>;
  deleteOrAnonymizeUserAccount(
    uid: string,
    auditLog: AuditLogEntry
  ): Promise<{ revokedShares: number }>;

  // Fraud Reports & Blacklist
  createFraudReport(report: FraudReport, auditLog: AuditLogEntry): Promise<FraudReport>;
  getFraudReportById(reportId: string): Promise<FraudReport | null>;
  listFraudReports(status?: FraudReportStatus, pagination?: ListPaginationOptions): Promise<FraudReport[]>;
  listFraudReportsByReporter(
    reporterUid: string,
    pagination?: ListPaginationOptions
  ): Promise<FraudReport[]>;
  listFraudReportsByCompany(
    verifiedCompanyId: string,
    pagination?: ListPaginationOptions
  ): Promise<FraudReport[]>;
  moderateFraudReport(params: {
    reportId: string;
    status: 'APPROVED' | 'REJECTED';
    moderatorUid: string;
    reason: string;
    blacklistEntry?: BlacklistEntry;
    auditLog: AuditLogEntry;
  }): Promise<FraudReport>;
  submitFraudAppeal(
    reportId: string,
    appealNote: string,
    auditLog: AuditLogEntry
  ): Promise<FraudReport>;

  listActiveBlacklist(
    type?: FraudIndicatorType,
    pagination?: ListPaginationOptions
  ): Promise<BlacklistEntry[]>;
  listAllBlacklistEntries(pagination?: ListPaginationOptions): Promise<BlacklistEntry[]>;
  findBlacklistMatches(indicators: { type: FraudIndicatorType; normalizedValue: string }[]): Promise<BlacklistEntry[]>;
  reviewBlacklistEntry(
    entryId: string,
    active: boolean,
    nextReviewAt: string,
    auditLog: AuditLogEntry
  ): Promise<BlacklistEntry>;

  // Audit logs
  appendAuditLog(entry: AuditLogEntry): Promise<void>;
  listAuditLogs(filter?: {
    companyId?: string;
    action?: string;
    limit?: number;
    offset?: number;
  }): Promise<AuditLogEntry[]>;
}
