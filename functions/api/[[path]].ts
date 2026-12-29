/**
 * Cloudflare Pages Function: `/api/*` reverse proxy.
 *
 * When the storefront is deployed to Cloudflare Pages (rather than as an
 * OpenNext Worker) the browser calls `/api/...` on the storefront origin and
 * this function forwards the request to the backend Worker. Keeping the API on
 * the same origin means the auth cookie stays first-party and no CORS or
 * `credentials: 'include'` cross-site setup is needed.
 *
 * Configure one of:
 * - `API_WORKER` — a Workers service binding to the API Worker (preferred; no
 *   public hop, no DNS lookup).
 * - `API_URL`    — the API Worker's base URL, e.g. https://techchasers-api.example.workers.dev
 *
 * Typed structurally rather than via `PagesFunction` so the file type-checks
 * before `@cloudflare/workers-types` is installed.
 */

interface ApiServiceBinding {
  fetch(request: Request): Promise<Response>;
}

interface PagesEnv {
  API_URL?: string;
  API_WORKER?: ApiServiceBinding;
}

interface PagesContext {
  request: Request;
  env: PagesEnv;
}

const FALLBACK_API_ORIGIN = 'http://127.0.0.1:8787';

// Headers that describe the hop between the browser and this function, not the
// request itself. Forwarding them corrupts the upstream request.
const REQUEST_HEADERS_TO_DROP = new Set(['host', 'content-length', 'cf-connecting-ip']);

export const onRequest = async ({ request, env }: PagesContext): Promise<Response> => {
  const incoming = new URL(request.url);
  const apiOrigin = (env.API_URL || FALLBACK_API_ORIGIN).replace(/\/$/, '');
  const target = new URL(`${apiOrigin}${incoming.pathname}${incoming.search}`);

  const headers = new Headers();
  request.headers.forEach((value, key) => {
    if (!REQUEST_HEADERS_TO_DROP.has(key.toLowerCase())) headers.set(key, value);
  });

  // Request bodies can only be read once, so pass the original stream through
  // for everything that is allowed to carry one.
  const hasBody = request.method !== 'GET' && request.method !== 'HEAD';

  const upstreamRequest = new Request(target.toString(), {
    method: request.method,
    headers,
    body: hasBody ? request.body : undefined,
    redirect: 'manual',
  });

  const upstream = env.API_WORKER
    ? await env.API_WORKER.fetch(upstreamRequest)
    : await fetch(upstreamRequest);

  // Rebuild the response so `Set-Cookie` survives as multiple headers — a plain
  // `new Response(body, upstream)` can collapse them and drop the session.
  const responseHeaders = new Headers();
  upstream.headers.forEach((value, key) => {
    if (key.toLowerCase() !== 'set-cookie') responseHeaders.set(key, value);
  });

  const upstreamHeaders = upstream.headers as Headers & { getSetCookie?: () => string[] };
  for (const cookie of upstreamHeaders.getSetCookie?.() ?? []) {
    responseHeaders.append('set-cookie', cookie);
  }

  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: responseHeaders,
  });
};
