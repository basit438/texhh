import { redirect } from "next/navigation";
import SearchBar from "@/components/storefront/SearchBar";
import styles from "./page.module.css";

type SearchParams = Promise<{ q?: string | string[]; page?: string | string[] }>;

export default async function SearchPage({ searchParams }: { searchParams: SearchParams }) {
  const { q, page } = await searchParams;
  const query = (Array.isArray(q) ? q[0] : q)?.trim();
  if (query) {
    const params = new URLSearchParams({ search: query });
    if (typeof page === "string") params.set("page", page);
    redirect(`/products?${params}`);
  }

  return (
    <div className={styles.page}>
      <h1>Search products</h1>
      <SearchBar autoFocus />
    </div>
  );
}
