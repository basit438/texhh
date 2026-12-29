import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { AppEnv, Env } from './types/env';
import { expirePendingOrders } from './lib/pendingOrders';
import auth from './routes/auth';
import products from './routes/products';
import categories from './routes/categories';
import pcComponents from './routes/pcComponents';
import cart from './routes/cart';
import orders from './routes/orders';
import payment from './routes/payment';
import settings from './routes/settings';
import upload from './routes/upload';
import admin from './routes/admin';
import cron from './routes/cron';
import storefront from './routes/storefront';

const app = new Hono<AppEnv>();

/** Origins that are always allowed, regardless of configuration. */
const STATIC_ORIGINS = ['http://localhost:3000', 'http://127.0.0.1:3000'];

function splitOrigins(value: string | undefined): string[] {
  if (!value) return [];
  return value
    .split(',')
    .map((origin) => origin.trim().replace(/\/$/, ''))
    .filter(Boolean);
}

/** The Cloudflare Pages project name, when one can be inferred. */
function pagesProject(env: Env): string | null {
  // `CF_PAGES_URL` is injected by Pages builds but is not part of the typed
  // binding set, so it is read through a narrow cast.
  const pagesUrl = (env as unknown as Record<string, string | undefined>).CF_PAGES_URL;
  const candidates = [pagesUrl, env.NEXT_PUBLIC_APP_URL];

  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      const host = new URL(candidate).hostname;
      if (!host.endsWith('.pages.dev')) continue;
      const project = host.slice(0, -'.pages.dev'.length).split('.').pop();
      if (project) return project;
    } catch {
      // A malformed URL must not break CORS for everyone else.
    }
  }

  return null;
}

function isAllowedOrigin(origin: string, env: Env): boolean {
  if (STATIC_ORIGINS.includes(origin)) return true;

  const configured = [
    ...splitOrigins(env.NEXT_PUBLIC_APP_URL),
    ...splitOrigins(env.ALLOWED_ORIGINS),
  ];
  if (configured.includes(origin)) return true;

  let host: string;
  try {
    host = new URL(origin).hostname;
  } catch {
    return false;
  }

  if (!host.endsWith('.pages.dev')) return false;

  const project = pagesProject(env);
  // Without a known project the preview hostnames cannot be checked, so a
  // pages.dev origin is accepted rather than blocking preview deployments.
  if (!project) return true;

  return host === `${project}.pages.dev` || host.endsWith(`.${project}.pages.dev`);
}

app.use(
  '/api/*',
  cors({
    origin: (origin, c) => (origin && isAllowedOrigin(origin, c.env) ? origin : undefined),
    credentials: true,
    allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization', 'x-razorpay-signature'],
    exposeHeaders: ['Retry-After'],
    maxAge: 86400,
  })
);

app.get('/api/health', (c) =>
  c.json({ ok: true, runtime: 'cloudflare-workers', timestamp: new Date().toISOString() })
);

app.route('/api/auth', auth);
app.route('/api/products', products);
app.route('/api/categories', categories);
app.route('/api/pc-components', pcComponents);
app.route('/api/cart', cart);
app.route('/api/orders', orders);
app.route('/api/payment', payment);
app.route('/api/settings', settings);
app.route('/api/upload', upload);
app.route('/api/admin', admin);
app.route('/api/cron', cron);
app.route('/api/storefront', storefront);

app.notFound((c) => c.json({ success: false, error: 'Not found' }, 404));

app.onError((error, c) => {
  console.error('Unhandled worker error:', error);
  return c.json({ success: false, error: 'Internal server error' }, 500);
});

export default {
  fetch: app.fetch,
  async scheduled(
    _controller: ScheduledController,
    env: Env,
    ctx: ExecutionContext
  ): Promise<void> {
    ctx.waitUntil(expirePendingOrders(env));
  },
};
