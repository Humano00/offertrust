import type { NextFunction, Request, RequestHandler, Response } from 'express';

export type AsyncRouteHandler<TReq extends Request = Request> = (
  req: TReq,
  res: Response,
  next: NextFunction
) => Promise<void> | void;

export function asyncHandler<TReq extends Request = Request>(
  fn: AsyncRouteHandler<TReq>
): RequestHandler {
  return (req, res, next) => {
    Promise.resolve(fn(req as TReq, res, next)).catch(next);
  };
}
