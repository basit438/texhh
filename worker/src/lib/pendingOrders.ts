import { and, eq, isNull, lt, or } from 'drizzle-orm';
import { getDb } from '../db';
import { orders } from '../db/schema';
import type { Env } from '../types/env';

const PENDING_PAYMENT_MAX_AGE_MS = 30 * 60 * 1000;

/**
 * Pending Razorpay checkout records are not real orders until payment is
 * captured. Keep them visible to the customer, but remove them from operations
 * after the checkout has been idle for thirty minutes.
 */
export async function expirePendingOrders(env: Env): Promise<number> {
  const db = getDb(env.DB);
  const cutoff = new Date(Date.now() - PENDING_PAYMENT_MAX_AGE_MS).toISOString();

  // Timestamps are ISO-8601 UTC strings, so a plain string comparison is the
  // same ordering the old `createdAt < cutoff` date query produced.
  const stale = await db
    .select()
    .from(orders)
    .where(
      and(
        eq(orders.paymentMethod, 'razorpay'),
        eq(orders.paymentStatus, 'pending'),
        or(isNull(orders.razorpayPaymentId), eq(orders.razorpayPaymentId, '')),
        lt(orders.createdAt, cutoff),
      ),
    )
    .limit(500);

  let expired = 0;

  for (const order of stale) {
    const now = new Date().toISOString();
    const statusHistory = [
      ...(order.statusHistory ?? []),
      {
        status: 'pending',
        note: 'Payment checkout expired after 30 minutes',
        timestamp: now,
      },
    ];

    await db
      .update(orders)
      .set({ paymentStatus: 'abandoned', statusHistory, updatedAt: now })
      .where(eq(orders.id, order.id));

    expired += 1;
  }

  return expired;
}

/** Name used by the Next.js route; kept so either import works after the port. */
export const expireStaleRazorpayOrders = expirePendingOrders;
