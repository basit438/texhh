import { Hono } from 'hono';
import { z } from 'zod';
import { computeTotals } from '../lib/pricing';
import { resolveOrderItems } from '../lib/orderItems';
import { getSettings } from '../lib/settings';
import type { AppEnv } from '../types/env';

const router = new Hono<AppEnv>();

const validateSchema = z.object({
  items: z
    .array(
      z.object({
        product: z.string().min(1),
        itemType: z.enum(['product', 'component']).optional(),
        name: z.string().optional(),
        price: z.number().min(0).optional(),
        quantity: z.number().int().min(1),
      })
    )
    .max(100),
});

/**
 * Re-prices a cart against the catalogue so the customer sees the total the server
 * would actually charge. The cart lives in localStorage and can sit there for weeks,
 * so prices, stock and availability all have to be re-checked before payment.
 */
router.post('/validate', async (c) => {
  try {
    const body = await c.req.json().catch(() => null);
    const validation = validateSchema.safeParse(body);

    if (!validation.success) {
      return c.json({ success: false, error: 'Invalid cart payload' }, 400);
    }

    const resolution = await resolveOrderItems(c.env, validation.data.items);
    const settings = await getSettings(c.env);
    const totals = computeTotals(resolution.subtotal, settings);

    return c.json({
      success: true,
      data: {
        items: resolution.items.map((item) => ({
          productId: item.product,
          itemType: item.itemType,
          name: item.name,
          price: item.price,
          quantity: item.quantity,
          image: item.image,
          maxStock: item.stock,
        })),
        changes: resolution.changes,
        blockers: resolution.blockers,
        totals,
        settings,
      },
    });
  } catch (error) {
    console.error('Validate cart error:', error);
    return c.json({ success: false, error: 'Internal server error' }, 500);
  }
});

export default router;
