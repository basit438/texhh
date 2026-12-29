/**
 * OpenNext / Cloudflare configuration for the storefront Worker.
 *
 * Consumed by `opennextjs-cloudflare build | preview | deploy`. It is written as
 * a plain object with the same shape `defineCloudflareConfig()` from
 * `@opennextjs/cloudflare` returns, so it type-checks (and `next build` passes)
 * before that package is installed. Once it is installed you can replace the
 * object with `export default defineCloudflareConfig()` and get identical
 * behaviour.
 *
 * The defaults are deliberate:
 * - `dummy` caches mean no ISR/queue storage is configured yet. Add R2 (or D1)
 *   bindings in `wrangler.jsonc` and swap the cache names before relying on ISR.
 * - `middleware.external` runs `src/proxy.ts` in its own entry so the admin and
 *   account route guards keep working on Cloudflare's edge runtime.
 */

const override = {
  wrapper: "cloudflare-node",
  converter: "edge",
  proxyExternalRequest: "fetch",
  incrementalCache: "dummy",
  tagCache: "dummy",
  queue: "dummy",
} as const;

const config = {
  default: { override },
  middleware: {
    external: true,
    override: { ...override, wrapper: "cloudflare-edge" },
  },
  edgeExternals: ["node:crypto"],
};

export default config;
