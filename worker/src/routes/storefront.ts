import { Hono } from 'hono';
import { and, asc, count, desc, eq, inArray } from 'drizzle-orm';
import { getDb, serializeCategory, serializePCComponent, serializeProduct } from '../db';
import { categories, pcComponents, products, type CategoryRow, type ProductRow } from '../db/schema';
import { getSettings } from '../lib/settings';
import { cachePublic } from '../lib/cache';
import type { AppEnv } from '../types/env';

const router = new Hono<AppEnv>();

/** A small number of image-led destinations, not an exhaustive taxonomy. */
const MAX_HOME_CATEGORIES = 6;
const HOME_RAIL_SIZE = 8;

/**
 * Everything `src/app/(storefront)/page.tsx` needs in one round trip: the hero,
 * the curated rail, the latest arrivals, category tiles and the PC-builder count.
 */
router.get('/home', async (c) => {
  try {
    const db = getDb(c.env.DB);
    const settings = await getSettings(c.env);

    const selectionIds = [
      ...(settings.heroProductId ? [settings.heroProductId] : []),
      ...settings.homeFeaturedProductIds,
    ];

    const [selectedRows, legacyFeaturedRows, latestRows, allCategoryRows, componentRows, countRows] =
      await Promise.all([
        selectionIds.length > 0
          ? db
              .select()
              .from(products)
              .where(and(inArray(products.id, selectionIds), eq(products.isActive, true)))
          : Promise.resolve([]),
        settings.homeFeatureSelectionConfigured
          ? Promise.resolve([])
          : db
              .select()
              .from(products)
              .where(and(eq(products.isActive, true), eq(products.featured, true)))
              .orderBy(desc(products.createdAt))
              .limit(HOME_RAIL_SIZE),
        db
          .select()
          .from(products)
          .where(eq(products.isActive, true))
          .orderBy(desc(products.createdAt))
          .limit(HOME_RAIL_SIZE),
        db.select().from(categories),
        db
          .select()
          .from(pcComponents)
          .where(eq(pcComponents.isActive, true))
          .orderBy(asc(pcComponents.type), asc(pcComponents.price)),
        db
          .select({ categoryId: products.categoryId, value: count() })
          .from(products)
          .where(eq(products.isActive, true))
          .groupBy(products.categoryId),
      ]);

    // Every product ref needs a category, while the tiles are capped.
    const categoryRows = allCategoryRows
      .filter((row) => row.isActive)
      .slice(0, MAX_HOME_CATEGORIES);

    // One lookup table covers both the tile categories and every product ref.
    const categoryById = new Map<string, CategoryRow>();
    for (const row of allCategoryRows) categoryById.set(row.id, row);

    const productCounts = new Map<string, number>();
    for (const row of countRows) productCounts.set(row.categoryId, row.value);

    const toRef = (categoryId: string) => {
      const row = categoryById.get(categoryId);
      return row ? { _id: row.id, name: row.name, slug: row.slug } : undefined;
    };

    const serializeList = (rows: ProductRow[]) =>
      rows.map((row) => serializeProduct(row, toRef(row.categoryId)));

    const selected = serializeList(selectedRows);
    const selectedById = new Map<string, (typeof selected)[number]>();
    for (const product of selected) selectedById.set(product._id, product);
    const legacyFeatured = serializeList(legacyFeaturedRows);
    const latestProducts = serializeList(latestRows);

    const heroProduct = settings.heroProductId
      ? selectedById.get(settings.heroProductId) ?? null
      : null;

    const popularProducts = settings.homeFeaturedProductIds
      .map((id) => selectedById.get(id))
      .filter((product): product is (typeof selected)[number] => Boolean(product));

    // The hero rail and the curated collection are the two places the storefront
    // reads; `latestProducts` covers the "new arrivals" need without a second call.
    const rail = settings.homeFeatureSelectionConfigured
      ? popularProducts
      : legacyFeatured.length > 0
        ? legacyFeatured.slice(0, HOME_RAIL_SIZE)
        : latestProducts.slice(0, HOME_RAIL_SIZE);

    const data = {
      heroProduct: settings.homeFeatureSelectionConfigured
        ? heroProduct
        : legacyFeatured[0] ?? latestProducts[0] ?? null,
      // `popularProducts` is what the storefront page reads; `featuredProducts`
      // is the same collection under the name the section is documented with.
      popularProducts: rail,
      featuredProducts: rail,
      latestProducts,
      categories: categoryRows.map((row) => ({
        ...serializeCategory(row),
        productCount: productCounts.get(row.id) ?? 0,
      })),
      pcComponents: componentRows.map(serializePCComponent),
      componentCount: componentRows.length,
      settings,
    };

    cachePublic(c);
    return c.json({ success: true, data });
  } catch (error) {
    console.error('Get storefront home error:', error);
    return c.json({ success: false, error: 'Internal server error' }, 500);
  }
});

export default router;
