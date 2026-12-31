"use client";

import { TextField } from "@/components/ui/Fields";

import React, { useEffect, useState, useMemo } from "react";
import StatusNotice from "@/components/ui/StatusNotice";
import DataTable, { Column } from "@/components/admin/DataTable";
import Pagination from "@/components/ui/Pagination";
import Badge from "@/components/ui/Badge";
import { apiFetch, readListResponse } from "@/lib/api";
import { formatDate, formatPrice } from "@/lib/utils";
import styles from "../admin.module.css";

interface CustomerRow {
  _id: string;
  name: string;
  email: string;
  phone?: string;
  orderCount: number;
  totalSpent: number;
  createdAt: string;
}

export default function AdminCustomersPage() {
  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);

  const PER_PAGE = 25;

  // Searching starts from the first page again.
  useEffect(() => {
    setPage(1);
  }, [search]);

  // Filtering happens server-side, so a large customer list is never all in memory.
  useEffect(() => {
    const params = new URLSearchParams();
    params.set("limit", String(PER_PAGE));
    params.set("page", String(page));
    if (search.trim()) params.set("search", search.trim());
    setLoading(true);
    const timeout = setTimeout(() => {
      apiFetch(`/api/admin/customers?${params.toString()}`)
        .then(readListResponse)
        .then((data) => {
          setCustomers(data.data || []);
          setTotalPages(data.pagination?.totalPages || 1);
          setTotal(data.pagination?.total || 0);
        })
        .then(() => setFailed(false))
        .catch(() => setFailed(true))
        .finally(() => setLoading(false));
    }, 200);
    return () => clearTimeout(timeout);
  }, [search, page]);

  const columns: Column<CustomerRow>[] = useMemo(
    () => [
      {
        key: "name",
        name: "Customer",
        render: (c) => (
          <div className={styles.cellName}>
            <div
              style={{
                width: 36,
                height: 36,
                borderRadius: "var(--radius-full)",
                background: "var(--color-accent-subtle)",
                color: "var(--color-accent)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontWeight: 700,
              }}
            >
              {c.name.charAt(0).toUpperCase()}
            </div>
            <div>
              <div className={styles.cellNameText}>{c.name}</div>
              <div className={styles.cellNameSub}>{c.email}</div>
            </div>
          </div>
        ),
      },
      {
        key: "orderCount",
        name: "Orders",
        render: (c) => (
          <Badge variant={c.orderCount > 0 ? "info" : "neutral"}>
            {c.orderCount}
          </Badge>
        ),
      },
      {
        key: "totalSpent",
        name: "Total Spent",
        render: (c) => formatPrice(c.totalSpent),
      },
      {
        key: "createdAt",
        name: "Joined",
        render: (c) => formatDate(c.createdAt),
      },
    ],
    []
  );

  return (
    <>
      <header className={styles.pageHeader}>
        <div>
          <h1 className={styles.pageTitle}>
            Customers {!loading && !failed && <span className={styles.resultCount}>{total}</span>}
          </h1>
        </div>
      </header>

      <div className={styles.toolbar}>
        <TextField
          type="search"
          aria-label="Search records"
          placeholder="Search by name or email…"
          className={styles.searchInput}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {failed && !loading ? (
        <StatusNotice variant="error" action={{ label: "Try again", onClick: () => window.location.reload() }}>
          Couldn’t load customers.
        </StatusNotice>
      ) : loading ? (
        <div className={styles.loading}>Loading customers…</div>
      ) : (
        <>
          <DataTable
            columns={columns}
            data={customers}
            emptyMessage="No customers found"
            emptyDescription="When users register, they will appear here."
          />
          <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
        </>
      )}
    </>
  );
}
