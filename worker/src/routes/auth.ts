import { Hono, type Context } from 'hono';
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
import { cachePrivate } from '../lib/cache';
import { sendVerificationEmail, sendWelcomeEmail } from '../lib/email';
import { getClientIp, rateLimit } from '../lib/rateLimit';
import type { AppEnv } from '../types/env';

const router = new Hono<AppEnv>();

const VERIFICATION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const encoder = new TextEncoder();

function toHex(bytes: Uint8Array): string {
  let hex = '';
  for (const byte of bytes) {
    hex += byte.toString(16).padStart(2, '0');
  }
  return hex;
}

function generateVerificationToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return toHex(bytes);
}

async function hashVerificationToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(token));
  return toHex(new Uint8Array(digest));
}

const loginSchema = z.object({
  email: z.string().email('Please enter a valid email address').toLowerCase().trim(),
  password: z.string().min(1, 'Password is required'),
});

const registerSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Name must be at least 2 characters')
    .max(80, 'Name must be 80 characters or fewer'),
  email: z.string().email('Please enter a valid email address').toLowerCase().trim(),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password is too long'),
});

const resendSchema = z.object({
  email: z.string().email('Please enter a valid email address').toLowerCase().trim(),
});

const verifySchema = z.object({
  token: z.string().trim().min(32, 'Invalid verification link'),
});

router.use('*', async (c, next) => {
  await next();
  cachePrivate(c);
});

router.post('/login', async (c) => {
  try {
    // Throttle credential guessing: 8 attempts per 15 min per IP.
    const ip = getClientIp(c.req.raw);
    const { allowed, retryAfter } = await rateLimit(c.env, `login:${ip}`, 8, 15 * 60 * 1000);
    if (!allowed) {
      return c.json(
        {
          success: false,
          code: 'RATE_LIMITED',
          retryAfter,
          error: 'Too many sign-in attempts. Please wait a moment and try again.',
        },
        429,
        { 'Retry-After': String(retryAfter) },
      );
    }

    const body = await c.req.json().catch(() => null);
    const validation = loginSchema.safeParse(body);

    if (!validation.success) {
      return c.json(
        {
          success: false,
          code: 'VALIDATION_ERROR',
          error: validation.error.issues[0]?.message ?? 'Invalid input',
        },
        400,
      );
    }

    const { email, password } = validation.data;
    const db = getDb(c.env.DB);

    const rows = await db.select().from(users).where(eq(users.email, email)).limit(1);
    const user = rows[0];

    if (!user) {
      return c.json(
        { success: false, code: 'INVALID_CREDENTIALS', error: 'Invalid email or password' },
        401,
      );
    }

    const isValid = await verifyPassword(password, user.passwordHash);
    if (!isValid) {
      return c.json(
        { success: false, code: 'INVALID_CREDENTIALS', error: 'Invalid email or password' },
        401,
      );
    }

    if (!user.emailVerified) {
      return c.json(
        {
          success: false,
          code: 'EMAIL_NOT_VERIFIED',
          email: user.email,
          error:
            'Please verify your email address before signing in. Check your inbox or request a new verification link.',
        },
        403,
      );
    }

    const token = await createToken(
      { userId: user.id, email: user.email, role: user.role },
      c.env,
    );

    return c.json(
      {
        success: true,
        data: serializeUser(user),
      },
      200,
      { 'Set-Cookie': createTokenCookie(token, c.env) },
    );
  } catch (error) {
    console.error('Login error:', error);
    return c.json({ success: false, code: 'SERVER_ERROR', error: 'Internal server error' }, 500);
  }
});

