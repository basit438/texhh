import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { apiUrl } from "@/lib/api";

interface PageProps {
  params: Promise<{ slug: string }>;
}

type CategorySummary = { name: string; slug: string; description?: string };

/** Looks the slug up in the active category list the API publishes. */
async function getCategory(slug: string): Promise<CategorySummary | null> {
  try {
    const res = await fetch(apiUrl('/api/categories'), {
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const body = await res.json();
    const list = (body?.data ?? body) as CategorySummary[] | null;
    if (!Array.isArray(list)) return null;
    return list.find((category) => category.slug === slug) ?? null;
  } catch {
    // The page itself handles an unreachable API gracefully.
    return null;
  }
}

// This route only exists to forward a legacy category URL to the filtered
// listing, so it is never a canonical destination worth indexing.
export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const category = await getCategory(slug);
  return {
    title: category ? category.name : 'Category not found',
    description: category?.description || undefined,
    robots: { index: false, follow: true },
  };
}

export default async function CategoryRedirectPage({ params }: PageProps) {
  const { slug } = await params;

  const cat = await getCategory(slug);
  if (cat) {
    redirect(`/products?category=${slug}`);
  }

  return (
    <div className="container" style={{ padding: "var(--space-16) 0", textAlign: "center" }}>
      <h1>Category not found</h1>
      <p style={{ color: "var(--color-text-secondary)", marginTop: "var(--space-3)" }}>
        The category you&apos;re looking for doesn&apos;t exist.
      </p>
      <Link
        href="/products"
        style={{ display: "inline-block", marginTop: "var(--space-5)", color: "var(--color-accent)" }}
      >
        View products
      </Link>
    </div>
  );
}
