import crypto from 'node:crypto';

export function sha256Buffer(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

export function sha256String(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

/**
 * Generates an unpredictable share token with 256 bits of entropy (well above 128-bit minimum).
 */
export function generateShareToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function generateId(prefix = ''): string {
  const id = crypto.randomUUID();
  return prefix ? `${prefix}_${id}` : id;
}

export function generateDemoOtp(): string {
  return String(crypto.randomInt(100000, 999999));
}

export function computeRecordHmac(secret: string, fields: Record<string, unknown>): string {
  const sortedKeys = Object.keys(fields).sort();
  const canonical = sortedKeys
    .map((k) => `${k}:${JSON.stringify(fields[k] ?? null)}`)
    .join('|');
  return crypto.createHmac('sha256', secret).update(canonical, 'utf8').digest('hex');
}

export function verifyRecordHmac(
  secret: string,
  fields: Record<string, unknown>,
  expectedHex: string | undefined
): boolean {
  if (!expectedHex) return false;
  const computed = computeRecordHmac(secret, fields);
  const a = Buffer.from(computed, 'hex');
  const b = Buffer.from(expectedHex, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function buildCompanyHmacFields(company: {
  id: string;
  domain: string;
  status: string;
  adminUid: string;
}): Record<string, unknown> {
  return {
    type: 'COMPANY_V1',
    id: company.id,
    domain: company.domain.toLowerCase(),
    status: company.status,
    adminUid: company.adminUid,
  };
}

function buildOfferHmacFields(offer: {
  id: string;
  companyId: string;
  offerReference: string;
  candidateEmailNormalized: string;
  currentVersion: number;
  currentPdfSha256: string;
  status: string;
  issuanceDate: string;
  expiryDate: string;
}): Record<string, unknown> {
  return {
    type: 'OFFER_V1',
    id: offer.id,
    companyId: offer.companyId,
    offerReference: offer.offerReference,
    candidateEmailNormalized: offer.candidateEmailNormalized,
    currentVersion: offer.currentVersion,
    currentPdfSha256: offer.currentPdfSha256,
    status: offer.status,
    issuanceDate: offer.issuanceDate,
    expiryDate: offer.expiryDate,
  };
}

export function computeCompanyHmac(
  secret: string,
  company: { id: string; domain: string; status: string; adminUid: string }
): string {
  return computeRecordHmac(secret, buildCompanyHmacFields(company));
}

export function verifyCompanyHmac(
  secret: string,
  company: { id: string; domain: string; status: string; adminUid: string; integrityHmac?: string },
  expectedHex = company.integrityHmac
): boolean {
  return verifyRecordHmac(secret, buildCompanyHmacFields(company), expectedHex);
}

export function computeOfferHmac(
  secret: string,
  offer: {
    id: string;
    companyId: string;
    offerReference: string;
    candidateEmailNormalized: string;
    currentVersion: number;
    currentPdfSha256: string;
    status: string;
    issuanceDate: string;
    expiryDate: string;
  }
): string {
  return computeRecordHmac(secret, buildOfferHmacFields(offer));
}

export function verifyOfferHmac(
  secret: string,
  offer: {
    id: string;
    companyId: string;
    offerReference: string;
    candidateEmailNormalized: string;
    currentVersion: number;
    currentPdfSha256: string;
    status: string;
    issuanceDate: string;
    expiryDate: string;
    integrityHmac?: string;
  },
  expectedHex = offer.integrityHmac
): boolean {
  return verifyRecordHmac(secret, buildOfferHmacFields(offer), expectedHex);
}

export function safeTimingEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}
