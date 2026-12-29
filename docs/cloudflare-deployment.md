# Cloudflare deployment

Production runbook for running TechChasers on Cloudflare: the API and its cron
job on a Worker, the database on D1, and the Next.js storefront on Pages.

Read the whole page once before starting. Steps 1–5 happen in order and once;
steps 6–8 can be repeated freely.

```
Browser ──► Cloudflare Pages (Next.js storefront) + functions/api/[[path]].ts
                 │  same-origin fetch('/api/…') proxied to
                 ▼
            Worker `techchasers-api` (Hono, cron)
                 ├─► D1 `techchasers-db`  users, products, orders, settings, …
                 ├─► Upstash Redis       rate limits
                 ├─► Cloudinary          product images
                 ├─► Razorpay            payments + webhook
                 └─► Resend              transactional email
```

The browser only ever talks to the storefront origin. `functions/api/[[path]].ts`
forwards `/api/*` to the Worker, which keeps the session cookie first-party and
removes CORS from the critical path.

Nothing in this document is a secret. Real values go into `worker/.dev.vars`
locally (gitignored) and into `wrangler secret put` in production.

---

## 0. Prerequisites

```bash
node --version          # 20+
npx wrangler --version  # 4.x
npx wrangler login      # opens the browser once
```

You also need:

- the production domain on this Cloudflare account (Pages custom domain);
- a Razorpay account switched to **live** mode;
- a Resend account with a **verified** sending domain;
- an Upstash Redis database with the REST API enabled;
- a Cloudinary account.

MongoDB is not part of the production runtime. `MONGODB_URI` exists only for the
one-time export in step 3.

---

## 1. Create the D1 database

```bash
cd worker
npx wrangler d1 create techchasers-db
```

The command prints a block like:

```toml
[[d1_databases]]
binding = "DB"
database_name = "techchasers-db"
database_id = "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
```

Copy **only the `database_id`** into the existing `d1_databases[0]` entry of
`worker/wrangler.jsonc`, replacing `REPLACE_WITH_D1_DATABASE_ID`:

```jsonc
// worker/wrangler.jsonc
"d1_databases": [
  {
    "binding": "DB",
    "database_name": "techchasers-db",
    "database_id": "<paste the id here>",
    "migrations_dir": "drizzle"
  }
]
```

Keep `binding = "DB"` — every Worker query resolves the database through it.

Verify the binding before touching data:

```bash
npx wrangler d1 execute techchasers-db --remote --command "SELECT 1;"
```

---

## 2. Apply D1 migrations

Never create tables by hand. The SQL files in `worker/drizzle/` are the schema of
record, generated from `worker/src/db/schema.ts`.

```bash
cd worker

# Local database (worker/.wrangler/state)
npm run db:migrate:local

# Production database
npm run db:migrate:remote
```

Both scripts run `wrangler d1 migrations apply techchasers-db --{local,remote}`.
After editing `worker/src/db/schema.ts`, generate the next migration first:

```bash
cd worker
npx drizzle-kit generate
npm run db:migrate:local
npm run db:migrate:remote
```

Confirm what actually landed:

```bash
npx wrangler d1 migrations list techchasers-db --remote
npx wrangler d1 execute techchasers-db --remote --command \
  "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name;"
```

Expect `users`, `categories`, `products`, `pc_components`, `orders`, `settings`
and `d1_migrations`. Re-running is safe: applied migrations are recorded in
`d1_migrations` and skipped.

---

## 3. Optional: import the existing MongoDB data

Skip this on a fresh store. Do it once when replacing a running MongoDB
deployment, so existing customers, orders and catalogue survive the move.

The export preserves every MongoDB `_id` as the D1 `id` and copies bcrypt
password hashes verbatim — **existing users keep their current passwords and can
log in immediately.** No password reset is required.

```bash
# from the repository root; MONGODB_URI must be set in .env
npx tsx --env-file=.env scripts/migrate-mongo-to-d1.ts
```

The script:

- reads `users`, `categories`, `products`, `pccomponents`, `orders`, `settings`;
- writes `worker/drizzle/seed-from-mongo.sql` (gitignored — it contains customer
  data) in dependency order: categories → products → pc_components → users →
  orders → settings;
