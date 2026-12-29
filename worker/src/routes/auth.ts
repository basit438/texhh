import { Hono } from 'hono';
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { generateId, getDb, serializeUser } from '../db';
import { users } from '../db/schema';
import {
  clearTokenCookie,
  createToken,
  createTokenCookie,
  getTokenFromRequest,
  hashPassword,
  verifyPassword,
  verifyToken,
} from '../lib/auth';
import { sendWelcomeEmail } from '../lib/email';
import { getClientIp, rateLimit } from '../lib/rateLimit';
import type { AppEnv } from '../types/env';

const router = new Hono<AppEnv>();

const loginSchema = z.object({
  email: z.string().email('Invalid email address').toLowerCase().trim(),
  password: z.string().min(1, 'Password is required'),
});

const registerSchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters').trim(),
  email: z.string().email('Invalid email address').toLowerCase().trim(),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password is too long'),
});

router.post('/login', async (c) => {
  try {
    // Throttle credential guessing: 8 attempts per 15 min per IP.
    const ip = getClientIp(c.req.raw);
    const { allowed, retryAfter } = await rateLimit(c.env, `login:${ip}`, 8, 15 * 60 * 1000);
    if (!allowed) {
      return c.json(
        { success: false, error: 'Too many attempts. Please try again later.' },
        429,
        { 'Retry-After': String(retryAfter) }
      );
    }

    const body = await c.req.json().catch(() => null);
    const validation = loginSchema.safeParse(body);

    if (!validation.success) {
      return c.json(
        { success: false, error: validation.error.issues[0]?.message ?? 'Invalid input' },
        400
      );
    }

    const { email, password } = validation.data;
    const db = getDb(c.env.DB);

    const rows = await db.select().from(users).where(eq(users.email, email)).limit(1);
    const user = rows[0];

    if (!user) {
      return c.json({ success: false, error: 'Invalid email or password' }, 401);
    }

    const isValid = await verifyPassword(password, user.passwordHash);
    if (!isValid) {
      return c.json({ success: false, error: 'Invalid email or password' }, 401);
    }

    const token = await createToken(
      { userId: user.id, email: user.email, role: user.role },
      c.env
    );

    return c.json(
      {
        success: true,
        data: {
          _id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
        },
      },
      200,
      { 'Set-Cookie': createTokenCookie(token, c.env) }
    );
  } catch (error) {
    console.error('Login error:', error);
    return c.json({ success: false, error: 'Internal server error' }, 500);
  }
});

router.post('/register', async (c) => {
  try {
    // Limit account-creation spam: 5 per hour per IP.
    const ip = getClientIp(c.req.raw);
    const { allowed, retryAfter } = await rateLimit(c.env, `register:${ip}`, 5, 60 * 60 * 1000);
    if (!allowed) {
      return c.json(
        { success: false, error: 'Too many attempts. Please try again later.' },
        429,
        { 'Retry-After': String(retryAfter) }
      );
    }

    const body = await c.req.json().catch(() => null);
    const validation = registerSchema.safeParse(body);

    if (!validation.success) {
      return c.json(
        { success: false, error: validation.error.issues[0]?.message ?? 'Invalid input' },
        400
      );
    }

    const { name, email, password } = validation.data;
    const db = getDb(c.env.DB);

    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);
    if (existing.length > 0) {
      return c.json({ success: false, error: 'User with this email already exists' }, 409);
    }

    const passwordHash = await hashPassword(password);
    const now = new Date().toISOString();

    const [user] = await db
      .insert(users)
      .values({
        id: generateId(),
        name,
        email,
        passwordHash,
        role: 'customer',
        phone: null,
        addresses: [],
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    if (!user) {
      return c.json({ success: false, error: 'Internal server error' }, 500);
    }

    // Email is transactional but never allowed to prevent account creation.
    await sendWelcomeEmail(c.env, { _id: user.id, name: user.name, email: user.email });

    const token = await createToken(
      { userId: user.id, email: user.email, role: user.role },
      c.env
    );

    return c.json(
      {
        success: true,
        data: {
          _id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
        },
      },
      201,
      { 'Set-Cookie': createTokenCookie(token, c.env) }
    );
  } catch (error) {
    console.error('Register error:', error);
    return c.json({ success: false, error: 'Internal server error' }, 500);
  }
});

router.post('/logout', (c) => {
  try {
    return c.json(
      { success: true, message: 'Logged out successfully' },
      200,
      { 'Set-Cookie': clearTokenCookie(c.env) }
    );
  } catch (error) {
    console.error('Logout error:', error);
    return c.json({ success: false, error: 'Internal server error' }, 500);
  }
});

router.get('/me', async (c) => {
  try {
    const token = getTokenFromRequest(c.req.raw);
    if (!token) {
      return c.json({ success: false, error: 'Not authenticated' }, 401);
    }

    const payload = await verifyToken(token, c.env);
    if (!payload) {
      return c.json({ success: false, error: 'Invalid or expired token' }, 401);
    }

    const db = getDb(c.env.DB);
    const rows = await db.select().from(users).where(eq(users.id, payload.userId)).limit(1);
    const user = rows[0];

    if (!user) {
      return c.json({ success: false, error: 'User not found' }, 404);
    }

    return c.json({ success: true, data: serializeUser(user) });
  } catch (error) {
    console.error('Get current user error:', error);
    return c.json({ success: false, error: 'Internal server error' }, 500);
  }
});

export default router;