router.post('/register', async (c) => {
  try {
    // Limit account-creation spam: 5 per hour per IP.
    const ip = getClientIp(c.req.raw);
    const { allowed, retryAfter } = await rateLimit(c.env, `register:${ip}`, 5, 60 * 60 * 1000);
    if (!allowed) {
      return c.json(
        {
          success: false,
          code: 'RATE_LIMITED',
          retryAfter,
          error: 'Too many registration attempts. Please try again later.',
        },
        429,
        { 'Retry-After': String(retryAfter) },
      );
    }

    const body = await c.req.json().catch(() => null);
    const validation = registerSchema.safeParse(body);

    if (!validation.success) {
      return c.json(
        {
          success: false,
          code: 'VALIDATION_ERROR',
          error: validation.error.issues[0]?.message ?? 'Invalid input',
        },
        400,
      );
    }

    const { name, email, password } = validation.data;
    const db = getDb(c.env.DB);

    const existingRows = await db.select().from(users).where(eq(users.email, email)).limit(1);
    const existing = existingRows[0];

    if (existing) {
      if (!existing.emailVerified) {
        return c.json(
          {
            success: false,
            code: 'EMAIL_NOT_VERIFIED',
            email: existing.email,
            error:
              'An account with this email already exists and is waiting for verification. Please check your inbox or resend the verification email.',
          },
          409,
        );
      }
      return c.json(
        {
          success: false,
          code: 'CONFLICT',
          error: 'An account with this email already exists. Try signing in instead.',
        },
        409,
      );
    }

    const passwordHash = await hashPassword(password);
    const rawToken = generateVerificationToken();
    const tokenHash = await hashVerificationToken(rawToken);
    const now = new Date();
    const nowIso = now.toISOString();
    const expiresIso = new Date(now.getTime() + VERIFICATION_TTL_MS).toISOString();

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
        emailVerified: false,
        emailVerifiedAt: null,
        verificationTokenHash: tokenHash,
        verificationExpiresAt: expiresIso,
        createdAt: nowIso,
        updatedAt: nowIso,
      })
      .returning();

    if (!user) {
      return c.json({ success: false, code: 'SERVER_ERROR', error: 'Internal server error' }, 500);
    }

    const mail = await sendVerificationEmail(
      c.env,
      { _id: user.id, name: user.name, email: user.email },
      rawToken,
    );

    return c.json(
      {
        success: true,
        requiresVerification: true,
        emailSent: mail.sent,
        ...(mail.sent ? {} : { emailError: mail.error }),
        message: mail.sent
          ? `Verification link sent to ${user.email}. Please check your inbox to activate your account.`
          : `Account created, but we couldn't send the verification email right now. Please try resending in a moment.`,
        data: serializeUser(user),
      },
      201,
    );
  } catch (error) {
    console.error('Register error:', error);
    return c.json({ success: false, code: 'SERVER_ERROR', error: 'Internal server error' }, 500);
  }
});

async function handleVerifyToken(c: Context<AppEnv>, rawToken: string) {
  const validation = verifySchema.safeParse({ token: rawToken });
  if (!validation.success) {
    return c.json(
      {
        success: false,
        code: 'INVALID_TOKEN',
        error: 'This verification link is invalid. Please request a new one.',
      },
      400,
    );
  }

  const tokenHash = await hashVerificationToken(validation.data.token);
  const db = getDb(c.env.DB);
  const rows = await db
    .select()
    .from(users)
    .where(eq(users.verificationTokenHash, tokenHash))
    .limit(1);
  const user = rows[0];

  if (!user) {
    return c.json(
      {
        success: false,
        code: 'INVALID_TOKEN',
        error: 'This verification link is invalid or has already been used.',
      },
      400,
    );
  }

  if (user.verificationExpiresAt && new Date(user.verificationExpiresAt).getTime() < Date.now()) {
    return c.json(
      {
        success: false,
        code: 'TOKEN_EXPIRED',
        email: user.email,
        error: 'This verification link has expired. Please request a new verification email.',
      },
      410,
    );
  }

  const nowIso = new Date().toISOString();
  const [updated] = await db
    .update(users)
    .set({
      emailVerified: true,
      emailVerifiedAt: nowIso,
      verificationTokenHash: null,
      verificationExpiresAt: null,
      updatedAt: nowIso,
    })
    .where(eq(users.id, user.id))
    .returning();

  const verifiedUser = updated ?? { ...user, emailVerified: true, emailVerifiedAt: nowIso };

  // Non-blocking welcome email after verification succeeds.
  c.executionCtx.waitUntil(
    sendWelcomeEmail(c.env, {
      _id: verifiedUser.id,
      name: verifiedUser.name,
      email: verifiedUser.email,
    }).catch(() => {}),
  );

  const sessionToken = await createToken(
    { userId: verifiedUser.id, email: verifiedUser.email, role: verifiedUser.role },
    c.env,
  );

  return c.json(
    {
      success: true,
      message: 'Your email has been verified! You are now signed in.',
      data: serializeUser(verifiedUser),
    },
    200,
    { 'Set-Cookie': createTokenCookie(sessionToken, c.env) },
  );
}

