import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import hero from "@/components/storefront/HeroBanner.module.css";
import HeroBanner from "@/components/storefront/HeroBanner";
import PopularRail from "./PopularRail";
import ProductCard from "@/components/storefront/ProductCard";
import CategoryCard from "@/components/storefront/CategoryCard";
import { apiUrl } from "@/lib/api";
import { DEFAULT_SETTINGS, type StoreSettings } from "@/lib/storeSettings";
import { formatPrice } from "@/lib/utils";
import { SITE_URL } from "@/lib/seo";
import type { IProduct, ICategory } from "@/types";
import styles from "./page.module.css";

export const dynamic = "force-dynamic";
export const revalidate = 60;

const HOME_TITLE = "TechChasers — Precision Electronics & PC Parts";
const HOME_DESCRIPTION =
  "Shop premium electronics, flagship smartphones, laptops, and custom PC parts at TechChasers, with compatibility-checked PC builds and fast delivery across India.";

export const metadata: Metadata = {
  title: {
    absolute: HOME_TITLE,
  },
  description: HOME_DESCRIPTION,
  alternates: { canonical: "/" },
  openGraph: {
    title: HOME_TITLE,
    description: HOME_DESCRIPTION,
    url: SITE_URL,
    siteName: "TechChasers",
    locale: "en_IN",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: HOME_TITLE,
    description: HOME_DESCRIPTION,
  },
};

interface HomeData {
  heroProduct: IProduct | null;
  popularProducts: IProduct[];
  categories: (ICategory & { productCount: number })[];
  componentCount: number;
  settings: StoreSettings;
  unavailable?: boolean;
}

const EMPTY_HOME: HomeData = {
  heroProduct: null,
  popularProducts: [],
  categories: [],
  componentCount: 0,
  settings: DEFAULT_SETTINGS,
  unavailable: true,
};

/**
 * The API owns the homepage composition (hero pick, curated collection, category
 * counts), so this is one request rather than five queries. A build or deploy
 * where the Worker is unreachable renders the empty state instead of failing.
 */
async function getHomeData(): Promise<HomeData> {
  try {
    const res = await fetch(apiUrl("/api/storefront/home"), {
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return EMPTY_HOME;

    const body = await res.json();
    const payload = (body?.data ?? body) as Partial<HomeData> | null;
    if (!payload) return EMPTY_HOME;

    return {
      heroProduct: payload.heroProduct ?? null,
      popularProducts: (payload.popularProducts ?? []).filter(p => p._id !== payload.heroProduct?._id),
      categories: payload.categories ?? [],
      componentCount: payload.componentCount ?? 0,
      settings: { ...DEFAULT_SETTINGS, ...(payload.settings ?? {}) },
    };
  } catch {
    return EMPTY_HOME;
  }
}

export default function HomePage() {
  return (
    <Suspense fallback={
      <div className={styles.home} role="status">
        <span className="sr-only">Loading storefront…</span>
        <div className={`${hero.stage} ${styles.loadingStage}`} aria-hidden="true">
          <div className={hero.copy}>
            <span className="skeleton" />
            <span className="skeleton" />
            <span className="skeleton" />
          </div>
          <div className={`skeleton ${styles.loadingPhoto}`} />
        </div>
      </div>
    }>
      <Storefront />
    </Suspense>
  );
}

async function Storefront() {
  const { heroProduct, popularProducts, categories, componentCount, settings, unavailable } =
    await getHomeData();

  return (
    <div className={styles.home}>
      {/* 1. Featured product */}
      <HeroBanner product={heroProduct} />

      <nav className={`container ${styles.assuranceLine}`} aria-label="Shopping help">
        <Link href="/policies/shipping">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
            <path d="M4 18H1V5h13v13H8m6-10h5l4 5v5h-3m-4 0h-2"/><circle cx="6" cy="18" r="2"/><circle cx="18" cy="18" r="2"/>
          </svg>
          {unavailable ? "Shipping information" : settings.freeShippingThreshold ? `Free shipping from ${formatPrice(settings.freeShippingThreshold)}` : "Free shipping"}
        </Link>
        <Link href="/policies/refunds">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M3 10a9 9 0 1 1 1 7M3 4v6h6"/>
          </svg>
          Returns &amp; refunds
        </Link>
        <Link href="/account">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden="true">
            <path d="m12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5m-9 5v10M7.5 4.5l9 5"/>
          </svg>
          Track your order
        </Link>
        <Link href="/policies/contact">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden="true">
            <path d="M3 12a9 9 0 0 1 18 0v4a5 5 0 0 1-5 5h-4M3 12h4v6H5a2 2 0 0 1-2-2zm18 0h-4v6h3"/>
          </svg>
          Help &amp; support
        </Link>
      </nav>

      {unavailable && (
        <p className={styles.retry} role="status">
          The catalog couldn’t load. <Link href="/">Try again</Link>
        </p>
      )}

      {/* 2. Categories */}
      {categories.length > 0 && (
        <section id="categories" aria-labelledby="categories-heading">
          <div className="container">
            <div className={styles.sectionHead}>
              <h2 id="categories-heading" className={styles.sectionTitle}>
                Shop by category
              </h2>
              <Link href="/products" className={styles.sectionLink}>
                View all
              </Link>
            </div>

            <div className={styles.categoryRow}>
              {categories.map((cat) => (
                <CategoryCard
                  key={cat._id}
                  name={cat.name}
                  slug={cat.slug}
                  image={cat.image || "/placeholder.svg"}
                  productCount={cat.productCount}
                />
              ))}
            </div>
          </div>
        </section>
      )}

      {/* 3. One curated collection */}
      {popularProducts.length > 0 && (
        <section id="popular-products" aria-labelledby="popular-heading">
          <div className="container">
            <PopularRail>
              {popularProducts.map((product) => (
                <ProductCard key={product._id} product={product} discoveryOnly />
              ))}
            </PopularRail>
          </div>
        </section>
      )}

      {/* 4. PC Builder campaign */}
      <section id="pc-builder-feature" aria-labelledby="builder-heading">
        <div className="container">
          <div className={styles.builder}>
            <h2 id="builder-heading" className={styles.builderTitle}>
              Build your own PC.
            </h2>
            <p className={styles.builderText}>
              {componentCount > 0 ? `Compare ${componentCount} parts` : "Compare parts"}, explore the build in 3D and check compatibility as you go.
            </p>
            <Link href="/pc-builder" className={styles.builderAction}>
              Start a build
              <span aria-hidden="true">→</span>
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
