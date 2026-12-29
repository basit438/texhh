import { err, ok, tryCatchAsync, type ApiError, type Result } from './result';

/**
 * One place that decides where the backend API lives, plus typed `Result`
 * helpers and an in-memory TTL + in-flight deduplication cache for public GET
 * reads so the storefront stays fast and minimizes Worker/D1 requests.
 */

const LOCAL_API_ORIGIN = 'http://127.0.0.1:8787';
const DEFAULT_TIMEOUT_MS = 15_000;

function withoutTrailingSlash(value: string): string {
  return value.replace(/\/$/, '');
}

export function getApiBaseUrl(): string {
  if (typeof window === 'undefined') {
    return withoutTrailingSlash(
      process.env.API_URL || process.env.NEXT_PUBLIC_API_URL || LOCAL_API_ORIGIN,
    );
  }
  // An empty base means "same origin": the browser calls `/api/...` and the
  // rewrite (dev) or the custom-domain Worker route (production) forwards it.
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
  if (!response.ok) throw new Error('List unavailable');
  const body = await response.json();
  if (!Array.isArray(body.data)) throw new Error('Invalid list response');
  return body;
}

interface RawErrorPayload {
  error?: string;
  message?: string;
  code?: string;
  email?: string;
  retryAfter?: number;
}

function classifyHttpError(
  status: number,
  payload: RawErrorPayload | null,
  retryAfterHeader: string | null,
): ApiError {
  const message =
    payload?.error ||
    payload?.message ||
    (status >= 500
      ? 'Something went wrong on our end. Please try again shortly.'
      : 'Request could not be completed.');

  const serverCode = payload?.code;
  const parsedRetry =
    typeof payload?.retryAfter === 'number'
      ? payload.retryAfter
      : retryAfterHeader
        ? Number.parseInt(retryAfterHeader, 10) || undefined
        : undefined;

  if (serverCode === 'EMAIL_NOT_VERIFIED') {
    return { code: 'EMAIL_NOT_VERIFIED', message, email: payload?.email, status };
  }
  if (serverCode === 'TOKEN_EXPIRED' || status === 410) {
    return { code: 'TOKEN_EXPIRED', message, email: payload?.email, status };
  }
  if (serverCode === 'INVALID_TOKEN') {
    return { code: 'INVALID_TOKEN', message, status };
  }
  if (serverCode === 'EMAIL_SEND_FAILED') {
    return { code: 'EMAIL_SEND_FAILED', message, status };
  }
  if (status === 429) {
    return { code: 'RATE_LIMITED', message, retryAfter: parsedRetry, status: 429 };
  }
  if (status === 401) {
    return { code: 'UNAUTHORIZED', message, status: 401 };
  }
  if (status === 403) {
    return { code: 'FORBIDDEN', message, status: 403 };
  }
  if (status === 404) {
    return { code: 'NOT_FOUND', message, status: 404 };
  }
  if (status === 409) {
    return { code: 'CONFLICT', message, status: 409 };
  }
  if (status === 400 || status === 422) {
    return { code: 'VALIDATION_ERROR', message, status };
  }
  return { code: 'SERVER_ERROR', message, status };
}

export interface ApiRequestOptions extends RequestInit {
  /** Abort timeout in milliseconds. Defaults to 15s. */
  timeoutMs?: number;
}

/**
 * Typed JSON API request returning `Result<T, ApiError>` instead of throwing.
 * Handles network loss, timeouts, non-JSON error bodies, and structured Worker error codes.
 */
