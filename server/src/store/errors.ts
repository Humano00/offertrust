import type { ListPaginationOptions } from './types.js';

export const DEFAULT_LIST_LIMIT = 100;
export const MAX_LIST_LIMIT = 200;

export function resolveListPagination(
  pagination?: ListPaginationOptions,
  maxLimit = MAX_LIST_LIMIT
): { limit: number; offset: number } {
  const rawLimit =
    typeof pagination?.limit === 'number' && Number.isFinite(pagination.limit)
      ? Math.trunc(pagination.limit)
      : DEFAULT_LIST_LIMIT;
  const rawOffset =
    typeof pagination?.offset === 'number' && Number.isFinite(pagination.offset)
      ? Math.trunc(pagination.offset)
      : 0;
  return {
    limit: Math.max(1, Math.min(rawLimit, maxLimit)),
    offset: Math.max(0, rawOffset),
  };
}

export class StoreConflictError extends Error {
  public readonly statusCode = 409;
  public readonly code: string;

  constructor(message: string, code = 'CONFLICT') {
    super(message);
    this.name = 'StoreConflictError';
    this.code = code;
  }
}

export class StoreNotFoundError extends Error {
  public readonly statusCode = 404;
  public readonly code = 'NOT_FOUND';

  constructor(message: string) {
    super(message);
    this.name = 'StoreNotFoundError';
  }
}
