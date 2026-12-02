import type { Request, RequestHandler, Response } from 'express';

import { HttpError } from './http-error.ts';

export interface AuthOptions {
  /** Verifies the request's session token, e.g. Clerk's `clerkMiddleware()`. */
  verifySession?: RequestHandler;
  /** The signed-in user's id, or undefined when the request has no valid session. */
  getUserId: (req: Request) => string | null | undefined;
}

/**
 * Rejects requests without a signed-in user with 401 and remembers the user's id for
 * the routes after it. Read the id with `signedInUserId(res)`.
 */
export function requireSignIn({
  verifySession,
  getUserId,
}: AuthOptions): RequestHandler[] {
  const check: RequestHandler = (req, res, next) => {
    const userId = getUserId(req);
    if (!userId) {
      throw new HttpError(401, 'Sign in to continue.');
    }
    res.locals.userId = userId;
    next();
  };
  return verifySession ? [verifySession, check] : [check];
}

/** The id of the user `requireSignIn` let through. */
export function signedInUserId(res: Response): string {
  const userId: unknown = res.locals.userId;
  if (typeof userId !== 'string') {
    throw new Error('requireSignIn must run before this route.');
  }
  return userId;
}
