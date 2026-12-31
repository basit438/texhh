"use client";

import { TextField } from "@/components/ui/Fields";

import Select from "@/components/ui/Select";

import { useEffect, useRef, useState } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import Link from "next/link";
import ProductCard from "@/components/storefront/ProductCard";
import FocusMode from "@/components/ui/FocusMode";
import Pagination from "@/components/ui/Pagination";
import StatusNotice from "@/components/ui/StatusNotice";
import { cachedApiRequest } from "@/lib/api";
import { formatPrice } from "@/lib/utils";
import type { IProduct, ICategory, PaginatedResponse } from "@/types";
import styles from "./products.module.css";

const PAGE_SIZE = 8;
const SORTS = [
  ["-createdAt", "Newest"],
  ["createdAt", "Oldest"],
  ["price", "Price: low to high"],
  ["-price", "Price: high to low"],
  ["name", "Name: A to Z"],
];
const CLEAR_FILTERS = { category: "", minPrice: "", maxPrice: "", inStock: "" };
type Filters = typeof CLEAR_FILTERS;

function priceParam(value: string | null) {
  const price = Number(value);
  return value?.trim() && Number.isFinite(price) && price >= 0 ? String(price) : "";
}

function catalogHref(query: string, changes: Record<string, string>) {
  const params = new URLSearchParams(query);
  params.delete("page");
  for (const [key, value] of Object.entries(changes)) {
    if (!value || (key === "page" && value === "1")) params.delete(key);
    else params.set(key, value);
  }
  return params.size ? `/products?${params}` : "/products";
}

export function ProductGridLoading() {
  return (
    <div className={styles.grid} aria-busy="true">
      <span className="sr-only">Loading products</span>
      {Array.from({ length: PAGE_SIZE }, (_, index) => (
        <div className={styles.skeletonCard} key={index} aria-hidden="true">
          <div className={styles.skeletonImage} />
          <div className={styles.skeletonMeta}>
            <span className={styles.skeletonLine} />
            <span className={`${styles.skeletonLine} ${styles.skeletonLineShort}`} />
            <span className={`${styles.skeletonLine} ${styles.skeletonPrice}`} />
            <span className={styles.skeletonAction} />
          </div>
        </div>
      ))}
    </div>
  );
}

function FilterControls({ filters, categories, retryCategories, onApply }: {
  retryCategories?: () => void;
  filters: Filters;
  categories: ICategory[] | null;
  onApply: (changes: Filters) => void;
}) {
  const [draft, setDraft] = useState<Filters | null>(null);
  const selected = categories?.find(c => c.slug === draft?.category || c._id === draft?.category);

  useEffect(() => {
    const discard = () => setDraft(null);
    window.addEventListener("popstate", discard);
    return () => window.removeEventListener("popstate", discard);
  }, []);

  return (
    <>
      <button
        type="button"
        className={styles.filterToggle}
        aria-haspopup="dialog"
        onClick={() => setDraft(filters)}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
          <path d="M3 7h4m6 0h8M3 17h8m6 0h4" />
          <circle cx="10" cy="7" r="3" />
          <circle cx="14" cy="17" r="3" />
        </svg>
        Filters
      </button>
      {draft && (
        <FocusMode label="Filters" onClose={() => setDraft(null)}>
          <form className={styles.filters} onSubmit={event => {
            event.preventDefault();
            setDraft(null);
            onApply(draft);
          }}>
            <div className={styles.fields}>
              <h2>Filters</h2>
              <div className={styles.field}>
                <label htmlFor="category-filter">Category</label>
                <Select
                  name="category" id="category-filter"
                  disabled={!categories || !!retryCategories}
                  value={selected?.slug || draft.category}
                  onValueChange={value => setDraft({ ...draft, category: value })}
                  options={[
                    { value: "", label: categories ? "All categories" : "Loading categories…" },
                    ...(draft.category && !selected ? [{ value: draft.category, label: draft.category }] : []),
                    ...(categories ?? []).map(c => ({ value: c.slug, label: c.name })),
                  ]}
                />
              </div>
              {retryCategories && (
                <StatusNotice variant="error" action={{ label: "Retry", onClick: retryCategories }}>
                  Could not load categories. You can still filter by stock or price.
                </StatusNotice>
              )}
              <label className={styles.stock}>
                <input
                  name="inStock"
                  type="checkbox"
                  checked={draft.inStock === "true"}
                  onChange={event => setDraft({ ...draft, inStock: event.target.checked ? "true" : "" })}
                />
                In stock only
              </label>
              <div className={styles.prices}>
                <label className={styles.field}>
                  Min price (₹)
                  <TextField
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    name="minPrice"
                    placeholder="0…"
                    value={draft.minPrice}
                    onChange={event => setDraft({ ...draft, minPrice: event.target.value })}
                  />
                </label>
                <label className={styles.field}>
                  Max price (₹)
                  <TextField
                    type="number"
                    inputMode="decimal"
                    min={draft.minPrice || 0}
                    step="any"
                    name="maxPrice"
                    placeholder="Any…"
                    value={draft.maxPrice}
                    onChange={event => setDraft({ ...draft, maxPrice: event.target.value })}
                  />
                </label>
              </div>
            </div>
            <div className={styles.actions}>
              <button type="button" className={styles.clear} onClick={() => setDraft(CLEAR_FILTERS)}>Clear filters</button>
              <button type="submit" className={styles.primary}>Apply filters</button>
            </div>
          </form>
        </FocusMode>
      )}
    </>
  );
}

