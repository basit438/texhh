import Link from "next/link";
import { formatPrice } from "@/lib/utils";
import type { IProduct } from "@/types";
import HeroGallery from "./HeroGallery";
import styles from "./HeroBanner.module.css";

export default function HeroBanner({ product }: { product: IProduct | null }) {
  const name = product?.name.trim() || "";
  const model = name.split(/\s+(?=\(|\d+(?:\/\d+)?\s*(?:GB|TB)\b)/i, 1)[0];
  const variant = name.slice(model.length).trim().replace(/^\((.*)\)$/, "$1");
  const brand = product?.brand?.trim();
  const title = brand && model.toLowerCase().startsWith(brand.toLowerCase() + " ")
    ? model.slice(brand.length + 1)
    : model;
  const photos = product?.images?.filter(Boolean) ?? [];

  return (
    <section className={styles.stage} id="hero-banner" aria-label="Store highlights" data-intro={!product}>
      <div className={styles.copy}>
        {brand && <p className={styles.brand}>{brand}</p>}
        <h1 className={title.length > 24 ? styles.longTitle : styles.title}>
          {title || "Find your next device."}
        </h1>
        {variant && <p className={styles.variant}>{variant}</p>}
        <div className={styles.actions}>
          <Link className={styles.primary} href={product ? `/products/${product.slug}` : "/products"}>
            {product ? "View product" : "Shop products"}
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M4 12h16m-7-7 7 7-7 7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </Link>
          {product ? <p className={styles.price}>{formatPrice(product.price)}</p> :
            <Link className={styles.secondary} href="/pc-builder">Build a PC</Link>}
        </div>
      </div>
      {photos.length > 0 && <HeroGallery key={product?._id} images={photos} name={name} />}
    </section>
  );
}
