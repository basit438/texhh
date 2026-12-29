"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import FocusMode from "@/components/ui/FocusMode";
import { useCartStore } from "@/store/cartStore";
import { useAuth } from "@/context/AuthContext";
import { cachedApiRequest } from "@/lib/api";
import CartFocus from "./CartFocus";
import SearchBar from "./SearchBar";
import styles from "./Header.module.css";

interface NavCategory {
  _id: string;
  name: string;
  slug: string;
}

type Panel = "search" | "cart" | "menu";

export default function Header() {
  const pathname = usePathname();
  const [panel, setPanel] = useState<Panel | null>(null);
  const [hasMounted, setHasMounted] = useState(false);
  const [categories, setCategories] = useState<NavCategory[]>([]);
  const itemCount = useCartStore(s => s.getItemCount());
  const count = hasMounted ? itemCount : 0;
  const { isAuthenticated } = useAuth();
  const accountHref = isAuthenticated ? "/account" : "/auth/login";
  const accountLabel = isAuthenticated ? "My account" : "Sign in";

  useEffect(() => {
    setHasMounted(true);
    let active = true;
    cachedApiRequest<{ data?: NavCategory[] }>("/api/categories", {
      ttlMs: 5 * 60_000,
    }).then((result) => {
      if (active && result.ok && Array.isArray(result.value.data)) {
        setCategories(result.value.data);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  function openPanel(name: Panel, trigger: HTMLButtonElement) {
    // Safari doesn't focus clicked buttons. Give the dialog a return target.
    trigger.focus({ preventScroll: true });
    setPanel(name);
  }

  function closePanel() {
    setPanel(null);
  }

  return (
    <>
      <header className={styles.header} id="main-header">
        <div className={styles.inner}>
          <Link href="/" className={styles.logo} id="header-logo">
            <Image
              src="/logo.svg"
              alt="TechChasers"
              width={1316}
              height={276}
              className={styles.logoImage}
              priority
              unoptimized
            />
          </Link>

          <nav className={styles.quickNav} aria-label="Primary navigation">
            <Link className={styles.link} href="/products" aria-current={pathname === "/products" ? "page" : undefined} id="nav-products">
              All products
            </Link>
            <Link className={styles.link} href="/pc-builder" aria-current={pathname === "/pc-builder" ? "page" : undefined} id="nav-pc-builder">
              Build a PC
            </Link>
          </nav>

          <div className={styles.actions}>
            <button
              type="button"
              className={styles.search}
              aria-label="Search"
              aria-haspopup="dialog"
              onClick={event => openPanel("search", event.currentTarget)}
              id="header-search"
            >
              <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
                <circle cx="10.5" cy="10.5" r="7.5" />
                <path d="m16 16 5 5" strokeLinecap="round" />
              </svg>
              <span>Search</span>
            </button>

            <Link className={styles.link} href={accountHref} aria-label={accountLabel} id="header-account">
              <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
                <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                <circle cx="12" cy="7" r="4" />
              </svg>
            </Link>

            <button
              type="button"
              aria-label={`Cart, ${count} ${count === 1 ? "item" : "items"}`}
              aria-haspopup="dialog"
              onClick={event => openPanel("cart", event.currentTarget)}
              id="header-cart"
            >
              <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
                <path d="M3 6h18M16 10a4 4 0 0 1-8 0" />
              </svg>
              {count > 0 && (
                <span className={styles.cartBadge} aria-hidden="true">
                  {count > 99 ? "99+" : count}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={event => openPanel("menu", event.currentTarget)}
              aria-label="Open menu"
              aria-haspopup="dialog"
              aria-expanded={panel === "menu"}
              id="header-menu"
            >
              <svg width="21" height="21" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M3 6h18M3 12h18M3 18h18" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
              </svg>
            </button>
          </div>
        </div>
      </header>

      {panel === "search" && (
        <FocusMode label="Search" onClose={closePanel}>
          <SearchBar onClose={closePanel} />
        </FocusMode>
      )}
      {panel === "cart" && <CartFocus onClose={closePanel} />}
      {panel === "menu" && (
        <FocusMode label="Menu" onClose={closePanel}>
          <nav id="storefront-menu" className={styles.menu} aria-label="Store navigation">
            <div className={styles.destinations}>
              <Link className={styles.link} href="/products" onNavigate={closePanel}>All products</Link>
              <Link className={styles.link} href="/pc-builder" onNavigate={closePanel}>Build a PC</Link>
              <Link className={styles.link} href={accountHref} onNavigate={closePanel}>{accountLabel}</Link>
              <Link className={styles.link} href="/cart" onNavigate={closePanel}>Cart</Link>
            </div>
            {categories.length > 0 && (
              <div className={styles.categories}>
                <h2>Categories</h2>
                {categories.map(category => (
                  <Link className={styles.link} key={category._id} href={`/products?category=${category.slug}`} onNavigate={closePanel}>
                    {category.name}
                  </Link>
                ))}
              </div>
            )}
          </nav>
        </FocusMode>
      )}
    </>
  );
}