export default function ProductsContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const heading = useRef<HTMLHeadingElement>(null);
  const query = searchParams.toString();
  const filters = {
    category: searchParams.get("category") || "",
    minPrice: priceParam(searchParams.get("minPrice")),
    maxPrice: priceParam(searchParams.get("maxPrice")),
    inStock: searchParams.get("inStock") === "true" ? "true" : "",
  };
  const { category, minPrice, maxPrice, inStock } = filters;
  const search = searchParams.get("search") || "";
  const sort = SORTS.find(([value]) => value === searchParams.get("sort"))?.[0] || "-createdAt";
  const requestedPage = Number(searchParams.get("page"));
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const [categoryFailed, setCategoryFailed] = useState(false);
  const [categoryAttempt, setCategoryAttempt] = useState(0);
  const [categories, setCategories] = useState<ICategory[] | null>(null);
  const [result, setResult] = useState<{ query: string; response: PaginatedResponse<IProduct> | null }>();
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    cachedApiRequest<{ data?: ICategory[] }>("/api/categories", {
      ttlMs: 5 * 60_000,
      force: categoryAttempt > 0,
    }).then((res) => {
      if (!active) return;
      setCategoryFailed(!res.ok || !Array.isArray(res.value.data));
      setCategories(res.ok && Array.isArray(res.value.data) ? res.value.data : []);
    });
    return () => {
      active = false;
    };
  }, [categoryAttempt]);

  // Only forward storefront filters. The API resolves both category slugs and IDs.
  const params = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE), sort });
  for (const [key, value] of Object.entries({ ...filters, search })) {
    if (value) params.set(key, value);
  }
  const productsPath = `/api/products?${params}`;

  useEffect(() => {
    let active = true;
    cachedApiRequest<PaginatedResponse<IProduct>>(productsPath, {
      ttlMs: 60_000,
      force: retry > 0,
    }).then((res) => {
      if (!active) return;
      if (!res.ok || !Array.isArray(res.value.data) || !res.value.pagination) {
        setResult({ query, response: null });
        return;
      }
      const lastPage = Math.max(1, res.value.pagination.totalPages);
      if (page > lastPage) {
        router.replace(catalogHref(query, { page: String(lastPage) }));
        return;
      }
      setResult({ query, response: res.value });
    });
    return () => {
      active = false;
    };
  }, [productsPath, page, query, router, retry]);

  const response = result?.query === query ? result.response : undefined;
  const products = response?.data || [];
  const total = response?.pagination.total || 0;
  const first = (page - 1) * PAGE_SIZE + 1;
  const activeCategory = categories?.find(c => c.slug === category || c._id === category);
  const update = (changes: Record<string, string>) => {
    const href = catalogHref(query, changes);
    if (href !== catalogHref(query, {})) router.push(href);
  };
  const clearAll = () => update({ ...CLEAR_FILTERS, search: "" });
  const priceLabel = minPrice && maxPrice
    ? `${formatPrice(Number(minPrice))}–${formatPrice(Number(maxPrice))}`
    : minPrice ? `From ${formatPrice(Number(minPrice))}` : `Up to ${formatPrice(Number(maxPrice))}`;
  const chips = [
    { key: "search", label: search && "Clear search", remove: () => update({ search: "" }) },
    { key: "category", label: activeCategory?.name || category, remove: () => update({ category: "" }) },
    { key: "price", label: (minPrice || maxPrice) && priceLabel, remove: () => update({ minPrice: "", maxPrice: "" }) },
    { key: "stock", label: inStock && "In stock only", remove: () => update({ inStock: "" }) },
  ].filter(chip => chip.label);

  return (
    <div className={styles.page}>
      <div className="container">
        <header className={styles.header}>
          <div className={styles.heading}>
            <h1 className={styles.title} ref={heading} tabIndex={-1}>
              {search ? `Results for “${search}”` : activeCategory?.name || "Products"}
            </h1>
            <span className={styles.count} role="status">
              {response === undefined ? "Loading products…" : response && (
                <>{total > PAGE_SIZE && `${first}–${first + products.length - 1} of `}{total} {total === 1 ? "product" : "products"}</>
              )}
            </span>
            {!search && activeCategory?.description && <p className={styles.subtitle}>{activeCategory.description}</p>}
          </div>
          <div className={styles.toolbar}>
            <FilterControls filters={filters} categories={categories} onApply={update}
              retryCategories={categoryFailed ? () => {
                setCategoryFailed(false);
                setCategories(null);
                setCategoryAttempt(n => n + 1);
              } : undefined} />
            <div className={styles.sort}>
              <Select compact name="sort" value={sort} onValueChange={value => update({ sort: value })} aria-label="Sort products"
                options={SORTS.map(([value, label]) => ({ value, label }))}
              />

            </div>
          </div>
        </header>

        {chips.length > 0 && (
          <div className={styles.chips} role="group" aria-label="Active filters">
            {chips.map(({ key, label, remove }) => (
              <button
                key={key}
                type="button"
                className={styles.chip}
                onClick={remove}
                aria-label={key === "search" ? label : `Remove ${label} filter`}
              >
                {label}<span aria-hidden="true">×</span>
              </button>
            ))}
            {chips.length > 1 && <button type="button" className={styles.clear} onClick={clearAll}>Clear all</button>}
          </div>
        )}

        {response === undefined ? (
          <ProductGridLoading />
        ) : response === null ? (
          <div className={styles.errorContainer}>
            <StatusNotice
              variant="error"
              title="Products couldn’t be loaded"
              action={{ label: "Try again", onClick: () => { setResult(undefined); setRetry(value => value + 1); } }}
            >
              Check your connection and try again.
            </StatusNotice>
          </div>
        ) : !products.length ? (
          <div className={styles.emptyState}>
            <h2>{chips.length ? "No products found" : "No products are available yet"}</h2>
            {chips.length ? (
              <button type="button" className={styles.primary} onClick={clearAll}>Clear all filters</button>
            ) : (
              <Link href="/" className={styles.primary}>Return to home</Link>
            )}
          </div>
        ) : (
          <>
            <div className={styles.grid}>
              {products.map((product, index) => (
                <ProductCard key={product._id} product={product} index={index} />
              ))}
            </div>
            <Pagination
              page={page}
              totalPages={response.pagination.totalPages}
              pageHref={next => catalogHref(query, { page: String(next) })}
              onNavigate={() => {
                heading.current?.focus({ preventScroll: true });
                window.scrollTo({ top: 0, behavior: "instant" });
              }}
            />
          </>
        )}
      </div>
    </div>
  );
}
