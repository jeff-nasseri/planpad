import type { NextFunction, Request, RequestHandler, Response } from 'express';

/** An error carrying an HTTP status code; mapped to a JSON body by the error handler. */
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: unknown,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

export const notFound = (what = 'Resource') => new HttpError(404, `${what} not found`);
export const badRequest = (msg: string, details?: unknown) => new HttpError(400, msg, details);
export const unauthorized = (msg = 'Not authenticated') => new HttpError(401, msg);

/** Wrap an async handler so rejected promises reach Express' error middleware. */
export const asyncHandler =
  (fn: (req: Request, res: Response, next: NextFunction) => unknown): RequestHandler =>
  (req, res, next) =>
    Promise.resolve(fn(req, res, next)).catch(next);

/** Parse a route param into a positive integer or throw 400. */
export function intParam(value: string, name = 'id'): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw badRequest(`Invalid ${name}`);
  return n;
}

/**
 * Parse `?limit=&offset=` query params into a clamped page window. `limit` is
 * null when the caller didn't ask for a page (so the route returns everything,
 * keeping older clients working); when present it is clamped to 1..500.
 */
export function pageParams(req: Request): { limit: number | null; offset: number } {
  const raw = req.query.limit;
  const limit =
    raw !== undefined && raw !== '' ? Math.min(500, Math.max(1, Math.floor(Number(raw)) || 1)) : null;
  const offset = Math.max(0, Math.floor(Number(req.query.offset) || 0));
  return { limit, offset };
}
