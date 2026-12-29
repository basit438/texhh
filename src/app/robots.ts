import type { MetadataRoute } from 'next';
import { absoluteUrl } from '@/lib/seo';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      // Prefix matches without the trailing slash block both `/cart` and
      // `/cart/...`. `/search` is intentionally crawlable so its `noindex`
      // meta tag can be read; a blocked URL hides that signal.
      disallow: ['/admin', '/account', '/api', '/auth', '/cart', '/checkout'],
    },
    sitemap: absoluteUrl('/sitemap.xml'),
  };
}
