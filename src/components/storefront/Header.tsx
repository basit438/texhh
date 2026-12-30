"use client";

import { useEffect, useRef, useState } from "react";
import localFont from "next/font/local";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCartStore } from "@/store/cartStore";
import { useAuth } from "@/context/AuthContext";
import { cachedApiRequest } from "@/lib/api";
import CartFocus from "./CartFocus";
import SearchBar from "./SearchBar";
import styles from "./Header.module.css";

const display = localFont({
  src: "../../../node_modules/@fontsource-variable/newsreader/files/newsreader-latin-standard-normal.woff2",
  display: "swap",
  preload: false,
});

type Panel = "menu" | "search" | "cart" | null;
type Category = { name: string; slug: string };

export default function Header() {
  const pathname = usePathname();
  const [panel, setPanel] = useState<Panel>(null);
  const [mounted, setMounted] = useState(false);
  const [categories, setCategories] = useState<Category[]>([]);
  const count = useCartStore(s => s.getItemCount());
  const { isAuthenticated } = useAuth();
  const bar = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const expanded = panel === "menu" || panel === "search";

  function close() {
    setPanel(null);
  }

  useEffect(() => {
    setMounted(true);
    function shortcut(event: KeyboardEvent) {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey || event.defaultPrevented) return;
      if (document.querySelector("dialog[open]") || (event.target instanceof HTMLElement &&
        (event.target.isContentEditable || event.target.matches("input, textarea, select")))) return;
      event.preventDefault();
      setPanel("search");
    }
    document.addEventListener("keydown", shortcut);
    return () => document.removeEventListener("keydown", shortcut);
  }, []);

  useEffect(() => {
    const element = bar.current!;
    element.removeAttribute("data-tucked");
    if (panel) return;

    // Ignore small direction changes from trackpads and touch scrolling.
    let anchor = window.scrollY;
    function onScroll() {
      const y = Math.max(0, window.scrollY);
      if (y > 0 && Math.abs(y - anchor) < 12) return;
      element.toggleAttribute("data-tucked", y > 96 && y > anchor);
      anchor = y;
    }
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [panel, pathname]);

  useEffect(() => {
    if (panel !== "search") return;
    cachedApiRequest<{ data: Category[] }>("/api/categories", { ttlMs: 300_000 })
      .then(result => {
        if (result.ok && Array.isArray(result.value.data)) setCategories(result.value.data);
      });
  }, [panel]);

  useEffect(() => {
    if (!expanded) return;
    function outside(event: Event) {
      if (event.target instanceof Node && !bar.current?.contains(event.target)) close();
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      close();
      toggle.current?.focus({ preventScroll: true });
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [expanded]);

  const links = [
    ["Shop", "/products"],
    ["Build a PC", "/pc-builder"],
    [isAuthenticated ? "My account" : "Sign in", isAuthenticated ? "/account" : "/auth/login"],
    ["Help & support", "/policies/contact"],
  ];

  return (
    <>
      <header className={styles.header} id="main-header" onBlur={event => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget) && expanded) close();
      }}>
        <div className={styles.bar} ref={bar} data-open={expanded}>
          <div className={styles.row}>
            <Link href="/" className={styles.logo} onNavigate={close} translate="no">TechChasers</Link>
            <nav className={styles.quick} aria-label="Quick links" inert={expanded}>
              {links.slice(0, 2).map(([label, href]) => (
                <Link className={styles.link} key={href} href={href} aria-current={pathname === href ? "page" : undefined}>{label}</Link>
              ))}
              <button type="button" onClick={() => setPanel("search")} aria-keyshortcuts="/">Search</button>
            </nav>
            <div className={styles.actions}>
              <button type="button" className={styles.cart} id="header-cart" aria-haspopup="dialog"
                onClick={event => {
                  event.currentTarget.focus({ preventScroll: true });
                  setPanel("cart");
                }}>
                Cart{mounted && count > 0 ? ` (${count})` : ""}
              </button>
              <button type="button" className={styles.toggle} id="header-menu" ref={toggle}
                aria-controls="storefront-menu" aria-expanded={expanded}
                onClick={() => setPanel(expanded ? null : "menu")}>
                {expanded ? "Close" : "Menu"}
              </button>
            </div>
          </div>
          <div id="storefront-menu" className={styles.body} inert={!expanded}>
            {panel === "search" ? (
              <div className={styles.search}>
                <SearchBar inline autoFocus onNavigate={close} />
                <nav className={styles.categories} aria-label="Shop by category">
                  {categories.map(category => (
                    <Link className={styles.link} key={category.slug} href={`/products?category=${category.slug}`} onNavigate={close}>
                      {category.name}
                    </Link>
                  ))}
                </nav>
              </div>
            ) : (
              <nav className={`${styles.menu} ${display.className}`} aria-label="Store navigation">
                {links.map(([label, href]) => (
                  <Link className={styles.link} href={href} key={href} onNavigate={close} aria-current={pathname === href ? "page" : undefined}>
                    {label}
                  </Link>
                ))}
                <button type="button" onClick={() => setPanel("search")}>Search</button>
              </nav>
            )}
          </div>
        </div>
      </header>
      {panel === "cart" && <CartFocus onClose={close} />}
    </>
  );
}
