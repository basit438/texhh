import Link from "next/link";
import Image from "next/image";
import { formatPrice } from "@/lib/utils";
import { optimizeImageUrl } from "@/lib/image";
import type { IProduct } from "@/types";
import styles from "./HeroBanner.module.css";

export default function HeroBanner({ product }: { product?: IProduct | null }) {
  const image = product?.images?.[0];
  // Keep memory and colour variants visible without setting them in display type.
  const name = product?.name.trim() || "Find your next device.";
  const model = name.split(/\s+(?=\(|\d+(?:\/\d+)?\s*(?:GB|TB)\b)/i, 1)[0];
  const variant = name.slice(model.length).trim();

  return (
    <section className={product ? styles.hero : styles.intro} id="hero-banner" aria-label="Store highlights">
      <div className={styles.stage}>
        <div className={styles.copy}>
          <h1 className={model.length > 28 ? styles.longTitle : styles.title}>{model}</h1>
          {variant && <p className={styles.variant}>{variant}</p>}
          {product && <p className={styles.price}>{formatPrice(product.price)}</p>}
          <div className={styles.actions}>
            <Link className={styles.primary} href={product ? `/products/${product.slug}` : "/products"}>
              {product ? "Shop now" : "Shop products"}
            </Link>
            <Link className={styles.secondary} href={product ? "/products" : "/pc-builder"}>
              {product ? "All products" : "Build a PC"}
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path d="m6 3 5 5-5 5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </Link>
          </div>
        </div>
        {product && image && (
          <Link className={styles.media} href={`/products/${product.slug}`}>
            <Image src={optimizeImageUrl(image, 1200)} alt={name} fill priority
              sizes="(max-width: 740px) 95vw, 50vw" className={styles.image} />
          </Link>
        )}
      </div>
    </section>
  );
}
