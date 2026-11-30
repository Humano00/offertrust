import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import multer from 'multer';
import { assertRuntimeConfig, config } from './config.js';
import {
  FirebaseAuthVerifier,
  LocalDemoAuthVerifier,
  type AuthVerifier,
} from './auth/authProvider.js';
import { createAuthMiddleware } from './middleware/auth.js';
import { createCompressionMiddleware } from './middleware/compression.js';
import { createRateLimiters, type RateLimitConfig } from './middleware/rateLimit.js';
import { createAuthRoutes } from './routes/authRoutes.js';
import { createCompanyRoutes } from './routes/companyRoutes.js';
import { createDemoRoutes } from './routes/demoRoutes.js';
import { createFraudRoutes } from './routes/fraudRoutes.js';
import { createModeratorRoutes } from './routes/moderatorRoutes.js';
import { createOfferRoutes } from './routes/offerRoutes.js';
import { createShareRoutes } from './routes/shareRoutes.js';
import { PdfValidationError } from './security/pdf.js';
import { seedDemoDataIfEmpty } from './services/demoSeed.js';
import { GeminiBackendAnalyzer, type AiAnalyzer } from './services/riskDetection.js';
import { StoreConflictError, StoreNotFoundError } from './store/errors.js';
import { FirestoreDataStore } from './store/firestoreStore.js';
import { SqliteDataStore } from './store/sqliteStore.js';
import type { DataStore } from './store/types.js';

export interface AppDependencies {
  store?: DataStore;
  verifier?: AuthVerifier;
  aiAnalyzer?: AiAnalyzer;
  rateLimits?: RateLimitConfig;
  seedDemo?: boolean;
}

export async function createApp(deps?: AppDependencies) {
  if (!deps?.store && !deps?.verifier) {
    assertRuntimeConfig();
  }

  const store: DataStore =
    deps?.store ??
    (config.mode === 'firebase'
      ? new FirestoreDataStore()
      : new SqliteDataStore(config.sqliteDbPath));

  const verifier: AuthVerifier =
    deps?.verifier ??
    (config.mode === 'firebase'
      ? new FirebaseAuthVerifier()
      : new LocalDemoAuthVerifier(config.hmacSecret));

  await store.init();

  if ((deps?.seedDemo ?? true) && config.mode === 'local-demo') {
    await seedDemoDataIfEmpty(store);
  }

  const aiAnalyzer: AiAnalyzer = deps?.aiAnalyzer ?? new GeminiBackendAnalyzer();
  const authMiddleware = createAuthMiddleware(store, verifier);
  const limiters = createRateLimiters(deps?.rateLimits);

  const app = express();
  app.set('trust proxy', config.trustProxy);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", 'https://apis.google.com', 'https://www.gstatic.com'],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
          connectSrc: [
            "'self'",
            'https://identitytoolkit.googleapis.com',
            'https://securetoken.googleapis.com',
            'https://www.googleapis.com',
          ],
          frameSrc: ["'self'", 'https://*.firebaseapp.com', 'https://accounts.google.com'],
          imgSrc: ["'self'", 'data:', 'https:'],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          frameAncestors: config.frameAncestors,
        },
      },
      xFrameOptions: false,
      crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
    })
  );

  const corsOrigin =
    config.corsOrigins.length > 0
      ? config.corsOrigins
      : config.nodeEnv === 'production'
        ? false
        : [
            'http://localhost:5173',
            'http://localhost:3000',
            'http://localhost:8080',
            'http://127.0.0.1:5173',
            'http://127.0.0.1:3000',
            'http://127.0.0.1:8080',
          ];

  app.use(cors({ origin: corsOrigin }));
  app.use(createCompressionMiddleware());
  app.use(express.json({ limit: '1mb' }));
  app.use('/api', limiters.generalLimiter);

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      mode: config.mode,
      aiConfigured: Boolean(config.geminiApiKey),
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api/auth', createAuthRoutes(store, verifier, authMiddleware));
  app.use('/api/companies', createCompanyRoutes(store, authMiddleware));
  app.use('/api/offers', createOfferRoutes(store, authMiddleware, aiAnalyzer, limiters.verifyLimiter));
  app.use('/api/shares', createShareRoutes(store, authMiddleware, limiters.shareViewLimiter));
  app.use('/api/fraud', createFraudRoutes(store, authMiddleware));
  app.use('/api/moderator', createModeratorRoutes(store, authMiddleware));
  app.use('/api/demo', createDemoRoutes());

  // Unknown /api/* routes return JSON 404 instead of falling through to SPA/HTML
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.', code: 'NOT_FOUND' });
  });

  // Serve built frontend in production / single-app deployment
  const clientDistDir = path.resolve(process.cwd(), 'client', 'dist');
  if (fs.existsSync(clientDistDir)) {
    const hashedAssetRe = /[\\/]assets[\\/].*-[A-Za-z0-9_-]{6,}\.(?:js|css|mjs|woff2?|svg|png|jpg|jpeg|webp)$/i;
    app.use(
      express.static(clientDistDir, {
        etag: true,
        lastModified: true,
        setHeaders: (res, filePath) => {
          if (hashedAssetRe.test(filePath)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else if (
            filePath.endsWith(`${path.sep}index.html`) ||
            filePath.endsWith(`${path.sep}theme-init.js`)
          ) {
            res.setHeader('Cache-Control', 'no-cache, must-revalidate');
          } else {
            res.setHeader('Cache-Control', 'public, max-age=3600');
          }
        },
      })
    );
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.setHeader('Cache-Control', 'no-cache, must-revalidate');
      res.sendFile(path.join(clientDistDir, 'index.html'));
    });
  }

  // Safe API error handler (no stack traces or secrets exposed)
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        res.status(413).json({
          error: 'PDF exceeds maximum allowed size of 5 MB.',
          code: 'FILE_TOO_LARGE',
        });
        return;
      }
      res.status(400).json({ error: 'File upload error.', code: 'UPLOAD_ERROR' });
      return;
    }

    if (err instanceof PdfValidationError) {
      res.status(err.statusCode).json({ error: err.message, code: err.code });
      return;
    }
    if (err instanceof StoreNotFoundError) {
      res.status(err.statusCode).json({ error: err.message, code: err.code });
      return;
    }
    if (err instanceof StoreConflictError) {
      const status = err.code === 'FORBIDDEN' ? 403 : err.statusCode;
      res.status(status).json({ error: err.message, code: err.code });
      return;
    }

    const message =
      config.nodeEnv === 'production'
        ? 'An unexpected internal error occurred.'
        : err instanceof Error
          ? err.message
          : 'Unexpected error';
    res.status(500).json({ error: message, code: 'INTERNAL_ERROR' });
  });

  return { app, store, verifier };
}
