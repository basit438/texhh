import { Hono } from 'hono';
import { z } from 'zod';
import { and, count, desc, eq, inArray, like, type SQL } from 'drizzle-orm';
import { generateId, getDb, serializeOrder, type Database } from '../db';
import { orders, users, type OrderRow } from '../db/schema';
import { rateLimit } from '../lib/rateLimit';
import { computeTotals } from '../lib/pricing';
import { resolveOrderItems } from '../lib/orderItems';
import { cancelOrder, refundOrder, reserveOrderStock } from '../lib/orderFulfillment';
import {
  sendOrderPaymentReceivedEmail,
  sendOrderReceivedEmails,
  sendOrderStatusEmail,
} from '../lib/email';
import { getSettings } from '../lib/settings';
import { requireAuth } from '../middleware/auth';
import type { AppEnv } from '../types/env';

const router = new Hono<AppEnv>();

const OBJECT_ID = /^[a-f\d]{24}$/i;

const orderItemSchema = z.object({
  product: z.string().min(1, 'Product ID is required'),
  itemType: z.enum(['product', 'component']).optional(),
  name: z.string().optional(),
  price: z.number().min(0).optional(),
  quantity: z.number().int().min(1),
});

const shippingAddressSchema = z.object({
  fullName: z.string().min(1, 'Full name is required'),
  street: z.string().min(1, 'Street is required'),
  city: z.string().min(1, 'City is required'),
  state: z.string().min(1, 'State is required'),
  zipCode: z.string().min(1, 'Zip code is required'),
  country: z.string().optional().default('IN'),
  phone: z.string().min(1, 'Phone is required'),
});

const createOrderSchema = z.object({
  items: z.array(orderItemSchema).min(1, 'At least one item is required'),
  shippingAddress: shippingAddressSchema,
  paymentMethod: z.enum(['cash_on_delivery', 'bank_transfer']).default('cash_on_delivery'),
  notes: z.string().max(1000).optional(),
});

const updateOrderSchema = z.object({
  action: z.enum(['cancel']).optional(),
  status: z.enum(['pending', 'processing', 'shipped', 'delivered', 'cancelled']).optional(),
  paymentStatus: z.enum(['pending', 'paid', 'failed', 'refunded']).optional(),
  trackingNumber: z.string().max(120).nullable().optional(),
  carrier: z.string().max(120).nullable().optional(),
  // ISO date string (or null/empty to clear)
  estimatedDelivery: z
    .string()
    .nullable()
    .optional()
    .refine(
      (value) => value == null || value === '' || !Number.isNaN(Date.parse(value)),
      'Estimated delivery must be a valid date'
    ),
  // Optional note attached to the status-history entry when status changes
  statusNote: z.string().max(300).optional(),
});

function generateOrderNumber(): string {
  const timestamp = Date.now().toString(36).toUpperCase();
  const random = Math.random().toString(36).substring(2, 6).toUpperCase();
  return `TH-${timestamp}-${random}`;
}