- emits `INSERT OR REPLACE` statements only, keyed on the MongoDB `_id`, so
  replaying the file is safe;
- rewrites the single-row `settings` table, so the Worker cannot end up with two
  conflicting settings rows;
- skips products without a category and orders without a user (both columns are
  `NOT NULL` in D1) and reports every skip;
- prints row counts, data warnings and the exact import commands.

Review the warnings first. A skipped or NULL `category_id` / `user_id` is a real
data problem — fix it in MongoDB and re-export rather than importing a broken
reference.

Import into the local database and click through the storefront:

```bash
cd worker
npx wrangler d1 execute techchasers-db --local --file=drizzle/seed-from-mongo.sql
npx wrangler d1 execute techchasers-db --local --command "SELECT COUNT(*) FROM products;"
```

Then the production database:

```bash
npx wrangler d1 execute techchasers-db --remote --file=drizzle/seed-from-mongo.sql
npx wrangler d1 execute techchasers-db --remote --command \
  "SELECT (SELECT COUNT(*) FROM products) AS products,
          (SELECT COUNT(*) FROM users)    AS users,
          (SELECT COUNT(*) FROM orders)   AS orders;"
```

Two things worth knowing about the seed file:

- `seed-from-mongo.sql` has no numeric prefix, so `db:migrate:*` never treats it
  as a migration. It is only ever imported with `--file`.
- It is not a migration and not idempotent *by design* beyond the `INSERT OR
  REPLACE` rows: it deletes and rewrites `settings`. Import it once, after the
  schema exists.

After the import:

- log in with an existing admin account to confirm the hashes survived;
- spot-check one order's items, totals and status history in the admin;
- delete `worker/drizzle/seed-from-mongo.sql` from the workstation when done.

---

## 4. Set production secrets on the Worker

Every value below is read from the request `env` in the Worker (see
`worker/src/types/env.ts`). None of them belong in `wrangler.jsonc`, which is
committed.

Run from `worker/`:

```bash
cd worker

for key in \
  JWT_SECRET \
  CRON_SECRET \
  UPSTASH_REDIS_REST_URL \
  UPSTASH_REDIS_REST_TOKEN \
  CLOUDINARY_CLOUD_NAME \
  CLOUDINARY_API_KEY \
  CLOUDINARY_API_SECRET \
  RAZORPAY_KEY_ID \
  RAZORPAY_KEY_SECRET \
  RAZORPAY_WEBHOOK_SECRET \
  RESEND_API_KEY \
  RESEND_FROM \
  RESEND_REPLY_TO \
  RESEND_ORDER_NOTIFICATION_EMAIL
do
  npx wrangler secret put "$key"
done
```

Each iteration prompts once and stores the value encrypted. Paste the live value,
not the test one.

Plain configuration belongs in `worker/wrangler.jsonc` `vars`, not in secrets:

```jsonc
"vars": {
  "ENVIRONMENT": "production",
  "NEXT_PUBLIC_APP_URL": "https://your-domain.com",
  "ALLOWED_ORIGINS": "https://your-domain.com"
}
```

- `ENVIRONMENT` selects production cookie behaviour — it must not stay
  `development`.
- `NEXT_PUBLIC_APP_URL` builds the links inside transactional email.
- `ALLOWED_ORIGINS` is only consulted for cross-origin callers. With the Pages
  Function proxy the browser is same-origin, so this is a safety net: keep it at
  the production origin and never `*`.

Check what exists without revealing values:

```bash
npx wrangler secret list
```

`JWT_SECRET` must be identical to the frontend's `JWT_SECRET` (step 6). If they
differ, the storefront and Worker disagree about every session and users are
logged out on each navigation.

---

## 5. Deploy the Worker

```bash
cd worker
npm run deploy            # wrangler deploy
```

Note the `https://techchasers-api.<account>.workers.dev` URL it prints. Step 6
points the storefront's `/api/*` proxy at it.

Smoke-test it before wiring the frontend:

```bash
curl -i https://techchasers-api.<account>.workers.dev/api/products
curl -i https://techchasers-api.<account>.workers.dev/api/settings
```

Both should return JSON. A `500` usually means a missing secret or an unset
`database_id`; run `npx wrangler tail` and repeat the request to see the error.

