import dotenv from 'dotenv';
import path from 'node:path';
import crypto from 'node:crypto';

dotenv.config();

export type OfferTrustMode = 'firebase' | 'local-demo';

const rawMode = (process.env.OFFERTRUST_MODE || '').trim().toLowerCase();
const hasFirebaseCreds = Boolean(
  process.env.GOOGLE_APPLICATION_CREDENTIALS ||
    (process.env.FIREBASE_PROJECT_ID &&
      process.env.FIREBASE_CLIENT_EMAIL &&
      process.env.FIREBASE_PRIVATE_KEY)
);

export const config = {
  port: Number(process.env.PORT || 8080),
  nodeEnv: process.env.NODE_ENV || 'development',
  mode: (rawMode === 'firebase' || (!rawMode && hasFirebaseCreds)
    ? 'firebase'
    : 'local-demo') as OfferTrustMode,
  hasFirebaseCreds,
  hmacSecret:
    process.env.APP_HMAC_SECRET ||
    // Ephemeral per-process fallback only in dev/test if not provided; never hardcode a prod secret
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
  firebase: {
    projectId: process.env.FIREBASE_PROJECT_ID || '',
    clientEmail: process.env.FIREBASE_CLIENT_EMAIL || '',
    privateKey: (process.env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n'),
  },
};
