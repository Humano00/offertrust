import dotenv from 'dotenv';
import path from 'node:path';
import crypto from 'node:crypto';

dotenv.config();

export type OfferTrustMode = 'firebase' | 'local-demo';

const PLACEHOLDER_HMAC_SECRET = 'replace-with-strong-32-byte-random-secret';
const rawMode = (process.env.OFFERTRUST_MODE || '').trim().toLowerCase();
const hasFirebaseCreds = Boolean(
  process.env.GOOGLE_APPLICATION_CREDENTIALS ||
    (process.env.FIREBASE_PROJECT_ID &&
      process.env.FIREBASE_CLIENT_EMAIL &&
      process.env.FIREBASE_PRIVATE_KEY)
);

function parseTrustProxy(raw: string | undefined, nodeEnv: string): boolean | number {
  if (raw === undefined || raw.trim() === '') {
    return nodeEnv === 'production' ? 1 : false;
  }
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'true') return true;
  if (normalized === 'false') return false;
  const num = Number(normalized);
  return Number.isFinite(num) && num >= 0 ? num : false;
}

const nodeEnv = process.env.NODE_ENV || 'development';
const mode: OfferTrustMode =
  rawMode === 'firebase'
    ? 'firebase'
    : rawMode === 'local-demo'
      ? 'local-demo'
      : hasFirebaseCreds
        ? 'firebase'
        : 'local-demo';

const DEFAULT_FRAME_ANCESTORS = [
  "'self'",
  'https://aistudio.google.com',
  'https://*.google.com',
  'https://*.ai.studio',
  'https://*.usercontent.goog',
];

function parseFrameAncestors(raw: string | undefined): string[] {
  if (!raw || !raw.trim()) return DEFAULT_FRAME_ANCESTORS;
  const parsed = raw.trim().split(/[\s,]+/).filter(Boolean);
  return parsed.length > 0 ? parsed : DEFAULT_FRAME_ANCESTORS;
}

export const config = {
  port: Number(process.env.PORT || 3000),
  nodeEnv,
  rawMode,
  mode,
  hasFirebaseCreds,
  allowDemoInProduction: process.env.ALLOW_DEMO_IN_PRODUCTION === 'true',
  corsOrigins: (process.env.CORS_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  frameAncestors: parseFrameAncestors(process.env.FRAME_ANCESTORS),
  trustProxy: parseTrustProxy(process.env.TRUST_PROXY, nodeEnv),
  hmacSecret:
    process.env.APP_HMAC_SECRET ||
    // Ephemeral per-process fallback only in dev/test if not provided; rejected in production
    crypto.randomBytes(32).toString('hex'),
  moderatorAllowlist: new Set(
    (process.env.MODERATOR_EMAIL_ALLOWLIST || 'moderator@offertrust.demo')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  ),
  geminiApiKey: (process.env.GEMINI_API_KEY || '').trim(),
  geminiModel: (process.env.GEMINI_MODEL || 'gemini-2.5-flash').trim(),
  sqliteDbPath:
    process.env.SQLITE_DB_PATH ||
    path.resolve(process.cwd(), 'data', 'offertrust.sqlite'),
  maxPdfBytes: 5 * 1024 * 1024, // 5 MB
  maxPdfPages: 10,
  pdfParseTimeoutMs: 5000,
  aiTimeoutMs: Number(process.env.AI_TIMEOUT_MS || 8000),
  firebase: {
    projectId: process.env.FIREBASE_PROJECT_ID || '',
    clientEmail: process.env.FIREBASE_CLIENT_EMAIL || '',
    privateKey: (process.env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n'),
  },
};

/**
 * Validates fail-closed production invariants so OfferTrust never silently boots
 * into passwordless demo auth or uses weak/ephemeral secrets in production.
 */
export function assertRuntimeConfig(): void {
  if (config.mode === 'firebase' && !config.hasFirebaseCreds) {
    throw new Error(
      'OFFERTRUST_MODE=firebase is active, but Firebase Admin credentials are missing.'
    );
  }

  if (config.nodeEnv === 'production') {
    if (config.mode === 'local-demo' && !(config.rawMode === 'local-demo' && config.allowDemoInProduction)) {
      throw new Error(
        'Refusing to boot in local-demo mode when NODE_ENV=production. Configure Firebase credentials (OFFERTRUST_MODE=firebase) or explicitly set both OFFERTRUST_MODE=local-demo and ALLOW_DEMO_IN_PRODUCTION=true for sandbox evaluation.'
      );
    }

    const rawSecret = (process.env.APP_HMAC_SECRET || '').trim();
    if (!rawSecret || rawSecret === PLACEHOLDER_HMAC_SECRET || rawSecret.length < 32) {
      throw new Error(
        'APP_HMAC_SECRET must be explicitly set to a strong >=32-character secret in production.'
      );
    }
  }
}