The pending-order sweeper is driven by the `triggers.crons` entry already in
`worker/wrangler.jsonc` (`0 3 * * *`). After deploy, confirm the schedule under
**Workers → techchasers-api → Triggers → Cron Events**.

---

## 6. Deploy the Next.js frontend to Cloudflare Pages

### 6a. Environment variables

Set these in **Pages → your project → Settings → Environment variables**, for
both **Production** and **Preview**:

| Variable | Production value | Notes |
| --- | --- | --- |
| `API_URL` | `https://techchasers-api.<account>.workers.dev` | Server-side base URL. Read by `functions/api/[[path]].ts` to proxy `/api/*`. |
| `JWT_SECRET` | same as the Worker | Mark as **secret** and **encrypt**. |
| `NEXT_PUBLIC_APP_URL` | `https://your-domain.com` | Canonical URLs, sitemap, email links. |
| `NEXT_PUBLIC_RAZORPAY_KEY_ID` | `rzp_live_…` | Public. Must match the Worker's `RAZORPAY_KEY_ID`. |
| `NEXT_PUBLIC_API_URL` | **leave unset** | Setting it makes the browser call the Worker cross-origin: you then also need `ALLOWED_ORIGINS` on the Worker and a rebuild. Leave it empty to stay same-origin. |

Do **not** add `MONGODB_URI` to Pages — the frontend no longer talks to MongoDB.

Redeploy after changing any `NEXT_PUBLIC_*` value: it is baked into the bundle at
build time and cannot be updated in place.

### 6b. Build and deploy

The storefront needs a Next.js → Cloudflare build. Two supported shapes exist in
this repository; pick one and stay with it.

**Option A — Pages with `@cloudflare/next-on-pages` (uses `functions/`)**

```bash
npm i -D @cloudflare/next-on-pages
npx @cloudflare/next-on-pages
npx wrangler pages deploy .vercel/output/static --project-name techchasers
```

Or connect the repository in the Pages dashboard and use:

| Setting | Value |
| --- | --- |
| Framework preset | Next.js |
| Build command | `npx @cloudflare/next-on-pages` |
| Build output directory | `.vercel/output/static` |
| Node version | 20 |

`functions/api/[[path]].ts` is picked up automatically from the repository root
and becomes the `/api/*` route of the Pages project. It prefers an `API_WORKER`
service binding when one is configured and otherwise proxies to `API_URL`.

**Option B — OpenNext Worker (uses `open-next.config.ts` + root `wrangler.jsonc`)**

This deploys the storefront as its own Worker with static assets instead of a
Pages project. Use it only if you deliberately skip Pages; the `/api/*` proxy in
`functions/` is Pages-only, so configure either a Worker route on the same zone
or a cross-origin `NEXT_PUBLIC_API_URL`.

```bash
npm i -D @opennextjs/cloudflare wrangler
npx opennextjs-cloudflare build
npx wrangler deploy           # root wrangler.jsonc: techchasers-web
```

### 6c. Custom domain

1. **Pages → your project → Custom domains → Set up a domain**, enter
   `your-domain.com`. If the zone is on this account the DNS record is created
   for you; otherwise add the `CNAME` shown.
2. Add `www` as a second custom domain and keep one redirect rule to the apex (or
   the reverse), so the session cookie is never split across two hostnames.
3. Set `NEXT_PUBLIC_APP_URL` on Pages and the Worker `vars` to the final origin,
   then redeploy both.
4. With Option B, attach `your-domain.com/api/*` to the `techchasers-api` Worker
   instead of using the Pages Function.

---

## 7. Pre-production swap checklist

These values work locally and fail, silently or loudly, in production. Check
every one before announcing the launch.

- [ ] **Razorpay keys** — Worker `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` and
      Pages `NEXT_PUBLIC_RAZORPAY_KEY_ID` are all `rzp_live_*`, and the two ids
      match. `rzp_test_*` takes no money.
- [ ] **Razorpay webhook** — a live-mode endpoint points at
      `https://techchasers-api.<account>.workers.dev/api/webhooks/razorpay`, and
      `RAZORPAY_WEBHOOK_SECRET` is the secret from *that* endpoint. A test-mode
      secret rejects live payloads.
