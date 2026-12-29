import { and, eq, isNull, ne, or } from 'drizzle-orm';
import { getDb, type Database } from '../db';
import { orders, type OrderRow, type StatusHistoryEntry } from '../db/schema';
import type { Env } from '../types/env';
import { sendPaidOrderEmails } from './email';
import { decrementStock, restoreStock, type ResolvedItem } from './orderItems';
import { createRazorpayRefund } from './razorpay';

function nowIso(): string {
  return new Date().toISOString();
}

function resolvedItems(order: OrderRow): ResolvedItem[] {
  return order.items.map((item) => ({
    product: item.product,
    itemType: item.itemType === 'component' ? ('component' as const) : ('product' as const),
    name: item.name,
    price: item.price,
    quantity: item.quantity,
    image: item.image,
    stock: 0,
  }));
}

function appendHistory(row: OrderRow, entry: StatusHistoryEntry): StatusHistoryEntry[] {
  return [...(row.statusHistory ?? []), entry];
}

async function findOrderById(db: Database, id: string): Promise<OrderRow | null> {
  const rows = await db.select().from(orders).where(eq(orders.id, id)).limit(1);
  return rows[0] ?? null;
}

async function findOrderByRazorpayOrderId(
  db: Database,
  razorpayOrderId: string,
): Promise<OrderRow | null> {
  const rows = await db
    .select()
    .from(orders)
    .where(eq(orders.razorpayOrderId, razorpayOrderId))
    .limit(1);
  return rows[0] ?? null;
}

/**
 * Atomically transition a Razorpay order to `paid` and decrement stock.
 *
 * Both the browser verify call and the server-side webhook can race to
 * confirm the same payment. The conditional update (`payment_status != 'paid'`)
 * guarantees only ONE caller wins the transition, so stock is decremented
 * exactly once. The loser gets `transitioned: false` and does nothing.
 */
export async function fulfillPaidOrder(
  env: Env,
  params: { razorpayOrderId: string; razorpayPaymentId: string },
): Promise<{ transitioned: boolean; order: OrderRow | null }> {
  const db = getDb(env.DB);
  const now = nowIso();

  const claimedRows = await db
    .update(orders)
    .set({
      paymentStatus: 'paid',
      status: 'processing',
      razorpayPaymentId: params.razorpayPaymentId,
      updatedAt: now,
    })
    .where(
      and(
        eq(orders.razorpayOrderId, params.razorpayOrderId),
        ne(orders.paymentStatus, 'paid'),
      ),
    )
    .returning();

  const claimed = claimedRows[0];
  if (!claimed) {
    // Already paid (another caller won) or the order doesn't exist.
    return {
      transitioned: false,
      order: await findOrderByRazorpayOrderId(db, params.razorpayOrderId),
    };
  }

  const withHistory: OrderRow = {
    ...claimed,
    statusHistory: appendHistory(claimed, {
      status: 'processing',
      note: 'Payment confirmed — order is now processing',
      timestamp: now,
    }),
  };
  await db
    .update(orders)
    .set({ statusHistory: withHistory.statusHistory })
    .where(eq(orders.id, claimed.id));

  // We won the transition — decrement stock once, atomically, against whichever
  // catalogue each line came from.
  const stockResult = await decrementStock(env, resolvedItems(withHistory));

  // The payment is already captured, so an oversold line cannot undo the order —
  // it needs a human. Log loudly rather than failing the request.
  if (!stockResult.ok) {
    console.error(
      `Order ${withHistory.orderNumber} paid but oversold:`,
      stockResult.failed.map((f) => `${f.name} x${f.quantity}`).join(', '),
    );

    const shortfall: OrderRow = {
      ...withHistory,
      statusHistory: appendHistory(withHistory, {
        status: withHistory.status,
        note: `Stock shortfall on: ${stockResult.failed.map((f) => f.name).join(', ')} — needs manual review`,
        timestamp: now,
      }),
    };
    await db
      .update(orders)
      .set({ statusHistory: shortfall.statusHistory, updatedAt: now })
      .where(eq(orders.id, claimed.id));

    // This function is called by both the browser verification flow and the
    // authoritative Razorpay webhook. Only the caller that won the paid-state
    // transition reaches here, so the customer gets one confirmation email.
    await sendPaidOrderEmails(env, shortfall);
    return { transitioned: true, order: shortfall };
  }

  const reserved: OrderRow = {
    ...withHistory,
    stockReservationState: 'reserved',
    stockReservedAt: now,
  };
  await db
    .update(orders)
    .set({ stockReservationState: 'reserved', stockReservedAt: now, updatedAt: now })
    .where(eq(orders.id, claimed.id));

  await sendPaidOrderEmails(env, reserved);
  return { transitioned: true, order: reserved };
}

