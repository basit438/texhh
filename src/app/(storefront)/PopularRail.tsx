"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import styles from "./page.module.css";

export default function PopularRail({ children }: { children: ReactNode }) {
  const rail = useRef<HTMLDivElement>(null);
  const [canGoBack, setCanGoBack] = useState(false);
  const [canGoForward, setCanGoForward] = useState(false);

  useEffect(() => {
    const row = rail.current!;
    const update = () => {
      setCanGoBack(row.scrollLeft > 1);
      setCanGoForward(row.scrollLeft + row.clientWidth < row.scrollWidth - 1);
    };
    const observer = new ResizeObserver(update);
    observer.observe(row);
    row.addEventListener("scroll", update);
    return () => {
      observer.disconnect();
      row.removeEventListener("scroll", update);
    };
  }, []);

  function page(direction: number) {
    const row = rail.current!;
    row.scrollBy({ left: direction * row.clientWidth });
  }

  return (
    <>
      <div className={styles.sectionHead}>
        <h2 id="popular-heading" className={styles.sectionTitle}>Popular right now</h2>
        {canGoBack || canGoForward ? (
          <div className={styles.railControls}>
            <button type="button" aria-label="Previous popular products" disabled={!canGoBack} onClick={() => page(-1)}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="m15 5-7 7 7 7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
            <button type="button" aria-label="Next popular products" disabled={!canGoForward} onClick={() => page(1)}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="m9 5 7 7-7 7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          </div>
        ) : (
          <Link href="/products" className={styles.sectionLink}>View all</Link>
        )}
      </div>
      <div className={styles.productRow} ref={rail}>{children}</div>
    </>
  );
}
