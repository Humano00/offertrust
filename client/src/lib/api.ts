import type {
  AuditLogEntry,
  BlacklistEntry,
  Company,
  FraudIndicatorType,
  FraudReport,
  HrMember,
  OfferRecord,
  SharedOfferPublicView,
  ShareableField,
  UserProfile,
  VerificationResultResponse,
} from '../../../shared/types';

const TOKEN_KEY = 'offertrust_auth_token';

type TokenResolver = () => Promise<string | null>;
let externalTokenResolver: TokenResolver | null = null;

export function setTokenResolver(resolver: TokenResolver | null) {
  externalTokenResolver = resolver;
}

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const resolvedToken = externalTokenResolver ? await externalTokenResolver() : null;
  const token = resolvedToken || getStoredToken();
  if (resolvedToken && resolvedToken !== getStoredToken()) {
    setStoredToken(resolvedToken);
  }
  const headers = new Headers(init.headers || {});
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, { ...init, headers });
  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : await res.text();

  if (!res.ok) {
    const errMsg =
      typeof data === 'object' && data && 'error' in data
        ? String((data as { error: string }).error)
        : `Request failed (${res.status})`;
    const code =
      typeof data === 'object' && data && 'code' in data
        ? String((data as { code: string }).code)
        : undefined;
    throw new ApiError(errMsg, res.status, code);
  }
  return data as T;
}

