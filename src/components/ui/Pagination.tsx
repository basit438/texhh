"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import styles from "./Pagination.module.css";

type PaginationProps = {
  page: number;
  totalPages: number;
} & (
  | { pageHref: (page: number) => string; onNavigate: () => void }
  | { onPageChange: (page: number) => void }
);

export default function Pagination(props: PaginationProps) {
  const { page, totalPages } = props;
  if (totalPages <= 1) return null;

  // Keep the current page and its two nearest neighbours even on small screens.
  const start = Math.max(1, Math.min(page - 1, totalPages - 2));
  const end = Math.min(totalPages, start + 2);
  const pages: (number | null)[] = [];
  if (start > 1) pages.push(1);
  if (start > 2) pages.push(start === 3 ? 2 : null);
  for (let p = start; p <= end; p++) pages.push(p);
  if (end < totalPages - 1) pages.push(end === totalPages - 2 ? end + 1 : null);
  if (end < totalPages) pages.push(totalPages);

  function control(target: number, label: string, content: ReactNode, extra = false) {
    const className = extra ? `${styles.btn} ${styles.extra}` : styles.btn;
    if (target === page) {
      return (
        <span key={target} className={className} aria-current="page">
          <span className="sr-only">{label}</span>
          <span aria-hidden="true">{content}</span>
        </span>
      );
    }
    if (target < 1 || target > totalPages) {
      return <button key={target} type="button" className={className} aria-label={label} disabled>{content}</button>;
    }
    return "pageHref" in props ? (
      <Link key={target} className={className} aria-label={label} href={props.pageHref(target)} onNavigate={props.onNavigate} scroll={false}>
        {content}
      </Link>
    ) : (
      <button key={target} type="button" className={className} aria-label={label} onClick={() => props.onPageChange(target)}>
        {content}
      </button>
    );
  }

  return (
    <nav className={styles.pagination} aria-label="Pagination">
      {control(page - 1, "Previous page", (
        <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path d="M12 4l-6 6 6 6" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ))}
      {pages.map((p, index) => p === null ? (
        <span key={`gap-${index}`} className={styles.extra} aria-hidden="true">…</span>
      ) : control(p, `Page ${p} of ${totalPages}`, p, p < start || p > end))}
      {control(page + 1, "Next page", (
        <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path d="M8 4l6 6-6 6" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ))}
    </nav>
  );
}
