/**
 * One place that decides where the backend API lives.
 *
 * The storefront is a Next.js app and the API is a separate Cloudflare Worker.
 * Two shapes are supported:
 *
 * - Same origin (`/api/...`). In development `next.config.ts` rewrites `/api/*`
 *   to the local Wrangler server; in production `functions/api/[[path]].ts`
 *   (Cloudflare Pages) or a route on the same custom domain proxies it. Cookies
 *   stay first-party, which is what the auth, cart and admin flows rely on.
 * - A cross-origin Worker URL, when `NEXT_PUBLIC_API_URL` is set at build time.
 *
 * Server code reads `API_URL` first so a deploy can point at the Worker without
 * rebuilding the browser bundle.
 */

const LOCAL_API_ORIGIN = 'http://127.0.0.1:8787';

function withoutTrailingSlash(value: string): string {
  return value.replace(/\/$/, '');
}

export function getApiBaseUrl(): string {
  if (typeof window === 'undefined') {
    return withoutTrailingSlash(
      process.env.API_URL || process.env.NEXT_PUBLIC_API_URL || LOCAL_API_ORIGIN
    );
  }
  // An empty base means "same origin": the browser calls `/api/...` and the
  // rewrite (dev) or the Pages Function proxy (production) forwards it.
  return withoutTrailingSlash(process.env.NEXT_PUBLIC_API_URL || '');
}

export function apiUrl(path: string): string {
  return `${getApiBaseUrl()}${path.startsWith('/') ? path : `/${path}`}`;
}

export function apiFetch(path: string, init?: RequestInit): Promise<Response> {
  return fetch(apiUrl(path), { credentials: 'include', ...init });
}

/** Keep failed list requests distinct from a successful, empty catalogue. */
export async function readListResponse(response: Response) {
  if (!response.ok) throw new Error("List unavailable");
  const body = await response.json();
  if (!Array.isArray(body.data)) throw new Error("Invalid list response");
  return body;
}
