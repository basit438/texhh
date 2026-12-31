"use client";

import StatusNotice from "@/components/ui/StatusNotice";

import React, { useEffect, useState, use } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import ProductForm, { ProductFormData } from "@/components/admin/ProductForm";
import { useToast } from "@/components/ui/Toast";
import { apiFetch } from "@/lib/api";
import type { IProduct, ICategory } from "@/types";
import styles from "../../admin.module.css";

interface PageProps {
  params: Promise<{ id: string }>;
}

export default function EditProductPage({ params }: PageProps) {
  const { id } = use(params);
  const router = useRouter();
  const { showToast } = useToast();
  const [product, setProduct] = useState<IProduct | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    apiFetch(`/api/products/${id}`)
      .then(res => {
        if (!res.ok && res.status !== 404) throw new Error("Request failed");
        return res.json();
      })
      .then((data) => {
        if (data.success && data.data) setProduct(data.data);
      })
      .catch(() => setLoadFailed(true))
      .finally(() => setLoading(false));
  }, [id]);

  const handleSubmit = async (data: ProductFormData) => {
    setSubmitting(true);
    try {
      const specifications: Record<string, string> = {};
      for (const s of data.specifications) {
        if (s.key && s.value) specifications[s.key] = s.value;
      }
      const payload = {
        ...data,
        specifications,
        price: Number(data.price),
        stock: Number(data.stock),
        comparePrice: data.comparePrice ? Number(data.comparePrice) : null,
      };
      const res = await apiFetch(`/api/products/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result = await res.json();
      if (res.ok && result.success) {
        showToast("Product updated", "success");
        router.push("/admin/products");
      } else {
        showToast(result.error || "Failed to update product", "error");
      }
    } catch {
      showToast("Network error", "error");
    } finally {
      setSubmitting(false);
    }
  };

  if (loadFailed) {
    return (
      <StatusNotice variant="error" action={{ label: "Try again", onClick: () => window.location.reload() }}>
        Could not load product. Check your connection and try again.
      </StatusNotice>
    );
  }

  if (loading) {
    return <div className={styles.loading}>Loading product…</div>;
  }
  if (!product) {
    return (
      <div className={styles.loading}>
        Product not found.{" "}
        <Link href="/admin/products" style={{ color: "var(--color-accent)" }}>
          Back to list
        </Link>
      </div>
    );
  }

  const categoryId =
    typeof product.category === "string"
      ? product.category
      : (product.category as ICategory)?._id;

  const initialData = {
    name: product.name,
    slug: product.slug,
    description: product.description,
    shortDescription: product.shortDescription,
    price: product.price,
    comparePrice: (product.comparePrice ?? "") as number | "",
    brand: product.brand,
    category: categoryId || "",
    stock: product.stock,
    tags: product.tags || [],
    images: product.images || [],
    specifications: Object.entries(product.specifications || {}).map(
      ([key, value]) => ({ key, value })
    ),
  };

  return (
    <>
      <header className={styles.pageHeader}>
        <div>
          <div className={styles.pageHeaderEyebrowRow}>
            <Link
              href="/admin/products"
              className={styles.pageHeaderEyebrow}
              style={{ color: "var(--color-ink)" }}
            >
              ← Products
            </Link>
          </div>
          <h1 className={styles.pageTitle}>Edit product</h1>
          <p className={styles.pageSubtitle}>
            Updating <strong>{product.name}</strong>. Changes go live the
            moment you save.
          </p>
        </div>
      </header>
      <ProductForm
        initialData={initialData}
        onSubmit={handleSubmit}
        isSubmitting={submitting}
      />
    </>
  );
}