- [ ] **`NEXT_PUBLIC_APP_URL`** — the final `https://` origin, no trailing slash,
      on both Pages and the Worker. Wrong values leak into emails, sitemap and
      canonical tags.
- [ ] **`ALLOWED_ORIGINS`** — the production origin only. No `localhost`, no `*`,
      no trailing slash.
- [ ] **`API_URL` on Pages** — the deployed Worker URL, not
      `127.0.0.1:8787`. A stale value makes every page render empty.
- [ ] **`NEXT_PUBLIC_API_URL`** — unset, unless you knowingly chose the
      cross-origin shape; if set it must be an `https://` origin allow-listed in
      the Worker.
- [ ] **`CRON_SECRET`** — freshly generated for production
      (`openssl rand -base64 32`). Never reuse the value from `.env`.
- [ ] **`JWT_SECRET`** — identical on the Worker and Pages, freshly generated for
      production. Changing it logs every user out.
- [ ] **Upstash Redis** — `UPSTASH_REDIS_REST_URL` and
      `UPSTASH_REDIS_REST_TOKEN` are set. Without them rate limiting degrades to
      per-isolate memory and stops working once traffic hits two isolates.
- [ ] **`RESEND_FROM`** — a sender on a domain *verified* in Resend. An
      unverified domain is rejected and every transactional email is lost.
- [ ] **`RESEND_API_KEY`**, `RESEND_REPLY_TO`,
      `RESEND_ORDER_NOTIFICATION_EMAIL` — production values, verified with a real
      COD order.
- [ ] **Cloudinary** — `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`,
      `CLOUDINARY_API_SECRET`; the key needs upload permission.
- [ ] **`ENVIRONMENT=production`** in the Worker `vars`.
- [ ] **No MongoDB variables** anywhere in the production configuration.
- [ ] **`worker/.dev.vars` and `worker/drizzle/seed-from-mongo.sql` are not
      committed** — both are gitignored; confirm with `git status --short`.

---

## 8. Post-deploy verification

1. `curl -i https://your-domain.com/` returns the storefront.
2. `curl -i https://your-domain.com/api/products` returns JSON, not the HTML
   page — that is the Pages Function proxy working.
3. Register a new account, log in, reload: the session survives.
4. Add to cart, check out with a low-value live payment, confirm the order
   appears in the admin with the Razorpay payment id recorded.
5. Place a COD order and confirm Resend delivers both the customer confirmation
   and the internal notification.
6. Upload a product image in the admin and confirm Cloudinary returns a URL.
7. Confirm the webhook: Razorpay dashboard → event log shows `200` for
   `payment.captured`.
8. `npx wrangler tail` during all of the above; leave it running for the first
   hour of real traffic.

## 9. Rolling back

- **Worker**: `npx wrangler deployments list`, then
  `npx wrangler rollback [deployment-id]`.
- **Pages**: redeploy a previous successful build from the Pages deployment list.
- **D1**: there is no automatic undo. Take a backup before any destructive step:
  `npx wrangler d1 export techchasers-db --remote --output=backup.sql`.
  Schema changes roll forward with a new migration, never backwards.

## Troubleshooting

| Symptom | Cause |
| --- | --- |
| Pages build fails on `/api` routes | The build is static-only. Dynamic `[slug]` and authed routes need the Next adapter (Option A or B), not a static export. |
| Storefront renders, all API calls 500 | `API_URL` on Pages points at `localhost`, or the Worker is not deployed. |
| `D1_ERROR: no such table` | Migrations were applied to the other database — check `--local` vs `--remote`. |
| Redirect loop on login | `JWT_SECRET` differs between Pages and Worker. |
| 401 on admin routes after migration | `role` was not imported — `SELECT role, COUNT(*) FROM users GROUP BY role;`. |
| Rate limiting never triggers | Upstash secrets missing, so the limiter falls back to per-isolate memory. |
| Emails silently absent | Unverified `RESEND_FROM` domain; `wrangler tail` shows the Resend error body. |
| Checkout opens in test mode | `NEXT_PUBLIC_RAZORPAY_KEY_ID` is still `rzp_test_*`, or the frontend was not rebuilt. |
| `wrangler d1 migrations apply` complains about a filename | A stray non-migration `.sql` in `worker/drizzle/`. Only `NNNN_name.sql` files are migrations; move the seed file out before applying. |
