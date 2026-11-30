export type UserRole = 'CANDIDATE' | 'HR' | 'COMPANY_ADMIN' | 'MODERATOR';

export type CompanyStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'SUSPENDED';

export type HrStatus = 'ACTIVE' | 'SUSPENDED' | 'INVITED';

export type OfferLifecycleStatus = 'ACTIVE' | 'REVISED' | 'REVOKED' | 'EXPIRED';

export type VerificationVerdict =
  | 'VERIFIED'
  | 'NOT_ORIGINAL'
  | 'REVOKED'
  | 'REVISED'
  | 'EXPIRED'
  | 'ISSUER_SUSPENDED'
  | 'UNVERIFIED';

export type ShareableField =
  | 'company'
  | 'role'
  | 'baseSalary'
  | 'bonus'
  | 'ctc'
  | 'joiningDate';

export type FraudIndicatorType = 'EMAIL' | 'DOMAIN' | 'PHONE';

export type FraudReportStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'APPEALED';

export type RiskSeverity = 'LOW' | 'MEDIUM' | 'HIGH';

export interface UserProfile {
  uid: string;
  email: string;
  emailVerified: boolean;
  displayName: string;
  role: UserRole;
  companyId: string | null;
  hrStatus: HrStatus | null;
  isDemo?: boolean;
  createdAt: string;
}

export interface Company {
  id: string;
  name: string;
  domain: string;
  registrationEmail: string;
  website: string;
  status: CompanyStatus;
  adminUid: string;
  adminEmail: string;
  moderationReason?: string;
  moderatedBy?: string;
  moderatedAt?: string;
  isDemo?: boolean;
  integrityHmac?: string;
  createdAt: string;
  updatedAt: string;
}

export interface HrMember {
  uid: string;
  email: string;
  displayName: string;
  companyId: string;
  status: HrStatus;
  invitedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface OfferVersion {
  version: number;
  pdfSha256: string;
  roleTitle: string;
  baseSalary: number;
  bonus: number;
  ctc: number;
  currency: string;
  joiningDate: string;
  issuanceDate: string;
  expiryDate: string;
  issuedByUid: string;
  issuedByEmail: string;
  revisionReason?: string;
  createdAt: string;
}

export interface OfferRecord {
  id: string;
  companyId: string;
  companyName: string;
  companyDomain: string;
  offerReference: string;
  candidateName: string;
  candidateEmail: string;
  candidateEmailNormalized: string;
  roleTitle: string;
  baseSalary: number;
  bonus: number;
  ctc: number;
  currency: string;
  joiningDate: string;
  issuanceDate: string;
  expiryDate: string;
  status: OfferLifecycleStatus;
  currentVersion: number;
  currentPdfSha256: string;
  issuedByUid: string;
  issuedByEmail: string;
  revocationReason?: string;
  revokedAt?: string;
  versions: OfferVersion[];
  isDemo?: boolean;
  integrityHmac?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DeterministicSignal {
  code: string;
  severity: RiskSeverity;
  title: string;
  description: string;
  matchedText?: string;
}

export interface BlacklistMatch {
  indicatorType: FraudIndicatorType;
  normalizedValue: string;
  reason: string;
  approvedAt: string;
}

export interface GeminiAssistantAnalysis {
  available: boolean;
  providerStatus: 'OK' | 'UNCONFIGURED' | 'FAILED';
  disclaimer: string;
  extractedSummary?: {
    claimedCompany?: string;
    claimedRole?: string;
    compensationMentioned?: string;
    senderOrContact?: string;
  };
  suspiciousSignalsExplanation?: string[];
  discrepancyNotes?: string[];
  recommendedNextSteps?: string[];
  errorMessage?: string;
}

export interface VerificationResultResponse {
  verdict: VerificationVerdict;
  explanation: string;
  coldStartGuidance?: string;
  uploadedPdfSha256: string;
  pageCount: number;
  fileSizeBytes: number;
  isAuthorizedOwner: boolean;
  publicRecordSummary?: {
    companyName?: string;
    status: OfferLifecycleStatus;
    companyStatus: CompanyStatus;
    issuanceDate?: string;
    expiryDate?: string;
    currentVersion?: number;
    isDemo?: boolean;
  };
  privateOfferDetails?: OfferRecord;
  deterministicSignals: DeterministicSignal[];
  blacklistMatches: BlacklistMatch[];
  aiAnalysis?: GeminiAssistantAnalysis;
}

export interface SalaryShare {
  id: string;
  offerId: string;
  offerVersion: number;
  ownerUid: string;
  ownerEmail: string;
  recipientEmail: string;
  allowedFields: ShareableField[];
  expiresAt: string;
  revoked: boolean;
  revokedAt?: string;
  accessCount: number;
  lastAccessedAt?: string;
  recipientVerifiedDemoOtp?: string; // NEVER returned to recipients; only shown to creator in explicit DEMO ONLY mode
  createdAt: string;
}

export interface SharedOfferPublicView {
  shareId: string;
  offerVersion: number;
  expiresAt: string;
  watermarkText: string;
  fields: Partial<{
    company: string;
    role: string;
    baseSalary: number;
    bonus: number;
    ctc: number;
    joiningDate: string;
    currency: string;
  }>;
  issuerVerified: boolean;
  isDemo?: boolean;
}

export interface FraudReport {
  id: string;
  reporterUid: string;
  reporterEmail: string;
  indicatorType: FraudIndicatorType;
  rawValue: string;
  normalizedValue: string;
  companyNameClaimed?: string;
  involvesVerifiedCompany: boolean;
  verifiedCompanyId?: string;
  description: string;
  evidenceSummary: string;
  status: FraudReportStatus;
  moderatorUid?: string;
  moderationReason?: string;
  moderatedAt?: string;
  companyAppealNote?: string;
  appealedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface BlacklistEntry {
  id: string;
  indicatorType: FraudIndicatorType;
  normalizedValue: string;
  reason: string;
  sourceReportId: string;
  involvesVerifiedCompany: boolean;
  approvedByUid: string;
  approvedAt: string;
  nextReviewAt: string;
  active: boolean;
}

export interface AuditLogEntry {
  id: string;
  actorUid: string;
  actorEmail: string;
  actorRole: UserRole | 'SYSTEM';
  action: string;
  targetType: 'COMPANY' | 'HR' | 'OFFER' | 'SHARE' | 'FRAUD_REPORT' | 'BLACKLIST' | 'AUTH';
  targetId: string;
  companyId?: string;
  metadata?: Record<string, string | number | boolean | null>;
  createdAt: string;
}

export interface SalaryShareSummary {
  id: string;
  offerId: string;
  offerVersion: number;
  recipientEmail: string;
  allowedFields: ShareableField[];
  expiresAt: string;
  revoked: boolean;
  revokedAt?: string;
  accessCount: number;
  lastAccessedAt?: string;
  demoRecipientOtp?: string;
  createdAt: string;
}

export interface CompanyFraudReportSummary {
  id: string;
  indicatorType: FraudIndicatorType;
  normalizedValue: string;
  status: FraudReportStatus;
  description: string;
  moderationReason?: string;
  companyAppealNote?: string;
  createdAt: string;
}

export type PublicBlacklistEntry = Omit<BlacklistEntry, 'sourceReportId' | 'approvedByUid'>;

export interface DemoInfoResponse {
  isDemo: boolean;
  notice: string;
  demoAccounts: { role: string; email: string; label: string }[];
  demoOfferReference: string;
  demoCompanyDomain: string;
  demoShareToken: string;
  demoShareRecipientEmail: string;
  demoShareOtp: string;
}
