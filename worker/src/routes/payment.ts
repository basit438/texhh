import { Hono } from 'hono';
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { generateId, getDb } from '../db';
import { orders, users } from '../db/schema';
import { fulfillPaidOrder, markOrderFailed } from '../lib/orderFulfillment';
import { resolveOrderItems } from '../lib/orderItems';
import { computeTotals } from '../lib/pricing';
import {
  createRazorpayOrder,
  verifyRazorpayPaymentSignature,
  verifyRazorpayWebhookSignature,
} from '../lib/razorpay';
import { rateLimit } from '../lib/rateLimit';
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

const createPaymentSchema = z.object({
  items: z.array(orderItemSchema).min(1, 'At least one item is required'),
  shippingAddress: shippingAddressSchema,
  notes: z.string().max(1000).optional(),
});

const verifySchema = z.object({
  orderId: z.string().min(1),
  razorpay_order_id: z.string().min(1),
  razorpay_payment_id: z.string().min(1),
  razorpay_signature: z.string().min(1),
});

interface RazorpayWebhookPayment {
  id: string;
  order_id: string;
  error_description?: string;
}

interface RazorpayWebhookBody {
  event: string;
  payload?: {
    payment?: { entity?: RazorpayWebhookPayment };
  };
}

function generateOrderNumber(): string {
  const timestamp = Date.now().toString(36).toUpperCase();
  const random = Math.random().toString(36).substring(2, 6).toUpperCase();
  return `TH-${timestamp}-${random}`;
}

