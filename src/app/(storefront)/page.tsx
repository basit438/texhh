import Link from "next/link";
import type { Metadata } from "next";
import HeroBanner from "@/components/storefront/HeroBanner";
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
}

const EMPTY_HOME: HomeData = {
  heroProduct: null,
  popularProducts: [],
  categories: [],
  componentCount: 0,
  settings: DEFAULT_SETTINGS,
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
      popularProducts: payload.popularProducts ?? [],
      categories: payload.categories ?? [],
      componentCount: payload.componentCount ?? 0,
      settings: { ...DEFAULT_SETTINGS, ...(payload.settings ?? {}) },
    };
  } catch {
    return EMPTY_HOME;
  }
}

export default async function HomePage() {
  const { heroProduct, popularProducts, categories, componentCount, settings } =
    await getHomeData();

  return (
    <div className={styles.home}>
      {/* 1. Featured product */}
      <HeroBanner product={heroProduct} />

      {/* 2. Categories */}
      {categories.length > 0 && (
        <section className={styles.section} id="categories" aria-labelledby="categories-heading">
          <div className="container">
            <div className={styles.sectionHead}>
              <h2 id="categories-heading" className={styles.sectionTitle}>
                Shop by category
              </h2>
              <Link href="/products" className={styles.sectionLink}>
                View products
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
        <section className={styles.section} id="popular-products" aria-labelledby="popular-heading">
          <div className="container">
            <div className={styles.sectionHead}>
              <h2 id="popular-heading" className={styles.sectionTitle}>
                Popular right now
              </h2>
              <Link href="/products" className={styles.sectionLink}>
                View products
              </Link>
            </div>

            <div className={styles.productRow}>
              {popularProducts.map((product) => (
                <ProductCard key={product._id} product={product} discoveryOnly />
              ))}
            </div>
          </div>
        </section>
      )}

      {/* 4. PC Builder campaign */}
      <section className={styles.section} id="pc-builder-feature" aria-labelledby="builder-heading">
        <div className="container">
          <div className={styles.builder}>
            <h2 id="builder-heading" className={styles.builderTitle}>
              Build a PC that fits together
            </h2>
            <p className={styles.builderText}>
              Pick your parts from {componentCount > 0 ? componentCount : "our"} components and
              we check compatibility as you go.
            </p>
            <Link href="/pc-builder" className={styles.builderAction}>
              Start a build
            </Link>
          </div>
        </div>
      </section>

      {/* Reassurance: one slim line, not three cards */}
      <div className={styles.assurance}>
        <div className="container">
          <p className={styles.assuranceLine}>
            <span>
              Free express shipping over {formatPrice(settings.freeShippingThreshold || 5000)}
            </span>
            <span aria-hidden="true">·</span>
            <span>Secure payment</span>
            <span aria-hidden="true">·</span>
            <span>Manufacturer warranty</span>
          </p>
        </div>
      </div>
    </div>
  );
}
