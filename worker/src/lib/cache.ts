import type { Context } from 'hono';
import type { AppEnv } from '../types/env';

/**
 * Shared edge cache policy for public, read-only catalog reads.
 *
 * The Worker is fronted by Cloudflare, so `s-maxage` is what actually keeps
 * database reads off the hot path: browsers revalidate after 30s while the edge
 * serves a 2-minute copy and keeps serving it stale for up to 10 minutes while
 * it refreshes in the background.
 */
export const PUBLIC_CACHE_CONTROL =
  'public, max-age=30, s-maxage=120, stale-while-revalidate=600';

/** Anything shaped by the viewer (admin previews, per-user data) must not be cached. */
export const PRIVATE_CACHE_CONTROL = 'private, no-store';

export function cachePublic(c: Context<AppEnv>): void {
  c.header('Cache-Control', PUBLIC_CACHE_CONTROL);
}

export function cachePrivate(c: Context<AppEnv>): void {
  c.header('Cache-Control', PRIVATE_CACHE_CONTROL);
}
