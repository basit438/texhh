"use client";

import StatusNotice from "@/components/ui/StatusNotice";
import { TextField } from "@/components/ui/Fields";

import Select from "@/components/ui/Select";

import React, { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import { useToast } from "@/components/ui/Toast";
import { formatPrice } from "@/lib/utils";
import { apiFetch } from "@/lib/api";
import type { IProduct } from "@/types";
import styles from "./page.module.css";

interface HomeFeatureSettings {
  heroProductId: string | null;
  homeFeaturedProductIds: string[];
  homeFeatureSelectionConfigured: boolean;
}


export default function AdminHomepagePage() {
  const [products, setProducts] = useState<IProduct[]>([]);
  const [heroProductId, setHeroProductId] = useState<string | null>(null);
  const [editProductIds, setEditProductIds] = useState<string[]>([]);
  const [legacyImported, setLegacyImported] = useState(false);
  const [search, setSearch] = useState("");
  const [loadFailed, setLoadFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const { showToast } = useToast();

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      apiFetch("/api/settings").then((res) => res.json()),
      apiFetch("/api/products?limit=100&sort=name").then((res) => res.json()),
      apiFetch("/api/products?featured=true&limit=100&sort=-createdAt").then((res) => res.json()),
    ])
      .then(([settingsResponse, productsResponse, legacyResponse]) => {
        if (cancelled) return;
        if (!settingsResponse.success || !settingsResponse.data || !Array.isArray(productsResponse.data) || !Array.isArray(legacyResponse.data)) {
          throw new Error("Incomplete homepage data");
        }
        const settings = settingsResponse.data as HomeFeatureSettings;
        const allProducts = (productsResponse.data || []) as IProduct[];
        const legacyProducts = (legacyResponse.data || []) as IProduct[];

        setProducts(allProducts);
        if (settings.homeFeatureSelectionConfigured) {
          setHeroProductId(settings.heroProductId);
          setEditProductIds(settings.homeFeaturedProductIds || []);
        } else {
          setHeroProductId(legacyProducts[0]?._id || null);
          setEditProductIds(legacyProducts.slice(1).map((product) => product._id));
          setLegacyImported(legacyProducts.length > 0);
        }
      })
      .catch(() => { if (!cancelled) setLoadFailed(true); })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const productsById = useMemo(
    () => new Map(products.map((product) => [product._id, product])),
    [products]
  );
  const heroProduct = heroProductId ? productsById.get(heroProductId) || null : null;
  const selectedEditProducts = editProductIds
    .map((id) => productsById.get(id))
    .filter((product): product is IProduct => Boolean(product));
  const filteredProducts = products.filter((product) => {
    const query = search.trim().toLowerCase();
    return !query || `${product.name} ${product.brand}`.toLowerCase().includes(query);
  });

  const selectHero = (nextHeroProductId: string | null) => {
    setHeroProductId(nextHeroProductId);
    if (nextHeroProductId) {
      setEditProductIds((ids) => ids.filter((id) => id !== nextHeroProductId));
    }
  };

  const toggleEditProduct = (productId: string) => {
    if (productId === heroProductId) {
      showToast("Hero spotlight product cannot be duplicated in the popular products rail", "error");
      return;
    }
    setEditProductIds((ids) =>
      ids.includes(productId) ? ids.filter((id) => id !== productId) : [...ids, productId]
    );
  };

  const save = async () => {
    setSaving(true);
    try {
      const response = await apiFetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          heroProductId,
          homeFeaturedProductIds: editProductIds,
        }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        showToast(data.error || "Could not save featured settings", "error");
        return;
      }
      setHeroProductId(data.data.heroProductId);
      setEditProductIds(data.data.homeFeaturedProductIds || []);
      setLegacyImported(false);
      showToast("Homepage featured products updated", "success");
    } catch {
      showToast("Network error while saving", "error");
    } finally {
      setSaving(false);
    }
  };

  if (loadFailed) {
    return (
      <StatusNotice variant="error" action={{ label: "Retry", onClick: () => window.location.reload() }}>
        Could not load homepage settings and products.
      </StatusNotice>
    );
  }

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div>
          <h1 className={styles.title}>Homepage products</h1>
          <p className={styles.subtitle}>
            Choose the featured device and the products shown under “Popular right now”.
          </p>
        </div>
        <button
          type="button"
          className={styles.saveButton}
          onClick={save}
          disabled={loading || saving}
        >
          {saving ? "Saving…" : "Save changes"}
        </button>
      </header>

      {loading ? (
        <div className={styles.loading}>Loading catalog products…</div>
      ) : (
        <div className={styles.layout}>
          {legacyImported && (
            <div className={styles.migrationNotice}>
              Your current selection is shown below. Save changes to keep it on the homepage.
            </div>
          )}

          {/* Section 1: Hero Banner Selection */}
          <section className={styles.section}>
            <div className={styles.sectionHead}>
              <div>
                <h2 className={styles.sectionHeading}>Featured device</h2>
              </div>
              {heroProduct && (
                <button
                  type="button"
                  className={styles.textButton}
                  onClick={() => selectHero(null)}
                >
                  Remove
                </button>
              )}
            </div>

            <div className={styles.selectWrap}>
              <label htmlFor="hero-select" className={styles.label}>
                Product
              </label>
              <Select
                id="hero-select"
                value={heroProductId || ""}
                onValueChange={value => selectHero(value || null)}
                options={[
                  { value: "", label: "Show the store banner" },
                  ...products.map(p => ({ value: p._id, label: `${p.name} (${p.brand}) — ${formatPrice(p.price)}` })),
                ]}
              />
            </div>

            {heroProduct ? (
              <div className={styles.heroPreview}>
                <div className={styles.heroImage}>
                  <Image
                    src={heroProduct.images[0] || "/placeholder.svg"}
                    alt={heroProduct.name}
                    fill
                    sizes="120px"
                  />
                </div>
                <div className={styles.heroInfo}>
                  <span className={styles.heroName}>{heroProduct.name}</span>
                  <span className={styles.heroMeta}>
                    {heroProduct.brand} · {formatPrice(heroProduct.price)}
                  </span>
                </div>
              </div>
            ) : (
              <div className={styles.empty}>No hero spotlight item assigned.</div>
            )}
          </section>

          {/* Section 2: Popular right now */}
          <section className={styles.section}>
            <div className={styles.sectionHead}>
              <div>
                <h2 className={styles.sectionHeading}>Popular right now</h2>
              </div>
              {editProductIds.length > 0 && (
                <button
                  type="button"
                  className={styles.textButton}
                  onClick={() => setEditProductIds([])}
                >
                  Clear all
                </button>
              )}
            </div>

            {selectedEditProducts.length > 0 && (
              <div className={styles.selectedList} aria-label="Selected popular products">
                {selectedEditProducts.map((product, index) => (
                  <div className={styles.selectedItem} key={product._id}>
                    <span className={styles.selectedIndex}>{index + 1}</span>
                    <span className={styles.selectedName}>{product.name}</span>
                    <button
                      type="button"
                      className={styles.removeBtn}
                      onClick={() => toggleEditProduct(product._id)}
                      aria-label={`Remove ${product.name}`}
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className={styles.catalogueHead}>
              <TextField
                className={styles.searchInput}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search products"
                aria-label="Search catalog"
              />
              <span className={styles.selectedCount}>
                {editProductIds.length} items selected
              </span>
            </div>

            <div className={styles.productList}>
              {filteredProducts.map((product) => {
                const isHero = product._id === heroProductId;
                const isSelected = editProductIds.includes(product._id);
                return (
                  <button
                    type="button"
                    key={product._id}
                    className={`${styles.productOption} ${isSelected ? styles.productOptionSelected : ""}`}
                    onClick={() => toggleEditProduct(product._id)}
                    aria-pressed={isSelected}
                    disabled={isHero}
                  >
                    <span className={styles.optionImage}>
                      <Image
                        src={product.images[0] || "/placeholder.svg"}
                        alt=""
                        fill
                        sizes="48px"
                      />
                    </span>
                    <span className={styles.optionCopy}>
                      <strong>{product.name}</strong>
                      <span>{product.brand} · {formatPrice(product.price)}</span>
                    </span>
                    <span className={styles.optionState}>
                      {isHero ? "Featured" : isSelected ? "Selected" : "+ Add"}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
