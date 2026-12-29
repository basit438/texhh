import { Hono } from 'hono';
import { z } from 'zod';
import { and, count, eq, inArray } from 'drizzle-orm';
import { getDb } from '../db';
import { products, settings as settingsTable } from '../db/schema';
import { getSettings, invalidateSettingsCache, toStoreSettings } from '../lib/settings';
import { cachePublic } from '../lib/cache';
import { requireAdmin } from '../middleware/auth';
import type { AppEnv } from '../types/env';

const router = new Hono<AppEnv>();

const OBJECT_ID = /^[a-f\d]{24}$/i;

const updateSchema = z.object({
  freeShippingThreshold: z.number().min(0).max(10_000_000).optional(),
  flatShippingRate: z.number().min(0).max(100_000).optional(),
  gstRate: z.number().min(0).max(100).optional(),
  codEnabled: z.boolean().optional(),
  codMaxOrderAmount: z.number().min(0).max(1_000_000).optional(),
  bankTransferEnabled: z.boolean().optional(),
  shippingBannerText: z.string().max(300).optional(),
  heroProductId: z.string().regex(OBJECT_ID).nullable().optional(),
  homeFeaturedProductIds: z.array(z.string().regex(OBJECT_ID)).max(24).optional(),
});

type SettingsUpdate = z.infer<typeof updateSchema>;

function hasKey(data: SettingsUpdate, key: keyof SettingsUpdate): boolean {
  return Object.prototype.hasOwnProperty.call(data, key);
}

// Public: the storefront needs the shipping rule to show the same total the
// server will charge, and the COD flag to decide which payment options to offer.
router.get('/', async (c) => {
  try {
    const settings = await getSettings(c.env);
    cachePublic(c);
    return c.json({ success: true, data: settings });
  } catch (error) {
    console.error('Get settings error:', error);
    return c.json({ success: false, error: 'Internal server error' }, 500);
  }
});

router.put('/', requireAdmin, async (c) => {
  try {
    const body = await c.req.json().catch(() => null);
    const validation = updateSchema.safeParse(body);

    if (!validation.success) {
      return c.json(
        { success: false, error: validation.error.issues[0]?.message ?? 'Invalid input' },
        400
      );
    }

    const data = validation.data;
    const isHomeCurationUpdate =
      hasKey(data, 'heroProductId') || hasKey(data, 'homeFeaturedProductIds');

    if (isHomeCurationUpdate) {
      if (!hasKey(data, 'heroProductId') || !hasKey(data, 'homeFeaturedProductIds')) {
        return c.json(
          { success: false, error: 'Save the hero and home edit selections together.' },
          400
        );
      }

      const heroProductId = data.heroProductId ?? null;
      const homeFeaturedProductIds = data.homeFeaturedProductIds ?? [];
      const uniqueEditIds = [...new Set(homeFeaturedProductIds)];

      if (uniqueEditIds.length !== homeFeaturedProductIds.length) {
        return c.json(
          { success: false, error: 'A product can only appear once in the home edit.' },
          400
        );
      }
      if (heroProductId && uniqueEditIds.includes(heroProductId)) {
        return c.json(
          { success: false, error: 'The hero product cannot also appear in the home edit.' },
          400
        );
      }

      const selectedIds = heroProductId ? [heroProductId, ...uniqueEditIds] : uniqueEditIds;
      if (selectedIds.length > 0) {
        const db = getDb(c.env.DB);
        const activeRows = await db
          .select({ value: count() })
          .from(products)
          .where(and(inArray(products.id, selectedIds), eq(products.isActive, true)));
        const activeCount = activeRows[0]?.value ?? 0;

        if (activeCount !== selectedIds.length) {
          return c.json(
            { success: false, error: 'Only active products can be shown on the homepage.' },
            400
          );
        }
      }

      data.homeFeaturedProductIds = uniqueEditIds;
    }

    // Creating the singleton first (with defaults) keeps the update a single
    // statement and mirrors the old `findOneAndUpdate(..., { upsert: true })`.
    await getSettings(c.env);

    const updates: Partial<typeof settingsTable.$inferInsert> = {
      updatedAt: new Date().toISOString(),
    };
    if (data.freeShippingThreshold !== undefined) {
      updates.freeShippingThreshold = data.freeShippingThreshold;
    }
    if (data.flatShippingRate !== undefined) updates.flatShippingRate = data.flatShippingRate;
    if (data.gstRate !== undefined) updates.gstRate = data.gstRate;
    if (data.codEnabled !== undefined) updates.codEnabled = data.codEnabled;
    if (data.codMaxOrderAmount !== undefined) {
      updates.codMaxOrderAmount = data.codMaxOrderAmount;
    }
    if (data.bankTransferEnabled !== undefined) {
      updates.bankTransferEnabled = data.bankTransferEnabled;
    }
    if (data.shippingBannerText !== undefined) {
      updates.shippingBannerText = data.shippingBannerText;
    }
    if (isHomeCurationUpdate) {
      updates.heroProductId = data.heroProductId ?? null;
      updates.homeFeaturedProductIds = data.homeFeaturedProductIds ?? [];
      // Saving from the curation screen retires the old shared featured flag.
      updates.homeFeatureSelectionConfigured = true;
    }

    const db = getDb(c.env.DB);
    const [row] = await db
      .update(settingsTable)
      .set(updates)
      .where(eq(settingsTable.key, 'store'))
      .returning();

    invalidateSettingsCache();

    return c.json({
      success: true,
      data: row ? toStoreSettings(row) : await getSettings(c.env),
    });
  } catch (error) {
    console.error('Update settings error:', error);
    return c.json({ success: false, error: 'Internal server error' }, 500);
  }
});

export default router;
