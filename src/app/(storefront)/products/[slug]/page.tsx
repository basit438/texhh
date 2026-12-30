import type { Metadata } from 'next';
import Link from 'next/link';
import { cache } from 'react';
import type { IProduct } from '@/types';
import ProductDetail from './ProductDetail';
import styles from './productDetail.module.css';
import { apiUrl } from '@/lib/api';
import { absoluteUrl, jsonLd } from '@/lib/seo';

type PageProps = {
  params: Promise<{ slug: string }>;
};

// Deduplicate the public read across metadata, JSON-LD and the purchase UI for this request.
const getProduct = cache(async (slug: string): Promise<IProduct | null | undefined> => {
  try {
    const res = await fetch(apiUrl(`/api/products/${encodeURIComponent(slug)}`), {
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return res.status === 404 ? null : undefined;

    const body = await res.json();
    const product = (body?.data ?? null) as IProduct | null;
    // The API hides unpublished products from shoppers, but never index one if
    // an admin-preview response leaks through here.
    if (!product || product.isActive === false) return null;
    return product;
  } catch {
    return undefined;
  }
});

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const product = await getProduct(slug);

  if (!product) {
    return {
      title: product === null ? 'Product not found' : 'Product unavailable',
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

export default async function ProductPage({ params }: PageProps) {
  const { slug } = await params;
  const product = await getProduct(slug);

  if (!product) {
    const unavailable = product === undefined;
    return (
      <div className="container">
        <div className={styles.notFound}>
          <h1 className={styles.notFoundTitle}>{unavailable ? 'Product unavailable' : 'Product not found'}</h1>
          <p className={styles.notFoundText}>
            {unavailable ? 'We couldn’t load the details. Please try again.' : 'This product may have been removed or renamed.'}
          </p>
          <div className={styles.notFoundActions}>
            {unavailable && <Link href={`/products/${encodeURIComponent(slug)}`} className={styles.notFoundBtn}>Try again</Link>}
            <Link href="/products" className={styles.notFoundBtn}>View products</Link>
          </div>
        </div>
      </div>
    );
  }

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
      ...(product.specifications?.Condition === 'New'
        ? { itemCondition: 'https://schema.org/NewCondition' }
        : {}),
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
      <ProductDetail key={product._id} product={product} />
    </>
  );
}
