"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import ProductGallery from "@/components/storefront/ProductGallery";
import ProductCard from "@/components/storefront/ProductCard";
import { useCartStore } from "@/store/cartStore";
import { useToast } from "@/components/ui/Toast";
import { cachedApiRequest } from "@/lib/api";
import { formatPrice, getDiscountPercentage, getProductSignalRail } from "@/lib/utils";
import type { IProduct } from "@/types";
import styles from "./productDetail.module.css";

export default function ProductDetail({ product }: { product: IProduct }) {
  const [related, setRelated] = useState<IProduct[]>([]);
  const [quantity, setQuantity] = useState(1);
  const [isAdding, setIsAdding] = useState(false);
  const [showStickyBar, setShowStickyBar] = useState(false);
  const [showAllSpecifications, setShowAllSpecifications] = useState(false);
  const primaryActionRef = useRef<HTMLButtonElement | null>(null);

  const addItem = useCartStore((s) => s.addItem);
  const { showToast } = useToast();

  useEffect(() => {
    const categoryId = typeof product.category === "string" ? product.category : product.category?._id;
    if (!categoryId) return;
    let active = true;
    cachedApiRequest<{ data: IProduct[] }>(`/api/products?category=${categoryId}&limit=4`)
      .then(result => {
        if (active && result.ok && Array.isArray(result.value.data)) {
          setRelated(result.value.data.filter(p => p._id !== product._id));
        }
      });
    return () => { active = false; };
  }, [product]);

  // The mobile purchase bar only appears once the in-page action scrolls away,
  // so it never duplicates or covers a visible control.
  useEffect(() => {
    const target = primaryActionRef.current;
    if (!target) return;
    const observer = new IntersectionObserver(
      ([entry]) => setShowStickyBar(!entry.isIntersecting),
      { rootMargin: `-${document.getElementById("main-header")?.offsetHeight ?? 0}px 0px 0px 0px` }
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [product]);

  const category =
    typeof product.category === "object" ? product.category : null;
  const isOnSale = Boolean(product.comparePrice && product.comparePrice > product.price);
  const discount = isOnSale
    ? getDiscountPercentage(product.price, product.comparePrice!)
    : 0;
  const isOutOfStock = product.stock <= 0;
  const isLowStock = product.stock > 0 && product.stock <= 5;
  const signalRail = getProductSignalRail(product.specifications);
  const specEntries = Object.entries(product.specifications || {});
  const defaultSpecCount = 6;
  const visibleSpecEntries = showAllSpecifications
    ? specEntries
    : specEntries.slice(0, defaultSpecCount);
  const hiddenSpecCount = Math.max(0, specEntries.length - defaultSpecCount);

  const handleAddToCart = () => {
    if (isOutOfStock || isAdding) return;
    setIsAdding(true);
    addItem({
      productId: product._id,
      itemType: "product",
      name: product.name,
      price: product.price,
      quantity,
      image: product.images[0] || "/placeholder.svg",
      maxStock: product.stock,
    });
    showToast(`${quantity} × ${product.name} added to cart`, "success");
    setTimeout(() => setIsAdding(false), 800);
  };

  return (
    <div className={styles.page}>
      <div className="container">
        {/* Breadcrumbs — collapse to a single back link on phones */}
        <Link
          href={category ? `/products?category=${category.slug}` : "/products"}
          className={styles.backLink}
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M10 3 5 8l5 5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          Back to {category ? category.name : "Products"}
        </Link>

        <nav className={styles.breadcrumbs} aria-label="Breadcrumbs">
          <Link href="/">Home</Link>
          <span className={styles.crumbSep} aria-hidden="true">/</span>
          <Link href="/products">Products</Link>
          {category && (
            <>
              <span className={styles.crumbSep} aria-hidden="true">/</span>
              <Link href={`/products?category=${category.slug}`}>{category.name}</Link>
            </>
          )}
          <span className={styles.crumbSep} aria-hidden="true">/</span>
          <span className={styles.crumbCurrent} aria-current="page">{product.name}</span>
        </nav>

        {/* 2-Column Main Stage */}
        <div className={styles.stage}>
          {/* Left Column: Gallery */}
          <div className={styles.galleryCol}>
            <ProductGallery
              images={product.images}
              alt={product.name}
            />
          </div>

          {/* Right Column: Sticky Purchase Details */}
          <div className={styles.purchaseCol}>
            <div className={styles.purchaseInner}>
              {/* Identity */}
              {product.brand && !product.name.toLowerCase().startsWith(product.brand.toLowerCase()) && (
                <span className={styles.brand}>{product.brand}</span>
              )}

              <h1 className={styles.title}>{product.name}</h1>

              {signalRail && !product.shortDescription && (
                <div className={styles.signalRail}>
                  <span>{signalRail}</span>
                </div>
              )}

              {product.shortDescription && (
                <p className={styles.shortDesc}>{product.shortDescription}</p>
              )}

              {/* Price and availability */}
              <div className={styles.priceBlock}>
                <div className={styles.priceRow}>
                  <span className={styles.price}>{formatPrice(product.price)}</span>
                  {isOnSale && product.comparePrice && (
                    <>
                      <span className={styles.comparePrice}>
                        {formatPrice(product.comparePrice)}
                      </span>
                      <span className={styles.discountBadge}>−{discount}%</span>
                    </>
                  )}
                </div>

                {isOutOfStock ? (
                  <span className={`${styles.stockLine} ${styles.stockOut}`}>Out of stock</span>
                ) : isLowStock ? (
                  <span className={`${styles.stockLine} ${styles.stockLow}`}>
                    Only {product.stock} left
                  </span>
                ) : (
                  <span className={`${styles.stockLine} ${styles.stockIn}`}>In stock</span>
                )}
              </div>

              {/* Purchase action */}
              <div className={styles.actionSection}>
                <div className={styles.quantityControls}>
                  <label htmlFor="product-qty" className="sr-only">
                    Quantity
                  </label>
                  <div className={styles.qtyStepper}>
                    <button
                      type="button"
                      className={styles.qtyBtn}
                      onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                      disabled={quantity <= 1 || isOutOfStock}
                      aria-label="Decrease quantity"
                    >
                      −
                    </button>
                    <span id="product-qty" className={styles.qtyValue} aria-live="polite">
                      {quantity}
                    </span>
                    <button
                      type="button"
                      className={styles.qtyBtn}
                      onClick={() => setQuantity((q) => Math.min(product.stock, q + 1))}
                      disabled={quantity >= product.stock || isOutOfStock}
                      aria-label="Increase quantity"
                    >
                      +
                    </button>
                  </div>
                </div>

                <button
                  type="button"
                  ref={primaryActionRef}
                  className={styles.addToCartBtn}
                  onClick={handleAddToCart}
                  disabled={isOutOfStock || isAdding}
                  id={`pdp-add-to-cart-${product._id}`}
                >
                  {isOutOfStock
                    ? "Out of stock"
                    : isAdding
                    ? "Added to cart"
                    : "Add to cart"}
                </button>
              </div>

              <nav className={styles.assurances} aria-label="Before you order">
                <Link href="/policies/shipping" className={styles.assuranceItem}>
                  <span>Shipping across India</span>
                  <span className={styles.assuranceSub}>Dispatch in 1–2 business days</span>
                </Link>
                <Link href="/policies/refunds" className={styles.assuranceItem}>
                  <span>Returns &amp; warranty</span>
                  <span className={styles.assuranceSub}>Check eligibility and exclusions</span>
                </Link>
                <Link href="/policies/contact" className={styles.assuranceItem}>
                  <span>Order support</span>
                  <span className={styles.assuranceSub}>Tracking, cancellations and help</span>
                </Link>
              </nav>
            </div>
          </div>
        </div>

        {/* Specifications & Overview Section */}
        <section className={styles.detailsSection} id="product-specifications">
          <div className={styles.detailsGrid}>
            {/* Overview */}
            <div className={styles.overviewCol}>
              <h2 className={styles.sectionHeading}>Overview</h2>
              <div className={styles.descriptionText}>
                <p>{product.description}</p>
              </div>

              {product.tags && product.tags.length > 0 && (
                <div className={styles.tagList}>
                  {product.tags.map((tag) => (
                    <span key={tag} className={styles.tag}>
                      {tag}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Specifications */}
            {specEntries.length > 0 && (
              <div className={styles.specsCol}>
                <h2 className={styles.sectionHeading}>Specifications</h2>
                <div className={styles.specsTable} id="product-specification-list">
                  {visibleSpecEntries.map(([key, val]) => (
                    <div key={key} className={styles.specRow}>
                      <span className={styles.specKey}>{key}</span>
                      <span className={styles.specVal}>{val}</span>
                    </div>
                  ))}
                </div>
                {hiddenSpecCount > 0 && (
                  <button
                    type="button"
                    className={styles.showMoreSpecs}
                    onClick={() => setShowAllSpecifications((showing) => !showing)}
                    aria-expanded={showAllSpecifications}
                    aria-controls="product-specification-list"
                  >
                    <span>
                      {showAllSpecifications
                        ? "Show fewer specifications"
                        : `Show ${hiddenSpecCount} more specification${hiddenSpecCount === 1 ? "" : "s"}`}
                    </span>
                    <svg
                      className={showAllSpecifications ? styles.showMoreIconOpen : undefined}
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      aria-hidden="true"
                    >
                      <path d="m6 9 6 6 6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </button>
                )}
              </div>
            )}
          </div>
        </section>

        {/* Related Products */}
        {related.length > 0 && (
          <section className={styles.relatedSection} aria-labelledby="related-heading">
            <div className={styles.relatedHeader}>
              <h2 id="related-heading" className={styles.sectionHeading}>
                Related products
              </h2>
              {category && (
                <Link href={`/products?category=${category.slug}`} className={styles.relatedLink}>
                  View all in {category.name}
                </Link>
              )}
            </div>

            <div className={styles.relatedGrid}>
              {related.slice(0, 4).map((p) => (
                <ProductCard key={p._id} product={p} />
              ))}
            </div>
          </section>
        )}
      </div>

      {/* Mobile Sticky Action Bar */}
      {showStickyBar && (
      <div className={styles.mobileStickyBar} data-mobile-action-bar="wide">
        <div className={styles.mobileStickyInner}>
          <div className={styles.mobileStickyPrice}>
            <span className={styles.mobilePriceLabel}>Total</span>
            <span className={styles.mobilePriceValue}>{formatPrice(product.price * quantity)}</span>
          </div>
          <button
            type="button"
            className={styles.mobileAddToCartBtn}
            onClick={handleAddToCart}
            disabled={isOutOfStock || isAdding}
          >
            {isOutOfStock ? "Out of stock" : isAdding ? "Added" : "Add to cart"}
          </button>
        </div>
      </div>
      )}
    </div>
  );
}
