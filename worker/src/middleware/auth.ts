import type { MiddlewareHandler } from 'hono';
import { getTokenFromRequest, verifyToken } from '../lib/auth';
import type { AppEnv } from '../types/env';

/**
 * Attaches the caller to the context when a valid session cookie is present and
 * never blocks the request — public routes use it to give admins a wider view.
 */
export const optionalAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  const token = getTokenFromRequest(c.req.raw);
  const user = token ? await verifyToken(token, c.env) : null;
  c.set('user', user);
  await next();
};

/** Rejects anonymous callers with the same status/messages as the Next.js API. */
export const requireAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  const token = getTokenFromRequest(c.req.raw);
  if (!token) {
    return c.json({ success: false, error: 'Not authenticated' }, 401);
  }

  const user = await verifyToken(token, c.env);
  if (!user) {
    return c.json({ success: false, error: 'Invalid or expired token' }, 401);
  }

  c.set('user', user);
  await next();
};

/** Authenticated AND an administrator. */
export const requireAdmin: MiddlewareHandler<AppEnv> = async (c, next) => {
  const token = getTokenFromRequest(c.req.raw);
  if (!token) {
    return c.json({ success: false, error: 'Not authenticated' }, 401);
  }

  const user = await verifyToken(token, c.env);
  if (!user) {
    return c.json({ success: false, error: 'Invalid or expired token' }, 401);
  }
  if (user.role !== 'admin') {
    return c.json({ success: false, error: 'Admin access required' }, 403);
  }

  c.set('user', user);
  await next();
};
