"use client";

import { TextField } from "@/components/ui/Fields";

import Select from "@/components/ui/Select";

import React, { useEffect, useState, useMemo } from "react";
import Link from "next/link";
import StatusNotice from "@/components/ui/StatusNotice";
import DataTable, { Column } from "@/components/admin/DataTable";
import Pagination from "@/components/ui/Pagination";
import Badge from "@/components/ui/Badge";
import { apiFetch, readListResponse } from "@/lib/api";
import { formatDate, formatPrice } from "@/lib/utils";
import type { IOrder, IUser } from "@/types";
import styles from "../admin.module.css";

const STATUS_VARIANT: Record<
  IOrder["status"],
  "success" | "info" | "warning" | "error" | "neutral"
> = {
  pending: "warning",
  processing: "info",
  shipped: "info",
  delivered: "success",
  cancelled: "error",
};

export default function AdminOrdersPage() {
  const [orders, setOrders] = useState<(IOrder & { user: IUser })[]>([]);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);

  const PER_PAGE = 25;

  // A new filter or search starts from the first page again.
  useEffect(() => {
    setPage(1);
  }, [statusFilter, search]);

  useEffect(() => {
    const params = new URLSearchParams();
    params.set("limit", String(PER_PAGE));
    params.set("page", String(page));
    if (statusFilter) params.set("status", statusFilter);
    if (search.trim()) params.set("search", search.trim());
    setLoading(true);
    const timeout = setTimeout(() => {
      apiFetch(`/api/orders?${params.toString()}`)
        .then(readListResponse)
        .then((data) => {
          setOrders(data.data || []);
          setTotalPages(data.pagination?.totalPages || 1);
          setTotal(data.pagination?.total || 0);
        })
        .then(() => setFailed(false))
        .catch(() => setFailed(true))
        .finally(() => setLoading(false));
    }, 200);
    return () => clearTimeout(timeout);
  }, [statusFilter, search, page]);

  const columns: Column<IOrder & { user: IUser }>[] = useMemo(
    () => [
      {
        key: "orderNumber",
        name: "Order #",
        render: (o) => (
          <Link
            href={`/admin/orders/${o._id}`}
            style={{ color: "var(--color-accent)", fontWeight: 600 }}
          >
            {o.orderNumber}
          </Link>
        ),
      },
      {
        key: "user",
        name: "Customer",
        sortable: false,
        render: (o) => (
          <div>
            <div style={{ fontWeight: 500 }}>{o.user?.name || "—"}</div>
            <div style={{ fontSize: "var(--text-xs)", color: "var(--color-text-muted)" }}>
              {o.user?.email}
            </div>
          </div>
        ),
      },
      {
        key: "items",
        name: "Items",
        sortable: false,
        render: (o) => o.items.length,
      },
      {
        key: "totalAmount",
        name: "Total",
        render: (o) => formatPrice(o.totalAmount),
      },
      {
        key: "status",
        name: "Status",
        render: (o) => (
          <Badge variant={STATUS_VARIANT[o.status]}>{o.status}</Badge>
        ),
      },
      {
        key: "createdAt",
        name: "Date",
        render: (o) => formatDate(o.createdAt),
      },
    ],
    []
  );

  return (
    <>
      <header className={styles.pageHeader}>
        <div>
          <h1 className={styles.pageTitle}>
            Orders {!loading && !failed && <span className={styles.resultCount}>{total}</span>}
          </h1>
        </div>
      </header>

      <div className={styles.toolbar}>
        <TextField
          type="search"
          aria-label="Search records"
          placeholder="Search by order number…"
          className={styles.searchInput}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Select
          aria-label="Filter by order status"
          value={statusFilter}
          onValueChange={value => setStatusFilter(value)}
          options={[
            { value: "", label: "All Statuses" },
            { value: "pending", label: "Pending" },
            { value: "processing", label: "Processing" },
            { value: "shipped", label: "Shipped" },
            { value: "delivered", label: "Delivered" },
            { value: "cancelled", label: "Cancelled" },
          ]}
        />
      </div>

      {failed && !loading ? (
        <StatusNotice variant="error" action={{ label: "Try again", onClick: () => window.location.reload() }}>
          Couldn’t load orders.
        </StatusNotice>
      ) : loading ? (
        <div className={styles.loading}>Loading orders…</div>
      ) : (
        <>
          <DataTable
            columns={columns}
            data={orders}
            emptyMessage="No orders yet"
            emptyDescription="When customers place orders, they will appear here."
          />
          <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
        </>
      )}
    </>
  );
}
