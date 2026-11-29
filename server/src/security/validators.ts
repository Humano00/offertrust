import { z } from 'zod';
import type { FraudIndicatorType, ShareableField } from '../../../shared/types.js';

/**
 * Public/free email providers that MUST NOT qualify as corporate domains.
 */
export const PUBLIC_EMAIL_PROVIDERS = new Set([
  'gmail.com',
  'googlemail.com',
  'yahoo.com',
  'yahoo.co.in',
  'yahoo.co.uk',
  'ymail.com',
  'rocketmail.com',
  'outlook.com',
  'outlook.in',
  'hotmail.com',
  'hotmail.co.uk',
  'live.com',
  'live.co.uk',
  'msn.com',
  'icloud.com',
  'me.com',
  'mac.com',
  'aol.com',
  'proton.me',
  'protonmail.com',
  'tuta.com',
  'tutanota.com',
  'zoho.com',
  'zohomail.com',
  'yandex.com',
  'mail.com',
  'mail.ru',
  'gmx.com',
  'gmx.net',
  'gmx.de',
  'web.de',
  'rediffmail.com',
  'fastmail.com',
  'hey.com',
  'pm.me',
  'duck.com',
  'qq.com',
  '163.com',
  'mailinator.com',
  'guerrillamail.com',
  'temp-mail.org',
  '10minutemail.com',
  'yopmail.com',
]);

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function extractEmailDomain(email: string): string {
  const normalized = normalizeEmail(email);
  const atIdx = normalized.lastIndexOf('@');
  if (atIdx < 1 || atIdx === normalized.length - 1) return '';
  return normalized.slice(atIdx + 1);
}

export function normalizeDomain(input: string): string {
  let d = input.trim().toLowerCase();
  d = d.replace(/^https?:\/\//, '');
  d = d.split('/')[0] || '';
  d = d.split(':')[0] || '';
  d = d.replace(/^www\./, '');
  d = d.replace(/\.+$/, '');
  return d;
}

export function expandDomainHierarchy(domain: string): string[] {
  const norm = normalizeDomain(domain);
  if (!norm || !norm.includes('.')) return [];
  const parts = norm.split('.').filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i <= parts.length - 2; i++) {
    out.push(parts.slice(i).join('.'));
  }
  return out;
}

export function parsePaginationQuery(query: Record<string, unknown>): {
  limit: number;
  offset: number;
} {
  const rawLimit = Number(query.limit);
  const rawOffset = Number(query.offset);
  const limit =
    Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(Math.floor(rawLimit), 200) : 100;
  const offset =
    Number.isFinite(rawOffset) && rawOffset >= 0 ? Math.floor(rawOffset) : 0;
  return { limit, offset };
}

export function normalizePhone(input: string): string {
  const trimmed = input.trim();
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  return hasPlus ? `+${digits}` : digits;
}

export function normalizeFraudIndicator(type: FraudIndicatorType, raw: string): string {
  switch (type) {
    case 'EMAIL':
      return normalizeEmail(raw);
    case 'DOMAIN':
      return normalizeDomain(raw);
    case 'PHONE':
      return normalizePhone(raw);
    default:
      return raw.trim().toLowerCase();
  }
}

export function isCorporateDomainValid(domain: string, email: string): {
  valid: boolean;
  reason?: string;
  normalizedDomain: string;
  emailDomain: string;
} {
  const normalizedDomain = normalizeDomain(domain);
  const emailDomain = extractEmailDomain(email);

  if (!normalizedDomain || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(normalizedDomain)) {
    return {
      valid: false,
      reason: 'Invalid corporate domain format.',
      normalizedDomain,
      emailDomain,
    };
  }

  if (PUBLIC_EMAIL_PROVIDERS.has(normalizedDomain) || PUBLIC_EMAIL_PROVIDERS.has(emailDomain)) {
    return {
      valid: false,
      reason: 'Public or free email providers cannot be registered as corporate domains.',
      normalizedDomain,
      emailDomain,
    };
  }

  if (emailDomain !== normalizedDomain && !emailDomain.endsWith(`.${normalizedDomain}`)) {
    return {
      valid: false,
      reason: 'Registration email domain must match the corporate domain.',
      normalizedDomain,
      emailDomain,
    };
  }

  return { valid: true, normalizedDomain, emailDomain };
}

export const ALLOWED_SHARE_FIELDS: ShareableField[] = [
  'company',
  'role',
  'baseSalary',
  'bonus',
  'ctc',
  'joiningDate',
];

