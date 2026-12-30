"use client";

import React, { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { IProduct } from "@/types";
import { useCartStore } from "@/store/cartStore";
import { formatPrice, getDiscountPercentage, getProductSignalRail } from "@/lib/utils";
import { optimizeImageUrl } from "@/lib/image";
import FocusMode from "@/components/ui/FocusMode";
import ProductGallery from "./ProductGallery";
import styles from "./ProductCard.module.css";

export { getProductSignalRail };

interface ProductCardProps {
  product: IProduct;
  index?: number;
  /** Homepage rails are discovery surfaces, not purchase controls. */
  discoveryOnly?: boolean;
}

export default function ProductCard({ product, index, discoveryOnly = false }: ProductCardProps) {
  const addItem = useCartStore((s) => s.addItem);
  const [preview, setPreview] = useState(false);
  const [isAdding, setIsAdding] = useState(false);

  const isOnSale = Boolean(product.comparePrice && product.comparePrice > product.price);
  const discount = isOnSale
    ? getDiscountPercentage(product.price, product.comparePrice!)
    : 0;
  const isOutOfStock = product.stock <= 0;
  const isLowStock = product.stock > 0 && product.stock <= 5;
  // The spec rail competes with product recognition on discovery rails.
  const signalRail = discoveryOnly ? null : getProductSignalRail(product.specifications);

  const handleAddToCart = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (isOutOfStock || isAdding) return;

    setIsAdding(true);
    addItem({
      productId: product._id,
      itemType: "product",
      name: product.name,
      price: product.price,
      quantity: 1,
      image: product.images[0] || "/placeholder.svg",
      maxStock: product.stock,
    });
    setTimeout(() => setIsAdding(false), 600);
  };

  return (
    <article className={styles.card}>
      <div className={styles.media}>
        <Link
          href={`/products/${product.slug}`}
          className={styles.imageLink}
          aria-label={`View ${product.name}`}
        >
          <div className={styles.imageWrap}>
            <Image
              src={optimizeImageUrl(product.images[0] || "/placeholder.svg", 720)}
              alt={product.name}
              fill
              sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw"
              className={styles.image}
              loading={index !== undefined && index < 4 ? "eager" : "lazy"}
              decoding="async"
            />
            {isOnSale && (!isOutOfStock || discoveryOnly) && (
              <span className={styles.badgeSale}>
                −{discount}%
              </span>
            )}
            {!discoveryOnly && isOutOfStock && (
              <span className={styles.badgeOutOfStock}>
                Out of stock
              </span>
            )}
          </div>
        </Link>
        <button
          className={styles.previewButton}
          type="button"
          aria-label={`Quick view: ${product.name}`}
          title="Quick view"
          aria-haspopup="dialog"
          onClick={event => {
            event.currentTarget.focus({ preventScroll: true });
            setPreview(true);
          }}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M4 9V4h5m6 0h5v5m0 6v5h-5M9 20H4v-5" />
          </svg>
        </button>
      </div>

      <div className={styles.content}>
        {product.brand && !product.name.toLowerCase().startsWith(product.brand.toLowerCase()) && <span className={styles.brand}>{product.brand}</span>}

        <h3 className={styles.name}>
          <Link href={`/products/${product.slug}`} className={styles.nameLink}>
            {product.name}
          </Link>
        </h3>

        {signalRail && (
          <div className={styles.signalRail} title={signalRail}>
            <span>{signalRail}</span>
          </div>
        )}

        <div className={styles.priceRow}>
          <div className={styles.priceWrap}>
            <span className={styles.price}>{formatPrice(product.price)}</span>
            {isOnSale && product.comparePrice && (
              <span className={styles.comparePrice}>
                {formatPrice(product.comparePrice)}
              </span>
            )}
          </div>
          {!discoveryOnly && isLowStock && (
            <span className={styles.lowStock}>Only {product.stock} left</span>
          )}
        </div>

        {!discoveryOnly && (
          <div className={styles.actions}>
            {isOutOfStock ? (
              <Link href={`/products/${product.slug}`} className={styles.viewBtn}>
                View product
              </Link>
            ) : (
              <button
                type="button"
                className={styles.addToCartBtn}
                onClick={handleAddToCart}
                aria-disabled={isAdding}
                aria-live="polite"
                aria-label={isAdding ? `${product.name} added to cart` : `Add ${product.name} to cart`}
                id={`add-to-cart-${product._id}`}
              >
                {isAdding ? (
                  <span role="status">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                      <path d="m5 12 4 4L19 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                    Added
                  </span>
                ) : (
                  <>
                    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                      <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                    </svg>
                    Add to cart
                  </>
                )}
              </button>
            )}
          </div>
        )}
      </div>

      {preview && (
        <FocusMode wide label="Quick view" onClose={() => setPreview(false)}>
          <div className={styles.preview}>
            <ProductGallery images={product.images} alt={product.name} />
            <div className={styles.summary}>
              <h2>{product.name}</h2>
              {product.shortDescription && <p>{product.shortDescription}</p>}
              <div className={styles.priceWrap}>
                <strong>{formatPrice(product.price)}</strong>
                {isOnSale && <s className={styles.comparePrice}>{formatPrice(product.comparePrice!)}</s>}
              </div>
              <p>{isOutOfStock ? "Out of stock" : isLowStock ? `Only ${product.stock} left` : "In stock"}</p>
              <div className={styles.previewActions}>
                {!isOutOfStock && (
                  <button type="button" onClick={handleAddToCart} aria-live="polite" aria-disabled={isAdding}>
                    {isAdding ? "Added to cart" : "Add to cart"}
                  </button>
                )}
                <Link href={`/products/${product.slug}`} onClick={() => setPreview(false)}>View details</Link>
              </div>
            </div>
          </div>
        </FocusMode>
      )}
    </article>
  );
}