/**
 * Reserve stock only once when an offline-payment order is confirmed by an
 * admin. A conditional state transition prevents two admin requests from
 * decrementing the same order twice.
 */
export async function reserveOrderStock(
  env: Env,
  orderId: string,
): Promise<{ ok: boolean; order: OrderRow | null; error?: string }> {
  const db = getDb(env.DB);
  const now = nowIso();

  const claimedRows = await db
    .update(orders)
    .set({ stockReservationState: 'reserving', updatedAt: now })
    .where(
      and(
        eq(orders.id, orderId),
        eq(orders.stockReservationState, 'unreserved'),
        ne(orders.status, 'cancelled'),
      ),
    )
    .returning();

  const claimed = claimedRows[0];
  if (!claimed) {
    const existing = await findOrderById(db, orderId);
    if (!existing) return { ok: false, order: null, error: 'Order not found' };
    if (existing.stockReservationState === 'reserved') return { ok: true, order: existing };
    return {
      ok: false,
      order: existing,
      error: 'Stock is already being updated for this order',
    };
  }

  const stockResult = await decrementStock(env, resolvedItems(claimed));
  if (!stockResult.ok) {
    await restoreStock(env, stockResult.taken);
    await db
      .update(orders)
      .set({ stockReservationState: 'unreserved', updatedAt: now })
      .where(eq(orders.id, claimed.id));

    return {
      ok: false,
      order: { ...claimed, stockReservationState: 'unreserved' },
      error: `Cannot confirm: "${stockResult.failed[0]?.name || 'an item'}" no longer has enough stock.`,
    };
  }

  const reserved: OrderRow = {
    ...claimed,
    stockReservationState: 'reserved',
    stockReservedAt: now,
  };
  await db
    .update(orders)
    .set({ stockReservationState: 'reserved', stockReservedAt: now, updatedAt: now })
    .where(eq(orders.id, claimed.id));

  return { ok: true, order: reserved };
}

/** Releases reserved stock once. A cancellation retry cannot return stock twice. */
export async function releaseOrderStock(
  env: Env,
  orderId: string,
): Promise<{ released: boolean; error?: string }> {
  const db = getDb(env.DB);
  const now = nowIso();

  const claimedRows = await db
    .update(orders)
    .set({ stockReservationState: 'releasing', updatedAt: now })
    .where(and(eq(orders.id, orderId), eq(orders.stockReservationState, 'reserved')))
    .returning();

  const claimed = claimedRows[0];
  if (!claimed) return { released: false };

  try {
    await restoreStock(env, resolvedItems(claimed));
    await db
      .update(orders)
      .set({ stockReservationState: 'released', stockReleasedAt: now, updatedAt: now })
      .where(eq(orders.id, claimed.id));

    return { released: true };
  } catch (error) {
    await db
      .update(orders)
      .set({ stockReservationState: 'reserved', updatedAt: now })
      .where(eq(orders.id, claimed.id));

    console.error(`Could not restore stock for order ${claimed.orderNumber}:`, error);
    return { released: false, error: 'Could not restore stock. Please retry.' };
  }
}

