import type { NextFunction, Request, Response } from 'express';

export function setNoStoreHeaders(res: Response): void {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
}

export function noStoreMiddleware(_req: Request, res: Response, next: NextFunction): void {
  setNoStoreHeaders(res);
  next();
}
