import { Suspense } from "react";
import type { Metadata } from "next";
import ProductsContent, { ProductGridLoading } from "./ProductsContent";
import { SITE_URL } from "@/lib/seo";
import styles from "./products.module.css";

export const dynamic = "force-dynamic";

const TITLE = "Shop premium electronics";
const DESCRIPTION =
  "Browse TechChasers' curated electronics, components, and considered tech objects.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/products" },
  openGraph: {
    title: `${TITLE} | TechChasers`,
    description: DESCRIPTION,
    url: `${SITE_URL}/products`,
    siteName: "TechChasers",
    locale: "en_IN",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: `${TITLE} | TechChasers`,
    description: DESCRIPTION,
  },
};

export default function ProductsPage() {
  return (
    <Suspense
      fallback={
        <div className={styles.page}>
          <div className="container">
            <ProductGridLoading />
          </div>
        </div>
      }
    >
      <ProductsContent />
    </Suspense>
  );
}
