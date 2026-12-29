import type { Metadata } from 'next';
import { apiUrl } from '@/lib/api';
import { absoluteUrl, jsonLd } from '@/lib/seo';

type PageProps = {
  children: React.ReactNode;
  params: Promise<{ slug: string }>;
};

type SeoProduct = {
  _id: string;
  name: string;
  slug: string;
  brand: string;
  description: string;
  shortDescription: string;
  price: number;
  comparePrice?: number;
  images?: string[];
  stock: number;
  rating?: number;
  reviewCount?: number;
  isActive?: boolean;
  category?: { _id: string; name: string; slug: string } | string;
};

/** Metadata and structured data come from the API; a miss renders no SEO shell. */
async function getProduct(slug: string): Promise<SeoProduct | null> {
  try {
    const res = await fetch(apiUrl(`/api/products/${encodeURIComponent(slug)}`), {
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;

    const body = await res.json();
    const product = (body?.data ?? null) as SeoProduct | null;
    // The API hides unpublished products from shoppers, but never index one if
    // an admin-preview response leaks through here.
    if (!product || product.isActive === false) return null;
    return product;
  } catch {
    return null;
  }
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const product = await getProduct(slug);

  // A missing or unpublished product must never be indexed — the page still
  // renders its client-side not-found state.
  if (!product) {
    return {
      title: 'Product not found',
      robots: { index: false, follow: false },
    };
  }

  // The root layout applies the "%s | TechChasers" template, so the page title
  // must not repeat the suffix. Social cards get the full form explicitly.
  const title = product.name;
  const socialTitle = `${product.name} | TechChasers`;
  const description = product.shortDescription || product.description || `${product.name} at TechChasers.`;
  const image = product.images?.[0];
  const canonical = absoluteUrl(`/products/${product.slug}`);

  return {
    title,
    description,
    alternates: { canonical },
    openGraph: {
      title: socialTitle,
      description,
      url: canonical,
      siteName: 'TechChasers',
      locale: 'en_IN',
      type: 'website',
      ...(image ? { images: [{ url: image, alt: product.name }] } : {}),
    },
    twitter: {
      card: image ? 'summary_large_image' : 'summary',
      title: socialTitle,
      description,
      ...(image ? { images: [image] } : {}),
    },
    robots: { index: true, follow: true },
  };
}

export default async function ProductSeoLayout({ children, params }: PageProps) {
  const { slug } = await params;
  const product = await getProduct(slug);

  if (!product) return children;

  const url = absoluteUrl(`/products/${product.slug}`);
  const categoryName =
    product.category && typeof product.category === 'object' ? product.category.name : null;
  const categorySlug =
    product.category && typeof product.category === 'object' ? product.category.slug : null;

  // aggregateRating is only emitted when real reviews back it up; a 0/0 pair
  // would be a fabricated rating and is withheld by Google.
  const hasRating =
    typeof product.rating === 'number' &&
    typeof product.reviewCount === 'number' &&
    product.reviewCount > 0 &&
    product.rating > 0;

  const structuredData = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.name,
    description: product.shortDescription || product.description,
    sku: product._id,
    brand: { '@type': 'Brand', name: product.brand || 'TechChasers' },
    image: product.images || [],
    offers: {
      '@type': 'Offer',
      url,
      priceCurrency: 'INR',
      price: product.price.toFixed(2),
      availability: product.stock > 0
        ? 'https://schema.org/InStock'
        : 'https://schema.org/OutOfStock',
      itemCondition: 'https://schema.org/NewCondition',
    },
    ...(hasRating
      ? {
          aggregateRating: {
            '@type': 'AggregateRating',
            ratingValue: product.rating,
            reviewCount: product.reviewCount,
          },
        }
      : {}),
  };

  // Breadcrumb items are filtered so a missing category never emits an empty
  // ListItem or a broken `item` URL.
  const breadcrumbItems = [
    { name: 'Home', item: absoluteUrl('/') },
    { name: 'Products', item: absoluteUrl('/products') },
    ...(categoryName && categorySlug
      ? [{ name: categoryName, item: absoluteUrl(`/products?category=${categorySlug}`) }]
      : []),
    { name: product.name, item: url },
  ].map((entry, index) => ({
    '@type': 'ListItem',
    position: index + 1,
    name: entry.name,
    item: entry.item,
  }));

  const breadcrumbData = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: breadcrumbItems,
  };

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(structuredData) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(breadcrumbData) }} />
      {children}
    </>
  );
}