router.post('/razorpay', requireAuth, async (c) => {
  try {
    const payload = c.get('user');
    if (!payload) {
      return c.json({ success: false, error: 'Not authenticated' }, 401);
    }

    const { allowed, retryAfter } = await rateLimit(
      c.env,
      `razorpay-order:${payload.userId}`,
      5,
      15 * 60 * 1000
    );
    if (!allowed) {
      return c.json(
        { success: false, error: 'Too many payment attempts. Please try again shortly.' },
        429,
        { 'Retry-After': String(retryAfter) }
      );
    }

    const body = await c.req.json().catch(() => null);
    const validation = createPaymentSchema.safeParse(body);
    if (!validation.success) {
      return c.json(
        { success: false, error: validation.error.issues[0]?.message ?? 'Invalid input' },
        400
      );
    }

    const { items, shippingAddress, notes } = validation.data;

    // Rebuild the cart from the catalogue and price it server-side. Stock is only
    // checked here — it is decremented when the payment is confirmed.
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

    // A price that moved since the cart was filled must be confirmed before we
    // open a payment for the new amount.
    if (resolution.changes.length > 0) {
      return c.json(
        {
          success: false,
          error: 'Prices in your cart have changed. Review the new total and try again.',
          changes: resolution.changes,
        },
        409
      );
    }

    const settings = await getSettings(c.env);
    const totals = computeTotals(resolution.subtotal, settings);
    const amountInPaise = Math.round(totals.totalAmount * 100);
    const orderNumber = generateOrderNumber();

    // Create the Razorpay order (amount is in the smallest currency unit).
    const rzpOrder = await createRazorpayOrder(c.env, {
      amount: amountInPaise,
      currency: 'INR',
      receipt: orderNumber,
      notes: { orderNumber, userId: payload.userId },
    });

    // Persist our order as pending — stock is decremented only after
    // the payment signature is verified.
    const db = getDb(c.env.DB);
    const now = new Date().toISOString();

    const [order] = await db
      .insert(orders)
      .values({
        id: generateId(),
        orderNumber,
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
        paymentMethod: 'razorpay',
        paymentStatus: 'pending',
        razorpayOrderId: rzpOrder.id,
        refundState: 'none',
        stockReservationState: 'unreserved',
        statusHistory: [
          {
            status: 'pending',
            note: 'Order placed — awaiting payment',
            timestamp: now,
          },
        ],
        notes: notes ?? null,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    if (!order) {
      return c.json({ success: false, error: 'Failed to initiate payment' }, 500);
    }

    return c.json(
      {
        success: true,
        data: {
          orderId: order.id,
          orderNumber,
          razorpayOrderId: rzpOrder.id,
          amount: amountInPaise,
          currency: 'INR',
          keyId: c.env.RAZORPAY_KEY_ID,
        },
      },
      201
    );
  } catch (error) {
    console.error('Razorpay create order error:', error);
    return c.json({ success: false, error: 'Failed to initiate payment' }, 500);
  }
});

router.post('/razorpay/verify', requireAuth, async (c) => {
  try {
    const payload = c.get('user');
    if (!payload) {
      return c.json({ success: false, error: 'Not authenticated' }, 401);
    }

    const body = await c.req.json().catch(() => null);
    const validation = verifySchema.safeParse(body);
    if (!validation.success) {
      return c.json({ success: false, error: 'Invalid payment payload' }, 400);
    }

    const { orderId, razorpay_order_id, razorpay_payment_id, razorpay_signature } =
      validation.data;

    // Recompute the signature and compare — this proves the callback genuinely
    // came from Razorpay and was not forged by the client.
    const isValid = await verifyRazorpayPaymentSignature(
      c.env,
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature
    );

    if (!OBJECT_ID.test(orderId)) {
      return c.json({ success: false, error: 'Order not found' }, 404);
    }

    const db = getDb(c.env.DB);
    const rows = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
    const order = rows[0];
    if (!order) {
      return c.json({ success: false, error: 'Order not found' }, 404);
    }

    // Ensure the order belongs to the caller and matches the RZP order.
    if (order.userId !== payload.userId || order.razorpayOrderId !== razorpay_order_id) {
      return c.json({ success: false, error: 'Order mismatch' }, 403);
    }

    if (!isValid) {
      // Don't mutate the order on a bad signature — leave it pending so the
      // authoritative webhook (payment.captured / payment.failed) decides.
      return c.json({ success: false, error: 'Payment verification failed' }, 400);
    }

    // Atomically flip to paid + decrement stock exactly once. If the webhook
    // already confirmed it, this is a no-op that still returns success.
    await fulfillPaidOrder(c.env, {
      razorpayOrderId: razorpay_order_id,
      razorpayPaymentId: razorpay_payment_id,
    });

    return c.json({ success: true, data: { orderId: order.id } });
  } catch (error) {
    console.error('Razorpay verify error:', error);
    return c.json({ success: false, error: 'Internal server error' }, 500);
  }
});

router.post('/razorpay/webhook', async (c) => {
  try {
    if (!c.env.RAZORPAY_WEBHOOK_SECRET) {
      console.error('RAZORPAY_WEBHOOK_SECRET is not configured');
      return c.json({ success: false, error: 'Webhook not configured' }, 500);
    }

    // The signature is computed over the EXACT raw body, so read it as text
    // (never re-serialize the parsed JSON — key order/whitespace would differ).
    const rawBody = await c.req.text();
    const signature = c.req.header('x-razorpay-signature');

    if (!signature) {
      return c.json({ success: false, error: 'Missing signature' }, 400);
    }

    const valid = await verifyRazorpayWebhookSignature(c.env, rawBody, signature);
    if (!valid) {
      return c.json({ success: false, error: 'Invalid signature' }, 400);
    }

    let body: RazorpayWebhookBody;
    try {
      body = JSON.parse(rawBody) as RazorpayWebhookBody;
    } catch {
      return c.json({ success: false, error: 'Invalid payload' }, 400);
    }

    const payment = body.payload?.payment?.entity;

    switch (body.event) {
      case 'payment.captured':
      case 'order.paid': {
        if (payment?.order_id) {
          await fulfillPaidOrder(c.env, {
            razorpayOrderId: payment.order_id,
            razorpayPaymentId: payment.id,
          });
        }
        break;
      }
      case 'payment.failed': {
        if (payment?.order_id) {
          await markOrderFailed(c.env, payment.order_id);
        }
        break;
      }
      default:
        // Unhandled event types are acknowledged so Razorpay stops retrying.
        break;
    }

    // Always 200 on a valid, processed webhook so Razorpay marks it delivered.
    return c.json({ success: true, received: true });
  } catch (error) {
    console.error('Razorpay webhook error:', error);
    return c.json({ success: false, error: 'Webhook processing failed' }, 500);
  }
});

export default router;