function parseClamped(value: string | undefined, fallback: number, max: number): number {
  const parsed = Number.parseInt(value ?? '', 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(1, parsed));
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`);
}

async function reloadOrder(db: Database, id: string): Promise<OrderRow | null> {
  const rows = await db.select().from(orders).where(eq(orders.id, id)).limit(1);
  return rows[0] ?? null;
}

async function ownerRef(db: Database, userId: string) {
  const rows = await db
    .select({ id: users.id, name: users.name, email: users.email })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  const user = rows[0];
  return user ? { _id: user.id, name: user.name, email: user.email } : null;
}

router.get('/', requireAuth, async (c) => {
  try {
    const payload = c.get('user');
    if (!payload) {
      return c.json({ success: false, error: 'Not authenticated' }, 401);
    }

    const { allowed, retryAfter } = await rateLimit(
      c.env,
      `order:${payload.userId}`,
      5,
      15 * 60 * 1000
    );
    if (!allowed) {
      return c.json(
        { success: false, error: 'Too many order attempts. Please try again shortly.' },
        429,
        { 'Retry-After': String(retryAfter) }
      );
    }

    const db = getDb(c.env.DB);
    const { searchParams } = new URL(c.req.url);
    const page = parseClamped(searchParams.get('page') ?? undefined, 1, Number.MAX_SAFE_INTEGER);
    const limit = parseClamped(searchParams.get('limit') ?? undefined, 10, 100);
    const status = searchParams.get('status');
    const search = searchParams.get('search')?.trim();

    // Admin sees all, customer sees own.
    const filters: SQL[] = [];
    if (payload.role !== 'admin') filters.push(eq(orders.userId, payload.userId));
    if (status) filters.push(eq(orders.status, status as OrderRow['status']));
    // Admin order search is by order number — the one identifier a customer quotes.
    if (search) filters.push(like(orders.orderNumber, `%${escapeLike(search)}%`));

    const where = filters.length > 0 ? and(...filters) : undefined;
    const skip = (page - 1) * limit;

    const [rows, totals] = await Promise.all([
      db
        .select()
        .from(orders)
        .where(where)
        .orderBy(desc(orders.createdAt))
        .limit(limit)
        .offset(skip),
      db.select({ value: count() }).from(orders).where(where),
    ]);

    const ownerIds = [...new Set(rows.map((row) => row.userId))];
    const ownerRows =
      ownerIds.length > 0
        ? await db
            .select({ id: users.id, name: users.name, email: users.email })
            .from(users)
            .where(inArray(users.id, ownerIds))
        : [];
    const owners = new Map<string, { id: string; name: string; email: string }>();
    for (const owner of ownerRows) owners.set(owner.id, owner);

    const data = rows.map((row) => {
      const owner = owners.get(row.userId);
      return serializeOrder(
        row,
        owner ? { _id: owner.id, name: owner.name, email: owner.email } : null
      );
    });

    const total = totals[0]?.value ?? 0;

    return c.json({
      success: true,
      data,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    console.error('Get orders error:', error);
    return c.json({ success: false, error: 'Internal server error' }, 500);
  }
});

router.post('/', requireAuth, async (c) => {
  try {
    const payload = c.get('user');
    if (!payload) {
      return c.json({ success: false, error: 'Not authenticated' }, 401);
    }

    const body = await c.req.json().catch(() => null);
    const validation = createOrderSchema.safeParse(body);

    if (!validation.success) {
      return c.json(
        { success: false, error: validation.error.issues[0]?.message ?? 'Invalid input' },
        400
      );
    }

    const { items, shippingAddress, paymentMethod, notes } = validation.data;
    const settings = await getSettings(c.env);

    if (paymentMethod === 'cash_on_delivery' && !settings.codEnabled) {
      return c.json({ success: false, error: 'Cash on delivery is currently unavailable' }, 400);
    }
    if (paymentMethod === 'bank_transfer' && !settings.bankTransferEnabled) {
      return c.json({ success: false, error: 'Bank transfer is currently unavailable' }, 400);
    }

    // Rebuild every line from the catalogue — client prices and names are never trusted.
    const resolution = await resolveOrderItems(c.env, items);
    if (resolution.blockers.length > 0) {
      return c.json(
        {
          success: false,
          error: resolution.blockers[0]?.message ?? 'Some items are unavailable',
          changes: resolution.changes,
          blockers: resolution.blockers,
        },
        409
      );
    }
    if (resolution.items.length === 0) {
      return c.json({ success: false, error: 'No orderable items in this cart' }, 400);
    }

    const totals = computeTotals(resolution.subtotal, settings);

    if (paymentMethod === 'cash_on_delivery' && totals.totalAmount > settings.codMaxOrderAmount) {
      return c.json(
        {
          success: false,
          error: `Cash on delivery is available for orders up to ₹${settings.codMaxOrderAmount.toLocaleString('en-IN')}. Please pay online instead.`,
        },
        400
      );
    }

    const db = getDb(c.env.DB);
    const now = new Date().toISOString();

    // Offline orders do not hold stock at checkout. The admin confirms the
    // order first, then a guarded reservation takes stock exactly once.
    const [row] = await db
      .insert(orders)
      .values({
        id: generateId(),
        orderNumber: generateOrderNumber(),
        userId: payload.userId,
        items: resolution.items.map((item) => ({
          product: item.product,
          itemType: item.itemType,
          name: item.name,
          price: item.price,
          quantity: item.quantity,
          image: item.image,
        })),
        shippingAddress,
        subtotal: totals.subtotal,
        shippingCost: totals.shippingCost,
        tax: totals.tax,
        totalAmount: totals.totalAmount,
        status: 'pending',
        paymentStatus: 'pending',
        paymentMethod,
        refundState: 'none',
        stockReservationState: 'unreserved',
        statusHistory: [{ status: 'pending', note: 'Order placed', timestamp: now }],
        notes: notes ?? null,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    if (!row) {
      return c.json({ success: false, error: 'Internal server error' }, 500);
    }

    const data = serializeOrder(row, await ownerRef(db, row.userId));

    // A Resend failure is contained inside this helper, so a valid order is
    // never lost merely because mail delivery is temporarily unavailable.
    await sendOrderReceivedEmails(c.env, data);

    return c.json({ success: true, data, changes: resolution.changes }, 201);
  } catch (error) {
    console.error('Create order error:', error);
    return c.json({ success: false, error: 'Internal server error' }, 500);
  }
});

router.get('/:id', requireAuth, async (c) => {
  try {
    const payload = c.get('user');
    if (!payload) {
      return c.json({ success: false, error: 'Not authenticated' }, 401);
    }

    const id = c.req.param('id');
    // A malformed id would otherwise look like a server error.
    if (!OBJECT_ID.test(id)) {
      return c.json({ success: false, error: 'Order not found' }, 404);
    }

    const db = getDb(c.env.DB);
    const row = await reloadOrder(db, id);

    if (!row) {
      return c.json({ success: false, error: 'Order not found' }, 404);
    }

    // Customers can only view their own orders.
    if (payload.role !== 'admin' && row.userId !== payload.userId) {
      return c.json({ success: false, error: 'Not authorized to view this order' }, 403);
    }

    return c.json({ success: true, data: serializeOrder(row, await ownerRef(db, row.userId)) });
  } catch (error) {
    console.error('Get order error:', error);
    return c.json({ success: false, error: 'Internal server error' }, 500);
  }
});

router.put('/:id', requireAuth, async (c) => {
  try {
    const payload = c.get('user');
    if (!payload) {
      return c.json({ success: false, error: 'Not authenticated' }, 401);
    }

    const id = c.req.param('id');
    if (!OBJECT_ID.test(id)) {
      return c.json({ success: false, error: 'Order not found' }, 404);
    }

    const body = await c.req.json().catch(() => null);
    const validation = updateOrderSchema.safeParse(body);

    if (!validation.success) {
      return c.json(
        { success: false, error: validation.error.issues[0]?.message ?? 'Invalid input' },
        400
      );
    }

    const {
      action,
      status,
      paymentStatus,
      trackingNumber,
      carrier,
      estimatedDelivery,
      statusNote,
    } = validation.data;

    const db = getDb(c.env.DB);
    let order = await reloadOrder(db, id);
    if (!order) {
      return c.json({ success: false, error: 'Order not found' }, 404);
    }

    const isAdmin = payload.role === 'admin';

    // Customers only get the narrow cancellation action; every operational edit
    // below remains admin-only.
    if (!isAdmin && action !== 'cancel') {
      return c.json({ success: false, error: 'Admin access required' }, 403);
    }
    if (!isAdmin && order.userId !== payload.userId) {
      return c.json({ success: false, error: 'Not authorized to update this order' }, 403);
    }

    if (action === 'cancel' || status === 'cancelled') {
      if (!isAdmin && !['pending', 'processing'].includes(order.status)) {
        return c.json(
          { success: false, error: 'Only orders awaiting dispatch can be cancelled' },
          409
        );
      }

      const cancelled = await cancelOrder(c.env, {
        orderId: id,
        note:
          statusNote?.trim() || (isAdmin ? 'Cancelled by admin' : 'Cancelled by customer'),
      });
      const cancelledOrder = cancelled.order;
      if (!cancelledOrder) {
        return c.json({ success: false, error: 'Order not found' }, 404);
      }

      let warning = cancelled.releaseError;
      if (cancelledOrder.paymentStatus === 'paid') {
        const refund = await refundOrder(c.env, id);
        if (!refund.ok) warning = warning || refund.error;
        if (refund.order) order = (await reloadOrder(db, id)) ?? refund.order;
        else order = cancelledOrder;
      } else {
        order = (await reloadOrder(db, id)) ?? cancelledOrder;
      }

      const data = serializeOrder(order, await ownerRef(db, order.userId));
      await sendOrderStatusEmail(c.env, data, 'cancelled');
      return c.json({ success: true, data, ...(warning ? { warning } : {}) });
    }

    if (!isAdmin) {
      return c.json({ success: false, error: 'Admin access required' }, 403);
    }

    if (paymentStatus === 'refunded') {
      const refund = await refundOrder(c.env, id);
      const refundedOrder = refund.order;
      if (!refundedOrder) {
        return c.json({ success: false, error: 'Order not found' }, 404);
      }
      if (!refund.ok) {
        return c.json(
          { success: false, error: refund.error || 'Could not start refund' },
          409
        );
      }

      const refreshed = (await reloadOrder(db, id)) ?? refundedOrder;
      return c.json({
        success: true,
        data: serializeOrder(refreshed, await ownerRef(db, refreshed.userId)),
      });
    }

    // A COD/bank-transfer order only takes stock after an admin moves it out
    // of pending, or explicitly records payment. This closes the fake-order
    // inventory drain without reserving goods indefinitely at checkout.
    const needsReservation =
      order.stockReservationState === 'unreserved' &&
      order.paymentMethod !== 'razorpay' &&
      ((status !== undefined && !['pending', 'cancelled'].includes(status)) ||
        paymentStatus === 'paid');

    if (needsReservation) {
      const reservation = await reserveOrderStock(c.env, id);
      if (!reservation.ok) {
        return c.json(
          { success: false, error: reservation.error || 'Could not reserve stock' },
          409
        );
      }
      order = (await reloadOrder(db, id)) ?? reservation.order ?? order;
    }

    const previousStatus = order.status;
    const previousPaymentStatus = order.paymentStatus;
    const previousTrackingNumber = order.trackingNumber || '';
    const previousCarrier = order.carrier || '';
    const previousEstimatedDelivery = order.estimatedDelivery || '';

    const now = new Date().toISOString();
    const statusHistory = [...(order.statusHistory ?? [])];
    let nextStatus = order.status;

    // Record a timestamped history entry whenever the delivery status changes,
    // so the customer can see a real tracking timeline.
    if (status && status !== order.status) {
      statusHistory.push({ status, note: statusNote, timestamp: now });
      nextStatus = status;
    } else if (statusNote && statusNote.trim()) {
      // A note added without a status change (e.g. an update from the courier).
      statusHistory.push({ status: order.status, note: statusNote, timestamp: now });
    }

    const updates: Partial<typeof orders.$inferInsert> = {
      status: nextStatus,
      statusHistory,
      updatedAt: now,
    };

    if (paymentStatus) updates.paymentStatus = paymentStatus;
    if (trackingNumber !== undefined) updates.trackingNumber = trackingNumber || null;
    if (carrier !== undefined) updates.carrier = carrier || null;
    if (estimatedDelivery !== undefined) {
      updates.estimatedDelivery = estimatedDelivery ? new Date(estimatedDelivery).toISOString() : null;
    }

    const [updated] = await db.update(orders).set(updates).where(eq(orders.id, id)).returning();
    if (!updated) {
      return c.json({ success: false, error: 'Order not found' }, 404);
    }

    const data = serializeOrder(updated, await ownerRef(db, updated.userId));

    const statusChanged = updated.status !== previousStatus;
    const shipmentDetailsChanged =
      (updated.trackingNumber || '') !== previousTrackingNumber ||
      (updated.carrier || '') !== previousCarrier ||
      (updated.estimatedDelivery || '') !== previousEstimatedDelivery;

    if (updated.paymentStatus === 'paid' && previousPaymentStatus !== 'paid') {
      await sendOrderPaymentReceivedEmail(c.env, data);
    }

    if (statusChanged || (updated.status === 'shipped' && shipmentDetailsChanged)) {
      await sendOrderStatusEmail(c.env, data, updated.status);
    }

    return c.json({ success: true, data });
  } catch (error) {
    console.error('Update order error:', error);
    return c.json({ success: false, error: 'Internal server error' }, 500);
  }
});

export default router;
