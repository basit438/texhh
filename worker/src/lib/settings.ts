import { eq } from 'drizzle-orm';
import { generateId, getDb } from '../db';
import { settings as settingsTable, type SettingsRow } from '../db/schema';
import type { Env } from '../types/env';

/**
 * Store settings shape and defaults. Mirrors `src/lib/storeSettings.ts` so the
 * storefront receives the same numbers it always has.
 */
export interface StoreSettings {
  freeShippingThreshold: number;
  flatShippingRate: number;
  gstRate: number;
  codEnabled: boolean;
  codMaxOrderAmount: number;
  bankTransferEnabled: boolean;
  shippingBannerText: string;
  heroProductId: string | null;
  homeFeaturedProductIds: string[];
  homeFeatureSelectionConfigured: boolean;
}

export const DEFAULT_SETTINGS: StoreSettings = {
  freeShippingThreshold: 5000,
  flatShippingRate: 99,
  gstRate: 18,
  codEnabled: true,
  codMaxOrderAmount: 10_000,
  // There are no verified bank details or reconciliation process yet, so this
  // stays off until the business explicitly enables it in admin settings.
  bankTransferEnabled: false,
  shippingBannerText:
    'Free shipping on orders above ₹5,000. Dispatched in 1–2 business days.',
  heroProductId: null,
  homeFeaturedProductIds: [],
  homeFeatureSelectionConfigured: false,
};

// Every order needs these numbers, so a short per-isolate cache keeps the read
// off the hot path without letting an admin edit go unnoticed for long.
const CACHE_TTL_MS = 30_000;
let cached: { value: StoreSettings; at: number } | null = null;

export function invalidateSettingsCache(): void {
  cached = null;
}

export function toStoreSettings(row: SettingsRow): StoreSettings {
  return {
    freeShippingThreshold: row.freeShippingThreshold,
    flatShippingRate: row.flatShippingRate,
    gstRate: row.gstRate,
    codEnabled: row.codEnabled,
    codMaxOrderAmount: row.codMaxOrderAmount,
    bankTransferEnabled: row.bankTransferEnabled,
    shippingBannerText: row.shippingBannerText,
    heroProductId: row.heroProductId,
    homeFeaturedProductIds: row.homeFeaturedProductIds ?? [],
    homeFeatureSelectionConfigured: row.homeFeatureSelectionConfigured,
  };
}

async function readSettingsRow(env: Env): Promise<SettingsRow | null> {
  const db = getDb(env.DB);
  const rows = await db
    .select()
    .from(settingsTable)
    .where(eq(settingsTable.key, 'store'))
    .limit(1);
  return rows[0] ?? null;
}

/** Reads the store settings, creating the singleton with defaults on first use. */
export async function getSettings(env: Env): Promise<StoreSettings> {
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.value;

  let row = await readSettingsRow(env);

  if (!row) {
    const now = new Date().toISOString();
    await getDb(env.DB)
      .insert(settingsTable)
      .values({
        id: generateId(),
        key: 'store',
        freeShippingThreshold: DEFAULT_SETTINGS.freeShippingThreshold,
        flatShippingRate: DEFAULT_SETTINGS.flatShippingRate,
        gstRate: DEFAULT_SETTINGS.gstRate,
        codEnabled: DEFAULT_SETTINGS.codEnabled,
        codMaxOrderAmount: DEFAULT_SETTINGS.codMaxOrderAmount,
        bankTransferEnabled: DEFAULT_SETTINGS.bankTransferEnabled,
        shippingBannerText: DEFAULT_SETTINGS.shippingBannerText,
        heroProductId: DEFAULT_SETTINGS.heroProductId,
        homeFeaturedProductIds: DEFAULT_SETTINGS.homeFeaturedProductIds,
        homeFeatureSelectionConfigured: DEFAULT_SETTINGS.homeFeatureSelectionConfigured,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing();

    row = await readSettingsRow(env);
  }

  const value = row ? toStoreSettings(row) : DEFAULT_SETTINGS;
  cached = { value, at: Date.now() };
  return value;
}