router.get('/verify-email', async (c) => {
  try {
    const token = c.req.query('token') ?? '';
    return await handleVerifyToken(c, token);
  } catch (error) {
    console.error('Verify email error:', error);
    return c.json({ success: false, code: 'SERVER_ERROR', error: 'Internal server error' }, 500);
  }
});

router.post('/verify-email', async (c) => {
  try {
    const body = (await c.req.json().catch(() => null)) as { token?: string } | null;
    return await handleVerifyToken(c, body?.token ?? '');
  } catch (error) {
    console.error('Verify email error:', error);
    return c.json({ success: false, code: 'SERVER_ERROR', error: 'Internal server error' }, 500);
  }
});

router.post('/resend-verification', async (c) => {
  try {
    const ip = getClientIp(c.req.raw);
    const { allowed, retryAfter } = await rateLimit(
      c.env,
      `resend-verify:${ip}`,
      4,
      15 * 60 * 1000,
    );
    if (!allowed) {
      return c.json(
        {
          success: false,
          code: 'RATE_LIMITED',
          retryAfter,
          error: 'Please wait a moment before requesting another verification email.',
        },
        429,
        { 'Retry-After': String(retryAfter) },
      );
    }

    const body = await c.req.json().catch(() => null);
    const validation = resendSchema.safeParse(body);
    if (!validation.success) {
      return c.json(
        {
          success: false,
          code: 'VALIDATION_ERROR',
          error: validation.error.issues[0]?.message ?? 'Please enter a valid email address',
        },
        400,
      );
    }

    const { email } = validation.data;
    const db = getDb(c.env.DB);
    const rows = await db.select().from(users).where(eq(users.email, email)).limit(1);
    const user = rows[0];

    // Don't enumerate unknown emails, but give clear feedback for verified accounts.
    if (!user) {
      return c.json({
        success: true,
        emailSent: true,
        message: 'If an unverified account exists for that email, a new verification link has been sent.',
      });
    }

    if (user.emailVerified) {
      return c.json({
        success: true,
        alreadyVerified: true,
        message: 'This email address is already verified. You can sign in now.',
      });
    }

    const rawToken = generateVerificationToken();
    const tokenHash = await hashVerificationToken(rawToken);
    const now = new Date();
    const expiresIso = new Date(now.getTime() + VERIFICATION_TTL_MS).toISOString();

    await db
      .update(users)
      .set({
        verificationTokenHash: tokenHash,
        verificationExpiresAt: expiresIso,
        updatedAt: now.toISOString(),
      })
      .where(eq(users.id, user.id));

    const mail = await sendVerificationEmail(
      c.env,
      { _id: user.id, name: user.name, email: user.email },
      rawToken,
    );

    if (!mail.sent) {
      return c.json(
        {
          success: false,
          code: 'EMAIL_SEND_FAILED',
          error:
            'We could not deliver the verification email right now. Please try again shortly or contact support.',
          emailError: mail.error,
        },
        502,
      );
    }

    return c.json({
      success: true,
      emailSent: true,
      message: `A new verification link has been sent to ${user.email}.`,
    });
  } catch (error) {
    console.error('Resend verification error:', error);
    return c.json({ success: false, code: 'SERVER_ERROR', error: 'Internal server error' }, 500);
  }
});

router.post('/logout', (c) => {
  try {
    return c.json(
      { success: true, message: 'Logged out successfully' },
      200,
      { 'Set-Cookie': clearTokenCookie(c.env) },
    );
  } catch (error) {
    console.error('Logout error:', error);
    return c.json({ success: false, code: 'SERVER_ERROR', error: 'Internal server error' }, 500);
  }
});

router.get('/me', async (c) => {
  try {
    const token = getTokenFromRequest(c.req.raw);
    if (!token) {
      return c.json({ success: false, code: 'UNAUTHORIZED', error: 'Not authenticated' }, 401);
    }

    const payload = await verifyToken(token, c.env);
    if (!payload) {
      return c.json({ success: false, code: 'UNAUTHORIZED', error: 'Invalid or expired token' }, 401);
    }

    const db = getDb(c.env.DB);
    const rows = await db.select().from(users).where(eq(users.id, payload.userId)).limit(1);
    const user = rows[0];

    if (!user) {
      return c.json({ success: false, code: 'NOT_FOUND', error: 'User not found' }, 404);
    }

    return c.json({ success: true, data: serializeUser(user) });
  } catch (error) {
    console.error('Get current user error:', error);
    return c.json({ success: false, code: 'SERVER_ERROR', error: 'Internal server error' }, 500);
  }
});

export default router;
