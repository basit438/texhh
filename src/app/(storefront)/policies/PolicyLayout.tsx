import type { ReactNode } from "react";
import styles from "./policy.module.css";

interface PolicyLayoutProps {
  title: string;
  updated: string;
  children: ReactNode;
}

/** Shared shell for the legal pages so they read as one document set. */
export default function PolicyLayout({
  title,
  updated,
  children,
}: PolicyLayoutProps) {
  return (
    <div className={styles.page}>
      <div className="container-reading">
        <h1 className={styles.title}>{title}</h1>
        <p className={styles.updated}>Last updated: {updated}</p>
        <div className={styles.body}>{children}</div>
      </div>
    </div>
  );
}

export { styles as policyStyles };
