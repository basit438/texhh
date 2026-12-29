import type { Env } from '../types/env';

const RAZORPAY_API_BASE = 'https://api.razorpay.com/v1';

export interface RazorpayOrder {
  id: string;
  entity: string;
  amount: number;
  currency: string;
  status: string;
  receipt?: string | null;
  notes?: Record<string, string> | string[];
}

export interface RazorpayRefund {
  id: string;
  entity: string;
  payment_id: string;
  amount: number;
  currency: string;
  status: string;
}

interface RazorpayErrorBody {
  error?: { description?: string; code?: string; reason?: string };
}

interface RazorpayCredentials {
  keyId: string;
  keySecret: string;
}

function getCredentials(env: Env): RazorpayCredentials {
  const keyId = env.RAZORPAY_KEY_ID;
  const keySecret = env.RAZORPAY_KEY_SECRET;

  if (!keyId || !keySecret) {
    throw new Error('Please define RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET.');
  }

  return { keyId, keySecret };
}

function toHex(bytes: Uint8Array): string {
  let hex = '';
  for (const byte of bytes) {
    hex += byte.toString(16).padStart(2, '0');
  }
  return hex;
}

async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(message));
  return toHex(new Uint8Array(signature));
}

/** Compares hex signatures without leaking how many leading bytes matched. */
function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;

  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function razorpayFetch<T>(
  env: Env,
  path: string,
  init: { method: 'POST'; body: unknown },
): Promise<T> {
  const { keyId, keySecret } = getCredentials(env);

  const response = await fetch(`${RAZORPAY_API_BASE}${path}`, {
    method: init.method,
    headers: {
      Authorization: `Basic ${btoa(`${keyId}:${keySecret}`)}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(init.body),
  });

  const payload = (await response.json().catch(() => null)) as (T & RazorpayErrorBody) | null;

  if (!response.ok || !payload) {
    const message =
      payload?.error?.description || `Razorpay request failed (${response.status})`;
    throw new Error(message);
  }

  return payload;
}

/**
 * Creates a Razorpay order. `amount` is in the smallest currency unit (paise),
 * matching the Razorpay API and the previous SDK call sites.
 */
export async function createRazorpayOrder(
  env: Env,
  params: {
    amount: number;
    currency?: string;
    receipt: string;
    notes?: Record<string, string>;
  },
): Promise<RazorpayOrder> {
  return razorpayFetch<RazorpayOrder>(env, '/orders', {
    method: 'POST',
    body: {
      amount: params.amount,
      currency: params.currency ?? 'INR',
      receipt: params.receipt,
      ...(params.notes ? { notes: params.notes } : {}),
    },
  });
}

/**
 * Refunds a captured payment. `params.amount` is in the smallest currency unit
 * (paise); omit it for a full refund.
 */
export async function createRazorpayRefund(
  env: Env,
  paymentId: string,
  params?: { amount?: number; notes?: Record<string, string> },
): Promise<RazorpayRefund> {
  return razorpayFetch<RazorpayRefund>(env, `/payments/${paymentId}/refund`, {
    method: 'POST',
    body: {
      ...(params?.amount !== undefined ? { amount: params.amount } : {}),
      ...(params?.notes ? { notes: params.notes } : {}),
    },
  });
}

/** Proves a checkout callback came from Razorpay: HMAC(`${orderId}|${paymentId}`). */
export async function verifyRazorpayPaymentSignature(
  env: Env,
  orderId: string,
  paymentId: string,
  signature: string,
): Promise<boolean> {
  const { keySecret } = getCredentials(env);
  const expected = await hmacSha256Hex(keySecret, `${orderId}|${paymentId}`);
  return timingSafeEqualHex(expected, signature);
}

/** Verifies the `x-razorpay-signature` header over the exact raw request body. */
export async function verifyRazorpayWebhookSignature(
  env: Env,
  rawBody: string,
  signature: string,
): Promise<boolean> {
  const secret = env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret) return false;

  const expected = await hmacSha256Hex(secret, rawBody);
  return timingSafeEqualHex(expected, signature);
}
