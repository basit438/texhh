import bcrypt from 'bcryptjs';
import { SignJWT, jwtVerify } from 'jose';
import type { Env, JWTPayload } from '../types/env';

export type { JWTPayload };

export const TOKEN_NAME = 'techchasers_token';
export const TOKEN_MAX_AGE = 60 * 60 * 24 * 7; // 7 days

const PBKDF2_ITERATIONS = 100_000;
const PBKDF2_KEY_LENGTH = 32; // bytes, SHA-256 output
const PBKDF2_PREFIX = 'pbkdf2';

const encoder = new TextEncoder();

// The old Node deployment refused to start on a missing or well-known placeholder
// secret. A worker cannot fail at import time, so every token operation validates
// the binding instead — same protection, per request.
const WEAK_SECRETS = [
  'techhh-super-secret-jwt-key-2024-change-in-production',
  'techchasers-super-secret-jwt-key-2024-change-in-production',
  'your-secret-key',
  'secret',
];

const secretKeys = new Map<string, Uint8Array>();

function getJwtSecret(env: Env): Uint8Array {
  const secret = env.JWT_SECRET;
  if (!secret) {
    throw new Error('JWT_SECRET is not set. Define a strong random value in the environment.');
  }
  if (secret.length < 32 || WEAK_SECRETS.includes(secret)) {
    throw new Error(
      'JWT_SECRET is weak or a known default. Set a strong random value (e.g. `openssl rand -base64 48`).',
    );
  }

  let key = secretKeys.get(secret);
  if (!key) {
    key = encoder.encode(secret);
    secretKeys.set(secret, key);
  }
  return key;
}

function toHex(bytes: Uint8Array): string {
  let hex = '';
  for (const byte of bytes) {
    hex += byte.toString(16).padStart(2, '0');
  }
  return hex;
}

function fromHex(hex: string): Uint8Array | null {
  if (hex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hex)) return null;

  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

/** Length-independent comparison so a wrong hash cannot be timed byte by byte. */
function timingSafeEqualHex(a: string, b: string): boolean {
  const left = fromHex(a);
  const right = fromHex(b);
  if (!left || !right || left.length !== right.length) return false;

  let diff = 0;
  for (let i = 0; i < left.length; i += 1) {
    diff |= (left[i] as number) ^ (right[i] as number);
  }
  return diff === 0;
}

async function derivePbkdf2(
  password: string,
  salt: Uint8Array,
  iterations: number,
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    key,
    PBKDF2_KEY_LENGTH * 8,
  );
  return new Uint8Array(bits);
}

/**
 * PBKDF2-SHA256 with 100k iterations, native to Workers (Web Crypto, no Node
 * bindings). Format: `pbkdf2$100000$<saltHex>$<hashHex>`.
 */
export async function hashPassword(password: string): Promise<string> {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const hash = await derivePbkdf2(password, salt, PBKDF2_ITERATIONS);
  return `${PBKDF2_PREFIX}$${PBKDF2_ITERATIONS}$${toHex(salt)}$${toHex(hash)}`;
}

/**
 * Verifies both the new PBKDF2 format and the legacy bcrypt hashes (`$2a$` /
 * `$2b$` / `$2y$`) that migrated MongoDB users still carry, so nobody has to
 * reset a password after the move to D1.
 */
export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  if (!storedHash) return false;

  if (storedHash.startsWith('$2a$') || storedHash.startsWith('$2b$') || storedHash.startsWith('$2y$')) {
    try {
      return await bcrypt.compare(password, storedHash);
    } catch {
      return false;
    }
  }

  const parts = storedHash.split('$');
  if (parts.length !== 4 || parts[0] !== PBKDF2_PREFIX) return false;

  const iterations = Number.parseInt(parts[1] as string, 10);
  const salt = fromHex(parts[2] as string);
  const expected = parts[3] as string;
  if (!Number.isFinite(iterations) || iterations <= 0 || !salt) return false;

  const actual = await derivePbkdf2(password, salt, iterations);
  return timingSafeEqualHex(toHex(actual), expected);
}

export async function createToken(payload: JWTPayload, env: Env): Promise<string> {
  return new SignJWT({ email: payload.email, role: payload.role })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(payload.userId)
    .setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) + TOKEN_MAX_AGE)
    .sign(getJwtSecret(env));
}

export async function verifyToken(token: string, env: Env): Promise<JWTPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecret(env));
    const userId = payload.sub;
    const email = payload.email;
    const role = payload.role;

    if (typeof userId !== 'string' || typeof email !== 'string') return null;
    if (role !== 'admin' && role !== 'customer') return null;

    return { userId, email, role };
  } catch {
    return null;
  }
}

/**
 * The API worker and the storefront are different origins in production, so the
 * session cookie must be `SameSite=None; Secure`. Local development is plain
 * http on localhost, where `None` without `Secure` is rejected — use `Lax`.
 */
function isSecureContext(env: Env): boolean {
  const appUrl = env.NEXT_PUBLIC_APP_URL?.trim();
  if (appUrl?.startsWith('https://')) return true;
  return env.ENVIRONMENT === 'production';
}

export function createTokenCookie(token: string, env: Env): string {
  const sameSite = isSecureContext(env) ? 'None; Secure;' : 'Lax;';
  return `${TOKEN_NAME}=${token}; Path=/; HttpOnly; SameSite=${sameSite} Max-Age=${TOKEN_MAX_AGE}`;
}

export function clearTokenCookie(env: Env): string {
  const sameSite = isSecureContext(env) ? 'None; Secure;' : 'Lax;';
  return `${TOKEN_NAME}=; Path=/; HttpOnly; SameSite=${sameSite} Max-Age=0`;
}

export function getTokenFromRequest(request: Request): string | null {
  const cookieHeader = request.headers.get('cookie');
  if (!cookieHeader) return null;

  for (const cookie of cookieHeader.split(';')) {
    const trimmed = cookie.trim();
    if (trimmed.startsWith(`${TOKEN_NAME}=`)) {
      return trimmed.slice(TOKEN_NAME.length + 1);
    }
  }
  return null;
}
