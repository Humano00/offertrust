import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import multer from 'multer';
import { config } from './config.js';
import {
  FirebaseAuthVerifier,
  LocalDemoAuthVerifier,
  type AuthVerifier,
} from './auth/authProvider.js';
import { createAuthMiddleware } from './middleware/auth.js';
import { createRateLimiters, type RateLimitConfig } from './middleware/rateLimit.js';
import { createAuthRoutes } from './routes/authRoutes.js';
import { createCompanyRoutes } from './routes/companyRoutes.js';
import { createDemoRoutes } from './routes/demoRoutes.js';
import { createFraudRoutes } from './routes/fraudRoutes.js';
import { createModeratorRoutes } from './routes/moderatorRoutes.js';
import { createOfferRoutes } from './routes/offerRoutes.js';
import { createShareRoutes } from './routes/shareRoutes.js';
import { seedDemoDataIfEmpty } from './services/demoSeed.js';
import { GeminiBackendAnalyzer, type AiAnalyzer } from './services/riskDetection.js';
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
  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: false,
    })
  );
  app.use(cors());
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

  // Serve built frontend in production / single-app deployment
  const clientDistDir = path.resolve(process.cwd(), 'client', 'dist');
  if (fs.existsSync(clientDistDir)) {
    app.use(express.static(clientDistDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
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