export const api = {
  getConfig: () =>
    apiFetch<{ mode: 'firebase' | 'local-demo'; aiConfigured: boolean; firebaseConfigured: boolean }>(
      '/api/auth/config'
    ),

  getMe: () =>
    apiFetch<{ user: UserProfile; company: Company | null; mode: 'firebase' | 'local-demo' }>(
      '/api/auth/me'
    ),

  exportMyData: () => apiFetch<Record<string, unknown>>('/api/auth/export'),

  deleteMyAccount: () =>
    apiFetch<{ deleted: boolean; revokedShares: number; message: string }>('/api/auth/me', {
      method: 'DELETE',
    }),

  demoLogin: (email: string, displayName?: string) =>
    apiFetch<{ token: string; user: UserProfile; company: Company | null; notice: string }>(
      '/api/auth/demo-login',
      {
        method: 'POST',
        body: JSON.stringify({ email, displayName }),
      }
    ),

  getDemoInfo: () =>
    apiFetch<{
      isDemo: boolean;
      notice: string;
      demoAccounts: { role: string; email: string; label: string }[];
      demoOfferReference: string;
      demoCompanyDomain: string;
      demoShareToken: string;
      demoShareRecipientEmail: string;
      demoShareOtp: string;
    }>('/api/demo/info'),

  fetchDemoSamplePdf: async (kind: 'original' | 'modified' | 'revoked' | 'scam'): Promise<File> => {
    const res = await fetch(`/api/demo/sample-pdf/${kind}`);
    if (!res.ok) throw new Error('Failed to download sample demo PDF.');
    const blob = await res.blob();
    const names: Record<string, string> = {
      original: 'Northstar-Offer-NS-2026-8841-ORIGINAL.pdf',
      modified: 'Northstar-Offer-NS-2026-8841-MODIFIED.pdf',
      revoked: 'Northstar-Offer-NS-2026-8802-REVOKED.pdf',
      scam: 'Apex-Global-Unregistered-SCAM-SAMPLE.pdf',
    };
    return new File([blob], names[kind], { type: 'application/pdf' });
  },

  verifyOfferPdf: (formData: FormData) =>
    apiFetch<VerificationResultResponse>('/api/offers/verify', {
      method: 'POST',
      body: formData,
    }),

  getMyOffers: () => apiFetch<{ offers: OfferRecord[] }>('/api/offers/my'),
  getIssuedOffers: () => apiFetch<{ offers: OfferRecord[] }>('/api/offers/issued'),
  getOfferDetail: (offerId: string) =>
    apiFetch<{ offer: OfferRecord; companyStatus: string }>(`/api/offers/${offerId}`),

  issueOffer: (formData: FormData) =>
    apiFetch<{ offer: OfferRecord }>('/api/offers', {
      method: 'POST',
      body: formData,
    }),

  reviseOffer: (offerId: string, formData: FormData) =>
    apiFetch<{ offer: OfferRecord }>(`/api/offers/${offerId}/revise`, {
      method: 'POST',
      body: formData,
    }),

  revokeOffer: (offerId: string, reason: string) =>
    apiFetch<{ offer: OfferRecord }>(`/api/offers/${offerId}/revoke`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),

  createShare: (payload: {
    offerId: string;
    recipientEmail: string;
    allowedFields: ShareableField[];
    expiresInDays: number;
  }) =>
    apiFetch<{
      share: {
        id: string;
        offerId: string;
        offerVersion: number;
        recipientEmail: string;
        allowedFields: ShareableField[];
        expiresAt: string;
        revoked: boolean;
        accessCount: number;
        createdAt: string;
      };
      shareToken: string;
      demoRecipientOtp?: string;
      demoNotice?: string;
    }>('/api/shares', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  listSharesForOffer: (offerId: string) =>
    apiFetch<{
      shares: {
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
      }[];
    }>(`/api/shares/offer/${offerId}`),

  revokeShare: (shareId: string) =>
    apiFetch<{ share: { id: string; revoked: boolean } }>(`/api/shares/${shareId}/revoke`, {
      method: 'POST',
    }),

  getShareMeta: (token: string) =>
    apiFetch<{
      requiresRecipientVerification: boolean;
      mode: 'firebase' | 'local-demo';
      expiresAt: string;
      revoked: boolean;
    }>(`/api/shares/meta/${encodeURIComponent(token)}`),

  viewShare: (token: string, body?: { recipientEmail?: string; demoOtp?: string }) =>
    apiFetch<SharedOfferPublicView>(`/api/shares/view/${encodeURIComponent(token)}`, {
      method: 'POST',
      body: JSON.stringify(body || {}),
    }),

  registerCompany: (payload: {
    name: string;
    domain: string;
    registrationEmail: string;
    website: string;
  }) =>
    apiFetch<{ company: Company; message: string }>('/api/companies/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getMyCompany: () =>
    apiFetch<{ company: Company | null; hrMembers: HrMember[]; auditLogs: AuditLogEntry[] }>(
      '/api/companies/my'
    ),

  inviteHr: (payload: { email: string; displayName: string }) =>
    apiFetch<{ hrMember: HrMember }>('/api/companies/hr', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateHrStatus: (uid: string, status: 'ACTIVE' | 'SUSPENDED') =>
    apiFetch<{ hrMember: HrMember }>(`/api/companies/hr/${encodeURIComponent(uid)}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),

  requestColdStartInvite: (payload: {
    companyName: string;
    companyDomain: string;
    hrContactEmail?: string;
    note?: string;
  }) =>
    apiFetch<{ recorded: boolean; message: string }>('/api/companies/invite-request', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getBlacklist: (type?: FraudIndicatorType) =>
    apiFetch<{ entries: Omit<BlacklistEntry, 'sourceReportId' | 'approvedByUid'>[] }>(
      `/api/fraud/blacklist${type ? `?type=${type}` : ''}`
    ),

  submitFraudReport: (payload: {
    indicatorType: FraudIndicatorType;
    rawValue: string;
    companyNameClaimed?: string;
    description: string;
    evidenceSummary: string;
  }) =>
    apiFetch<{ report: FraudReport; message: string }>('/api/fraud/reports', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getMyFraudReports: () => apiFetch<{ reports: FraudReport[] }>('/api/fraud/reports/my'),

  getCompanyFraudReports: () =>
    apiFetch<{
      reports: {
        id: string;
        indicatorType: FraudIndicatorType;
        normalizedValue: string;
        status: string;
        description: string;
        moderationReason?: string;
        companyAppealNote?: string;
        createdAt: string;
      }[];
    }>('/api/fraud/company-reports'),

  appealFraudReport: (reportId: string, appealNote: string) =>
    apiFetch<{ report: FraudReport }>(`/api/fraud/reports/${reportId}/appeal`, {
      method: 'POST',
      body: JSON.stringify({ appealNote }),
    }),

  modListCompanies: (status?: string) =>
    apiFetch<{ companies: Company[] }>(
      `/api/moderator/companies${status ? `?status=${status}` : ''}`
    ),

  modModerateCompany: (
    companyId: string,
    status: 'APPROVED' | 'REJECTED' | 'SUSPENDED',
    reason: string
  ) =>
    apiFetch<{ company: Company }>(`/api/moderator/companies/${companyId}/moderate`, {
      method: 'POST',
      body: JSON.stringify({ status, reason }),
    }),

  modListFraudReports: (status?: string) =>
    apiFetch<{ reports: FraudReport[] }>(
      `/api/moderator/fraud-reports${status ? `?status=${status}` : ''}`
    ),

  modModerateFraudReport: (reportId: string, decision: 'APPROVE' | 'REJECT', reason: string) =>
    apiFetch<{ report: FraudReport }>(`/api/moderator/fraud-reports/${reportId}/moderate`, {
      method: 'POST',
      body: JSON.stringify({ decision, reason }),
    }),

  modReviewBlacklistEntry: (entryId: string, active: boolean, reason: string) =>
    apiFetch<{ entry: BlacklistEntry }>(`/api/moderator/blacklist/${entryId}/review`, {
      method: 'POST',
      body: JSON.stringify({ active, reason }),
    }),

  modListAllBlacklist: () => apiFetch<{ entries: BlacklistEntry[] }>('/api/moderator/blacklist'),

  modListColdStartRequests: () =>
    apiFetch<{ requests: AuditLogEntry[] }>('/api/moderator/cold-start-requests'),

  modPurgeExpiredShares: () =>
    apiFetch<{ purgedCount: number }>('/api/moderator/maintenance/purge-expired-shares', {
      method: 'POST',
    }),

  modAuditLogs: () => apiFetch<{ auditLogs: AuditLogEntry[] }>('/api/moderator/audit-logs'),
};
