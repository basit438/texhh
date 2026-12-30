"use client";

import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { apiUrl, readListResponse } from "@/lib/api";
import { optimizeImageUrl } from "@/lib/image";
import { formatPrice } from "@/lib/utils";
import type { IProduct } from "@/types";
import styles from "./SearchBar.module.css";

interface SearchBarProps {
  autoFocus?: boolean;
  inline?: boolean;
  onNavigate?: () => void;
}

const MAX_SUGGESTIONS = 4;

export default function SearchBar({ autoFocus, inline, onNavigate }: SearchBarProps) {
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<IProduct[] | "loading" | "error">("loading");
  const [activeIndex, setActiveIndex] = useState(-1);
  const [dismissed, setDismissed] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();

  const router = useRouter();
  const term = query.trim();
  const showResults = !dismissed && term.length > 0;
  const results = showResults && Array.isArray(suggestions) ? suggestions : [];
  const activeId = results[activeIndex] ? `${listId}-${activeIndex}` : undefined;
  const searchHref = `/products?search=${encodeURIComponent(term)}`;

  useEffect(() => {
    if (!showResults || term.length < 2) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(() => {
      fetch(apiUrl(`/api/products?search=${encodeURIComponent(term)}&limit=${MAX_SUGGESTIONS}`), { signal })
        .then(readListResponse)
        .then(({ data }) => {
          if (!signal.aborted) setSuggestions(data.slice(0, MAX_SUGGESTIONS));
        })
        .catch(() => {
          if (!signal.aborted) setSuggestions("error");
        });
    }, 200);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [term, showResults]);

  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView({ block: "nearest" });
  }, [activeId]);

  function updateQuery(value: string) {
    if (value.trim() !== term) setSuggestions("loading");
    setQuery(value);
    setDismissed(false);
    setActiveIndex(-1);
  }

  function dismiss() {
    setDismissed(true);
    setActiveIndex(-1);
  }

  function finishSearch() {
    dismiss();
    onNavigate?.();
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!term) return;
    const product = results[activeIndex];
    finishSearch();
    router.push(product ? `/products/${product.slug}` : searchHref);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      dismiss();
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    if (dismissed) setDismissed(false);
    if (!results.length) return;
    event.preventDefault();
    if (event.key === "ArrowDown") {
      setActiveIndex(i => (i + 1) % results.length);
    } else {
      setActiveIndex(i => (i <= 0 ? results.length - 1 : i - 1));
    }
  }

  let status = "";
  if (showResults) {
    if (term.length < 2) status = "Type one more character for suggestions.";
    else if (suggestions === "loading") status = "Searching…";
    else if (suggestions === "error") status = "Suggestions unavailable. Try the full search.";
    else if (!results.length) status = "No matches. Try another product or brand.";
    else status = `${results.length} ${results.length === 1 ? "suggestion" : "suggestions"} available.`;
  }

  return (
    <form
      role="search"
      className={inline ? styles.inline : styles.form}
      onSubmit={handleSubmit}
      onBlur={event => {
        if (!inline) return;
        if (!event.currentTarget.contains(event.relatedTarget)) dismiss();
      }}
      autoComplete="off"
    >
      <div className={styles.field}>
        <input
          name="search"
          aria-keyshortcuts={inline ? "/" : undefined}
          ref={input}
          className={styles.input}
          type="text"
          enterKeyHint="search"
          placeholder={inline ? "Search for products" : "Product or brand…"}
          value={query}
          onChange={event => updateQuery(event.target.value)}
          onFocus={() => setDismissed(false)}
          onClick={() => setDismissed(false)}
          onKeyDown={handleKeyDown}
          autoFocus={autoFocus}
          aria-label="Search products"
          aria-expanded={results.length > 0}
          role="combobox"
          aria-controls={results.length ? listId : undefined}
          aria-activedescendant={activeId}
          aria-autocomplete="list"
          spellCheck={false}
        />
        {query && (
          <button
            className={styles.clear}
            type="button"
            aria-label="Clear search"
            onClick={() => {
              updateQuery("");
              input.current?.focus();
            }}
          >
            Clear
          </button>
        )}
      </div>

      <div className={styles.results} data-open={showResults}>
        <p role="status" className={results.length ? "sr-only" : styles.status}>{status}</p>
        {results.length > 0 && (
          <div id={listId} role="listbox" aria-label="Product suggestions">
            {results.map((product, index) => (
              <Link
                key={product._id}
                id={`${listId}-${index}`}
                href={`/products/${product.slug}`}
                onNavigate={finishSearch}
                className={styles.item}
                role="option"
                aria-selected={index === activeIndex}
                tabIndex={-1}
              >
                <span className={styles.thumb}>
                  <Image
                    src={optimizeImageUrl(product.images?.[0] || "/placeholder.svg", 96)}
                    alt=""
                    fill
                    sizes="44px"
                    className={styles.thumbImg}
                  />
                </span>
                <span className={styles.name}>{product.name}</span>
                <span className={styles.price}>{formatPrice(product.price)}</span>
              </Link>
            ))}
          </div>
        )}
        {showResults && (
          <Link className={styles.seeAll} href={searchHref} onNavigate={finishSearch}>
            {results.length ? "View all results" : "Search the catalog"}
          </Link>
        )}
      </div>
    </form>
  );
}
