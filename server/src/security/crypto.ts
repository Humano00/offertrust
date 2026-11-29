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

export function safeTimingEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}
