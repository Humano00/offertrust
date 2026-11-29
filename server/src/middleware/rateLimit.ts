import rateLimit from 'express-rate-limit';

export interface RateLimitConfig {
  verifyMaxPerWindow?: number;
  shareViewMaxPerWindow?: number;
  generalMaxPerWindow?: number;
  windowMs?: number;
}

export function createRateLimiters(opts?: RateLimitConfig) {
  const windowMs = opts?.windowMs ?? 60 * 1000; // 1 minute default

  const verifyLimiter = rateLimit({
    windowMs,
    max: opts?.verifyMaxPerWindow ?? 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: 'Too many verification requests. Please wait a moment before trying again.',
      code: 'RATE_LIMITED',
    },
  });

  const shareViewLimiter = rateLimit({
    windowMs,
    max: opts?.shareViewMaxPerWindow ?? 40,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: 'Too many share access attempts. Please slow down.',
      code: 'RATE_LIMITED',
    },
  });

  const generalLimiter = rateLimit({
    windowMs,
    max: opts?.generalMaxPerWindow ?? 150,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: 'Too many requests from this client.',
      code: 'RATE_LIMITED',
    },
  });

  return { verifyLimiter, shareViewLimiter, generalLimiter };
}
