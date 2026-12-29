"use client";

import React, { useEffect } from "react";
import Link from "next/link";
import styles from "@/components/ui/ErrorBoundary.module.css";

const isDev = process.env.NODE_ENV !== "production";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Route error boundary:", error);
  }, [error]);

  return (
    <div role="alert" className={styles.fallback}>
      <div className={styles.icon} aria-hidden="true">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
          <circle cx="12" cy="12" r="10" />
          <line x1="12" y1="8" x2="12" y2="12" strokeLinecap="round" />
          <line x1="12" y1="16" x2="12.01" y2="16" strokeLinecap="round" />
        </svg>
      </div>
      <h1 className={styles.title}>Something went wrong</h1>
      <p className={styles.description}>
        We hit an unexpected issue loading this page. Try again or return to the storefront.
      </p>
      {isDev && error?.message && (
        <pre className={styles.devDetail}>{error.message}</pre>
      )}
      <div className={styles.actions}>
        <button type="button" className={styles.primaryBtn} onClick={reset}>
          Try again
        </button>
        <Link href="/" className={styles.secondaryLink}>
          Back to store
        </Link>
      </div>
    </div>
  );
}
