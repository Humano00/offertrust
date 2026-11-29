import crypto from 'node:crypto';
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { config } from '../config.js';
import { safeTimingEqual } from '../security/crypto.js';

export interface VerifiedIdentity {
  uid: string;
  email: string;
  emailVerified: boolean;
  displayName?: string;
}

export interface AuthVerifier {
  verifyToken(token: string): Promise<VerifiedIdentity>;
  issueDemoToken?(identity: VerifiedIdentity): string;
  deleteUser?(uid: string): Promise<void>;
}

export class AuthVerificationError extends Error {
  public readonly statusCode = 401;
  constructor(message = 'Invalid or expired authentication token.') {
    super(message);
    this.name = 'AuthVerificationError';
  }
}

export class FirebaseAuthVerifier implements AuthVerifier {
  constructor() {
    if (getApps().length === 0) {
      if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
        initializeApp();
      } else {
        initializeApp({
          credential: cert({
            projectId: config.firebase.projectId,
            clientEmail: config.firebase.clientEmail,
            privateKey: config.firebase.privateKey,
          }),
        });
      }
    }
  }

  async verifyToken(token: string): Promise<VerifiedIdentity> {
    try {
      const decoded = await getAuth().verifyIdToken(token, true);
      if (!decoded.email) {
        throw new AuthVerificationError('Authenticated account has no email.');
      }
      return {
        uid: decoded.uid,
        email: decoded.email.toLowerCase(),
        emailVerified: Boolean(decoded.email_verified),
        displayName: typeof decoded.name === 'string' ? decoded.name : undefined,
      };
    } catch (err) {
      if (err instanceof AuthVerificationError) throw err;
      throw new AuthVerificationError('Firebase token verification failed.');
    }
  }

  async deleteUser(uid: string): Promise<void> {
    try {
      await getAuth().deleteUser(uid);
    } catch (err: unknown) {
      const code =
        typeof err === 'object' && err && 'code' in err ? String((err as { code: string }).code) : '';
      if (code === 'auth/user-not-found') return;
      throw err;
    }
  }
}

/**
 * Local-demo HMAC-SHA256 signed token verifier used ONLY when Firebase credentials are unavailable.
 * Tokens carry only uid/email/exp — NEVER trustable role or companyId claims.
 */
export class LocalDemoAuthVerifier implements AuthVerifier {
  private readonly secret: string;

  constructor(secret: string) {
    this.secret = secret;
  }

  issueDemoToken(identity: VerifiedIdentity, ttlSeconds = 86400): string {
    const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'DEMO' })).toString('base64url');
    const payload = Buffer.from(
      JSON.stringify({
        uid: identity.uid,
        email: identity.email.toLowerCase(),
        emailVerified: identity.emailVerified,
        displayName: identity.displayName || identity.email.split('@')[0],
        exp: Math.floor(Date.now() / 1000) + ttlSeconds,
      })
    ).toString('base64url');
    const sig = crypto
      .createHmac('sha256', this.secret)
      .update(`${header}.${payload}`)
      .digest('base64url');
    return `${header}.${payload}.${sig}`;
  }

  async verifyToken(token: string): Promise<VerifiedIdentity> {
    const parts = token.split('.');
    if (parts.length !== 3) {
      throw new AuthVerificationError('Malformed authentication token.');
    }
    const [header, payload, sig] = parts;
    const expectedSig = crypto
      .createHmac('sha256', this.secret)
      .update(`${header}.${payload}`)
      .digest('base64url');

    if (!safeTimingEqual(sig, expectedSig)) {
      throw new AuthVerificationError('Invalid authentication signature.');
    }

    let parsed: {
      uid?: string;
      email?: string;
      emailVerified?: boolean;
      displayName?: string;
      exp?: number;
    };
    try {
      parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    } catch {
      throw new AuthVerificationError('Corrupted authentication payload.');
    }

    if (!parsed.uid || !parsed.email || !parsed.exp) {
      throw new AuthVerificationError('Incomplete authentication token.');
    }
    if (parsed.exp < Math.floor(Date.now() / 1000)) {
      throw new AuthVerificationError('Authentication token expired.');
    }

    return {
      uid: parsed.uid,
      email: parsed.email.toLowerCase(),
      emailVerified: Boolean(parsed.emailVerified),
      displayName: parsed.displayName,
    };
  }
}