/** Cancel an order once, then release any stock that had been reserved for it. */
export async function cancelOrder(
  env: Env,
  params: { orderId: string; note: string },
): Promise<{ cancelled: boolean; order: OrderRow | null; releaseError?: string }> {
  const db = getDb(env.DB);
  const now = nowIso();

  const cancelledRows = await db
    .update(orders)
    .set({ status: 'cancelled', updatedAt: now })
    .where(and(eq(orders.id, params.orderId), ne(orders.status, 'cancelled')))
    .returning();

  const cancelled = cancelledRows[0];
  if (!cancelled) {
    return { cancelled: false, order: await findOrderById(db, params.orderId) };
  }

  const withHistory: OrderRow = {
    ...cancelled,
    statusHistory: appendHistory(cancelled, {
      status: 'cancelled',
      note: params.note,
      timestamp: now,
    }),
  };
  await db
    .update(orders)
    .set({ statusHistory: withHistory.statusHistory })
    .where(eq(orders.id, cancelled.id));

  const release = await releaseOrderStock(env, cancelled.id);
  return { cancelled: true, order: withHistory, releaseError: release.error };
}

/**
 * Refund paid orders once. Razorpay orders are refunded through the provider;
 * COD/bank transfers are deliberately labelled offline for the admin to settle.
 */
export async function refundOrder(
  env: Env,
  orderId: string,
): Promise<{ ok: boolean; order: OrderRow | null; error?: string }> {
  const db = getDb(env.DB);
  const now = nowIso();

  const order = await findOrderById(db, orderId);
  if (!order) return { ok: false, order: null, error: 'Order not found' };
  if (order.paymentStatus === 'refunded') return { ok: true, order };
  if (order.paymentStatus !== 'paid') {
    return { ok: false, order, error: 'Only paid orders can be refunded' };
  }

  if (order.paymentMethod !== 'razorpay') {
    const refunded: OrderRow = {
      ...order,
      paymentStatus: 'refunded',
      refundState: 'offline',
    };
    await db
      .update(orders)
      .set({ paymentStatus: 'refunded', refundState: 'offline', updatedAt: now })
      .where(eq(orders.id, orderId));

    return { ok: true, order: refunded };
  }

  if (!order.razorpayPaymentId) {
    return {
      ok: false,
      order,
      error: 'Missing Razorpay payment ID; refund this order in Razorpay dashboard.',
    };
  }

  const claimedRows = await db
    .update(orders)
    .set({ refundState: 'processing', updatedAt: now })
    .where(
      and(
        eq(orders.id, orderId),
        eq(orders.paymentStatus, 'paid'),
        or(eq(orders.refundState, 'none'), isNull(orders.refundState)),
      ),
    )
    .returning();

  const claimed = claimedRows[0];
  if (!claimed) {
    const existing = await findOrderById(db, orderId);
    if (existing?.paymentStatus === 'refunded') return { ok: true, order: existing };
    return {
      ok: false,
      order: existing,
      error: 'A refund is already being processed for this order',
    };
  }

  try {
    const refund = await createRazorpayRefund(env, order.razorpayPaymentId, {
      amount: Math.round(claimed.totalAmount * 100),
      notes: { orderNumber: claimed.orderNumber },
    });

    const statusHistory = appendHistory(claimed, {
      status: claimed.status,
      note: `Refund initiated via Razorpay (${refund.id})`,
      timestamp: now,
    });
    const refunded: OrderRow = {
      ...claimed,
      paymentStatus: 'refunded',
      refundState: 'initiated',
      razorpayRefundId: refund.id,
      statusHistory,
    };
    await db
      .update(orders)
      .set({
        paymentStatus: 'refunded',
        refundState: 'initiated',
        razorpayRefundId: refund.id,
        statusHistory,
        updatedAt: now,
      })
      .where(eq(orders.id, orderId));

    return { ok: true, order: refunded };
  } catch (error) {
    await db
      .update(orders)
      .set({ refundState: 'none', updatedAt: now })
      .where(eq(orders.id, orderId));

    console.error(`Razorpay refund failed for ${claimed.orderNumber}:`, error);
    return {
      ok: false,
      order: { ...claimed, refundState: 'none' },
      error: 'Razorpay could not start the refund. Please retry.',
    };
  }
}

/**
 * Mark a Razorpay order as failed, but never overwrite a paid order
 * (a late `payment.failed` must not undo a successful capture).
 */
export async function markOrderFailed(env: Env, razorpayOrderId: string): Promise<void> {
  await getDb(env.DB)
    .update(orders)
    .set({ paymentStatus: 'failed', updatedAt: nowIso() })
    .where(and(eq(orders.razorpayOrderId, razorpayOrderId), ne(orders.paymentStatus, 'paid')));
}