export const CompanyRegistrationSchema = z.object({
  name: z.string().trim().min(2).max(120),
  domain: z.string().trim().min(3).max(120),
  registrationEmail: z.string().trim().email().max(180),
  website: z.string().trim().url().max(240),
});

export const HrInviteSchema = z.object({
  email: z.string().trim().email().max(180),
  displayName: z.string().trim().min(2).max(100),
});

export function isValidIsoCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [yStr, mStr, dStr] = value.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

const IsoCalendarDateSchema = z
  .string()
  .trim()
  .refine(isValidIsoCalendarDate, 'Date must be a valid calendar date (YYYY-MM-DD).');

export const OfferIssueBaseSchema = z.object({
  offerReference: z
    .string()
    .trim()
    .min(3)
    .max(64)
    .regex(/^[A-Za-z0-9._-]+$/, 'Offer reference may contain letters, numbers, dots, underscores, and hyphens only.'),
  candidateName: z.string().trim().min(2).max(120),
  candidateEmail: z.string().trim().email().max(180),
  roleTitle: z.string().trim().min(2).max(120),
  baseSalary: z.coerce.number().finite().nonnegative().max(100_000_000),
  bonus: z.coerce.number().finite().nonnegative().max(100_000_000),
  ctc: z.coerce.number().finite().positive().max(200_000_000),
  currency: z.string().trim().min(3).max(6).default('USD'),
  joiningDate: IsoCalendarDateSchema,
  issuanceDate: IsoCalendarDateSchema,
  expiryDate: IsoCalendarDateSchema,
  revisionReason: z.string().trim().max(300).optional(),
});

export const OfferIssueSchema = OfferIssueBaseSchema.refine((d) => d.ctc >= d.baseSalary, {
  message: 'Total CTC cannot be less than base salary.',
  path: ['ctc'],
});

export function validateOfferDates(issuanceDate: string, expiryDate: string): string | null {
  if (expiryDate < issuanceDate) {
    return 'Expiry date cannot be earlier than issuance date.';
  }
  return null;
}

export const CreateShareSchema = z.object({
  offerId: z.string().trim().min(1).max(120),
  recipientEmail: z.string().trim().email().max(180),
  allowedFields: z
    .array(z.enum(['company', 'role', 'baseSalary', 'bonus', 'ctc', 'joiningDate']))
    .min(1)
    .max(6),
  expiresInDays: z.coerce.number().int().min(1).max(90).default(7),
});

export const FraudReportSchema = z.object({
  indicatorType: z.enum(['EMAIL', 'DOMAIN', 'PHONE']),
  rawValue: z.string().trim().min(3).max(180),
  companyNameClaimed: z.string().trim().max(120).optional(),
  description: z.string().trim().min(10).max(2000),
  evidenceSummary: z.string().trim().min(5).max(2000),
});

export const ModerationDecisionSchema = z.object({
  decision: z.enum(['APPROVE', 'REJECT']),
  reason: z.string().trim().min(5).max(500),
});

/**
 * Redacts PII (emails, phones, national IDs, addresses, and labeled candidate names)
 * before sending untrusted PDF text or signal summaries to Gemini.
 */
export function redactPiiForAi(text: string, knownCandidateName?: string): string {
  let out = text
    // Redact emails (local-part masked, keep domain context for scam explanations)
    .replace(/\b([A-Za-z0-9._%+-]+)@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g, '[REDACTED_USER]@$2')
    // Redact phone-like numbers (8+ digits)
    .replace(/(?:\+?\d[\d\s\-().]{7,}\d)/g, '[REDACTED_PHONE]')
    // Redact SSN / Aadhaar / PAN / national ID sequences
    .replace(/\b\d{3}-\d{2}-\d{4}\b/g, '[REDACTED_ID]')
    .replace(/\b[A-Z]{5}\d{4}[A-Z]\b/g, '[REDACTED_ID]')
    .replace(/\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g, '[REDACTED_ID]')
    // Redact labeled candidate salutation / name / address fields
    .replace(/\b(Dear|Candidate Name|Name|Address)\s*:\s*[^\n,;]{2,80}/gi, '$1: [REDACTED_PII]')
    .replace(/\bDear\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,3})\s*,/g, 'Dear [REDACTED_CANDIDATE],');

  if (knownCandidateName && knownCandidateName.trim().length >= 3) {
    const escaped = knownCandidateName.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(escaped, 'gi'), '[REDACTED_CANDIDATE]');
  }

  return out.slice(0, 6000);
}
