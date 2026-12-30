import styles from "./productDetail.module.css";

export default function ProductLoading() {
  return (
    <div className={styles.page} role="status">
      <span className="sr-only">Loading product details…</span>
      <div className="container" aria-hidden="true">
        <div className={`skeleton ${styles.loadingCrumb}`} />
        <div className={styles.stage}>
          <div className={`skeleton ${styles.loadingGallery}`} />
          <div className={styles.loadingInfo}>
            <span className="skeleton" />
            <span className="skeleton" />
            <span className="skeleton" />
            <span className="skeleton" />
          </div>
        </div>
      </div>
    </div>
  );
}