export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<Result<T, ApiError>> {
  const { timeoutMs = DEFAULT_TIMEOUT_MS, signal: externalSignal, ...init } = options;

  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      return err({ code: 'ABORTED', message: 'Request cancelled' });
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const timer =
    timeoutMs > 0
      ? setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, timeoutMs)
      : null;

  const fetchResult = await tryCatchAsync(
    () => apiFetch(path, { ...init, signal: controller.signal }),
    (error): ApiError => {
      if (timedOut) {
        return {
          code: 'TIMEOUT_ERROR',
          message: 'The request took too long. Please check your connection and try again.',
        };
      }
      if (error instanceof DOMException && error.name === 'AbortError') {
        return { code: 'ABORTED', message: 'Request cancelled' };
      }
      return {
        code: 'NETWORK_ERROR',
        message: 'Could not reach the server. Please check your internet connection.',
      };
    },
  );

  if (timer) clearTimeout(timer);
  if (externalSignal) externalSignal.removeEventListener('abort', onExternalAbort);

  if (!fetchResult.ok) return fetchResult;

  const response = fetchResult.value;
  const parseResult = await tryCatchAsync(
    async () => {
      const text = await response.text();
      return text ? (JSON.parse(text) as T & RawErrorPayload) : ({} as T & RawErrorPayload);
    },
    (): ApiError => ({
      code: 'PARSE_ERROR',
      message: 'Received an unexpected response from the server.',
      status: response.status,
    }),
  );

  if (!parseResult.ok) {
    if (!response.ok) {
      return err(classifyHttpError(response.status, null, response.headers.get('Retry-After')));
    }
    return parseResult;
  }

  const body = parseResult.value;
  if (!response.ok || (typeof body === 'object' && body !== null && 'success' in body && (body as { success?: boolean }).success === false)) {
    return err(classifyHttpError(response.status, body, response.headers.get('Retry-After')));
  }

  return ok(body as T);
}

// ---------------------------------------------------------------------------
// Client-side TTL + in-flight request deduplication cache for public GETs
// ---------------------------------------------------------------------------

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const MAX_CACHE_ENTRIES = 120;
const responseCache = new Map<string, CacheEntry<unknown>>();
const inFlightRequests = new Map<string, Promise<Result<unknown, ApiError>>>();

function pruneCacheIfNeeded() {
  if (responseCache.size <= MAX_CACHE_ENTRIES) return;
  const now = Date.now();
  for (const [key, entry] of responseCache.entries()) {
    if (entry.expiresAt <= now) responseCache.delete(key);
  }
  while (responseCache.size > MAX_CACHE_ENTRIES) {
    const oldestKey = responseCache.keys().next().value;
    if (!oldestKey) break;
    responseCache.delete(oldestKey);
  }
}

export interface CachedRequestOptions {
  /** Time-to-live in milliseconds. Defaults to 60s. */
  ttlMs?: number;
  /** Skip cached copy and refresh from the server. */
  force?: boolean;
  timeoutMs?: number;
}

/**
 * Cached & deduplicated GET request for public read-only endpoints
 * (`/api/categories`, `/api/settings`, `/api/products`, `/api/pc-components`).
 *
 * Simultaneous mounts (e.g. Header + ProductsContent both asking for
 * `/api/categories`) share a single network round-trip.
 */
export async function cachedApiRequest<T>(
  path: string,
  options: CachedRequestOptions = {},
): Promise<Result<T, ApiError>> {
  const { ttlMs = 60_000, force = false, timeoutMs } = options;

  // Never share client cache across SSR requests.
  if (typeof window === 'undefined') {
    return apiRequest<T>(path, { method: 'GET', timeoutMs });
  }

  if (!force) {
    const cached = responseCache.get(path);
    if (cached && cached.expiresAt > Date.now()) {
      return ok(cached.value as T);
    }
  }

  const existing = inFlightRequests.get(path);
  if (existing) {
    return (await existing) as Result<T, ApiError>;
  }

  const promise = apiRequest<T>(path, { method: 'GET', timeoutMs }).then((result) => {
    inFlightRequests.delete(path);
    if (result.ok) {
      responseCache.set(path, { value: result.value, expiresAt: Date.now() + ttlMs });
      pruneCacheIfNeeded();
    }
    return result;
  });

  inFlightRequests.set(path, promise as Promise<Result<unknown, ApiError>>);
  return promise;
}

/** Clears cached entries matching a path prefix (or everything when omitted). */
export function invalidateApiCache(prefix?: string): void {
  if (!prefix) {
    responseCache.clear();
    return;
  }
  for (const key of responseCache.keys()) {
    if (key.startsWith(prefix)) responseCache.delete(key);
  }
}
