import type { NextConfig } from "next";

const isDevelopment = process.env.NODE_ENV === "development";

// Where the API Worker lives. In development this is the local Wrangler server;
// in a deployment it is set through the environment. Only used server-side —
// the browser always calls same-origin `/api/...` unless NEXT_PUBLIC_API_URL is
// set at build time.
const apiOrigin = (process.env.API_URL || "http://127.0.0.1:8787").replace(/\/$/, "");

// A cross-origin browser API is only possible when NEXT_PUBLIC_API_URL is baked
// into the bundle; it has to be allow-listed in `connect-src` or the Worker
// fetch is blocked. Same-origin `/api/...` is already covered by 'self'.
const publicApiOrigin = (() => {
  const configured = process.env.NEXT_PUBLIC_API_URL;
  if (!configured) return null;
  try {
    return new URL(configured).origin;
  } catch {
    return null;
  }
})();

const connectSrc = [
  "'self'",
  "https://*.razorpay.com",
  "https://api.cloudinary.com",
  ...(publicApiOrigin ? [publicApiOrigin] : []),
].join(" ");

// Content-Security-Policy tuned to the app's third parties (Razorpay checkout,
// Cloudinary/Unsplash images, Google Fonts). Enforced — if a legitimate third party
// is added later it has to be listed here or the browser will block it.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDevelopment ? " 'unsafe-eval'" : ""} https://checkout.razorpay.com`,
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: https://res.cloudinary.com https://images.unsplash.com https://cdn.pixabay.com",
  "frame-src https://checkout.razorpay.com https://api.razorpay.com https://*.razorpay.com",
  `connect-src ${connectSrc}`,
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "form-action 'self'",
].join("; ");

const securityHeaders = [
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=()",
  },
  { key: "Content-Security-Policy", value: csp },
];

const nextConfig: NextConfig = {
  // The development server is intentionally reachable through the configured
  // Cloudflare Tunnel. Next blocks its client/HMR resources for forwarded
  // hostnames unless they are explicitly trusted.
  allowedDevOrigins: ["test.sajidbanday.me"],
  // Cloudflare has no Next.js Image Optimization server, so images are served
  // as authored. `remotePatterns` still documents which hosts are expected.
  images: {
    unoptimized: true,
    remotePatterns: [
      { protocol: "https", hostname: "images.unsplash.com" },
      { protocol: "https", hostname: "res.cloudinary.com" },
      { protocol: "https", hostname: "cdn.pixabay.com" },
    ],
  },
  async rewrites() {
    // `beforeFiles` runs ahead of filesystem routes, so a leftover route handler
    // under `src/app/api` can never shadow the Worker during development.
    if (!isDevelopment && !process.env.API_URL) return { beforeFiles: [], afterFiles: [], fallback: [] };

    return {
      beforeFiles: [
        { source: "/api/:path*", destination: `${apiOrigin}/api/:path*` },
      ],
      afterFiles: [],
      fallback: [],
    };
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
