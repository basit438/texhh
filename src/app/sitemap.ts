import type { MetadataRoute } from 'next';
import { apiUrl } from '@/lib/api';
import { absoluteUrl } from '@/lib/seo';

export const revalidate = 3600;

type SlugEntry = { slug: string; updatedAt?: string };

// The catalog listing is paginated, so the sitemap walks pages until the API
// reports the last one. The cap keeps a broken `totalPages` from looping.
const SITEMAP_PAGE_SIZE = 100;
const MAX_SITEMAP_PAGES = 25;

// Only canonical, indexable URLs belong in a sitemap. `/categories/:slug` is a
// pure redirect to `/products?category=…`, so it is deliberately absent.
const staticPages: MetadataRoute.Sitemap = [
  { url: absoluteUrl('/'), changeFrequency: 'weekly', priority: 1 },
  { url: absoluteUrl('/products'), changeFrequency: 'daily', priority: 0.9 },
  { url: absoluteUrl('/pc-builder'), changeFrequency: 'weekly', priority: 0.7 },
  { url: absoluteUrl('/policies/terms'), changeFrequency: 'yearly', priority: 0.3 },
  { url: absoluteUrl('/policies/privacy'), changeFrequency: 'yearly', priority: 0.3 },
  { url: absoluteUrl('/policies/shipping'), changeFrequency: 'yearly', priority: 0.3 },
  { url: absoluteUrl('/policies/refunds'), changeFrequency: 'yearly', priority: 0.3 },
  { url: absoluteUrl('/policies/contact'), changeFrequency: 'yearly', priority: 0.3 },
];

async function getActiveProducts(): Promise<SlugEntry[] | null> {
  const products: SlugEntry[] = [];

  for (let page = 1; page <= MAX_SITEMAP_PAGES; page += 1) {
    try {
      const res = await fetch(
        apiUrl(`/api/products?page=${page}&limit=${SITEMAP_PAGE_SIZE}`),
        { signal: AbortSignal.timeout(8000) }
      );
      if (!res.ok) return products.length > 0 ? products : null;

      const body = await res.json();
      const batch = (body?.data ?? []) as SlugEntry[];
      products.push(...batch);

      const totalPages = Number(body?.pagination?.totalPages ?? 1);
      if (batch.length === 0 || page >= totalPages) break;
    } catch {
      return products.length > 0 ? products : null;
    }
  }

  return products;
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const products = await getActiveProducts();

  // An unreachable API during a build still produces a valid sitemap of the
  // static routes rather than failing the build.
  if (!products) {
    console.error('Sitemap generation degraded: the catalog API was unreachable.');
    return staticPages;
  }

  return [
    ...staticPages,
    ...products.map((product) => ({
      url: absoluteUrl(`/products/${product.slug}`),
      lastModified: product.updatedAt,
      changeFrequency: 'weekly' as const,
      priority: 0.8,
    })),
  ];
}
