"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import StatsCard from "@/components/admin/StatsCard";
import DataTable, { Column } from "@/components/admin/DataTable";
import Badge from "@/components/ui/Badge";
import StatusNotice from "@/components/ui/StatusNotice";
import LoadingState from "@/components/ui/LoadingState";
import { apiFetch } from "@/lib/api";
import { formatDate, formatPrice } from "@/lib/utils";
import type { IOrder, IUser } from "@/types";
import styles from "./admin.module.css";

interface LowStockItem {
  _id: string;
  name: string;
  slug: string;
  stock: number;
}

interface AdminStats {
  totalRevenue: number;
  orderCount: number;
  productCount: number;
  customerCount: number;
  statusBreakdown: Record<string, number>;
  recentOrders: (IOrder & { user: IUser })[];
  ordersToFulfill: number;
  pendingPayments: number;
  outOfStock: number;
  lowStock: LowStockItem[];
}

const STATUS_VARIANT: Record<IOrder["status"], "warning" | "info" | "success" | "error"> = {
  pending: "warning",
  processing: "info",
  shipped: "info",
  delivered: "success",
  cancelled: "error",
};

export default function AdminDashboardPage() {
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch("/api/admin/stats")
      .then((res) => res.json())
      .then((data) => {
        if (data.success) setStats(data.data);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const orderColumns: Column<IOrder & { user: IUser }>[] = [
    {
      key: "orderNumber",
      name: "Order Number",
      render: (o) => (
        <Link
          href={`/admin/orders/${o._id}`}
          className={styles.orderLink}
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
        <div className={styles.customerCol}>
          <span className={styles.customerName}>
            {o.user?.name || o.shippingAddress?.fullName || "Guest Customer"}
          </span>
          {o.user?.email && (
            <span className={styles.customerEmail}>{o.user.email}</span>
          )}
        </div>
      ),
    },
    {
      key: "totalAmount",
      name: "Total Amount",
      render: (o) => (
        <span className={styles.orderAmount}>
          {formatPrice(o.totalAmount)}
        </span>
      ),
    },
    {
      key: "status",
      name: "Status",
      render: (o) => (
        <Badge variant={STATUS_VARIANT[o.status] || "info"}>
          {o.status}
        </Badge>
      ),
    },
    {
      key: "createdAt",
      name: "Date Placed",
      render: (o) => (
        <span className={styles.dateCol}>
          {formatDate(o.createdAt)}
        </span>
      ),
    },
  ];

  if (loading) {
    return (
      <div style={{ padding: "var(--space-12) 0" }}>
        <LoadingState label="Loading dashboard metrics" />
      </div>
    );
  }

  if (!stats) {
    return (
      <StatusNotice variant="error" action={{ label: "Try again", onClick: () => window.location.reload() }}>
        Dashboard data couldn’t be loaded.
      </StatusNotice>
    );
  }

  return (
    <div className={styles.dashboard}>
      {/* Page Header */}
      <header className={styles.pageHeader}>
        <div>
          <h1 className={styles.pageTitle}>Store overview</h1>
        </div>
        <div className={styles.headerActions}>
          <Link href="/admin/products/new" className={styles.primaryBtn}>
            + Add product
          </Link>
          <Link href="/admin/orders" className={styles.secondaryBtn}>
            View orders
          </Link>
        </div>
      </header>

      {/* Primary KPI Metrics Grid */}
      <div className={styles.statsGrid}>
        <StatsCard
          label="Revenue"
          value={formatPrice(stats?.totalRevenue ?? 0)}
          sublabel="All paid sales"
          variant="accent"
        />
        <StatsCard
          label="Orders"
          value={stats?.orderCount ?? 0}
          sublabel="All time"
        />
        <StatsCard
          label="Products"
          value={stats?.productCount ?? 0}
          sublabel="Visible on storefront"
        />
        <StatsCard
          label="Customers"
          value={stats?.customerCount ?? 0}
          sublabel="Registered accounts"
        />
      </div>

      {/* Actionable Queues Strip */}
      <section className={styles.opsGrid} aria-label="Operational queues">
        <Link href="/admin/orders?status=pending" className={styles.opCard}>
          <span className={styles.opValue}>{stats?.ordersToFulfill ?? 0}</span>
          <span className={styles.opLabel}>To fulfil</span>
          <span className={styles.opHint}>Pending &amp; processing orders →</span>
        </Link>
        <Link href="/admin/orders" className={styles.opCard}>
          <span
            className={styles.opValue}
            style={{
              color: (stats?.pendingPayments ?? 0) > 0 ? "var(--color-warning)" : undefined,
            }}
          >
            {stats?.pendingPayments ?? 0}
          </span>
          <span className={styles.opLabel}>Pending payments</span>
          <span className={styles.opHint}>Awaiting verification →</span>
        </Link>
        <Link href="/admin/products" className={styles.opCard}>
          <span
            className={styles.opValue}
            style={{
              color: (stats?.outOfStock ?? 0) > 0 ? "var(--color-error)" : undefined,
            }}
          >
            {stats?.outOfStock ?? 0}
          </span>
          <span className={styles.opLabel}>Out of stock</span>
          <span className={styles.opHint}>Items requiring restock →</span>
        </Link>
      </section>

      {/* Low Stock Alerts */}
      {stats?.lowStock && stats.lowStock.length > 0 && (
        <section className={styles.section}>
          <div className={styles.sectionHead}>
            <div>
              <h2 className={styles.sectionTitle}>Low stock</h2>
              <p className={styles.sectionSubtitle}>
                Items with 5 or fewer remaining units in active stock.
              </p>
            </div>
            <Link href="/admin/products" className={styles.sectionLink}>
              Manage inventory →
            </Link>
          </div>

          <div className={styles.lowStockGrid}>
            {stats.lowStock.map((p) => (
              <Link
                key={p._id}
                href={`/admin/products/${p._id}`}
                className={styles.lowStockCard}
              >
                <span className={styles.lowStockName}>{p.name}</span>
                <span className={styles.lowStockQty}>{p.stock} units left</span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Recent orders Table */}
      <section className={styles.section}>
        <div className={styles.sectionHead}>
          <div>
            <h2 className={styles.sectionTitle}>Recent orders</h2>
          </div>
          <Link href="/admin/orders" className={styles.sectionLink}>
            All orders →
          </Link>
        </div>

        <DataTable
          columns={orderColumns}
          data={stats?.recentOrders ?? []}
          emptyMessage="No recent orders"
          emptyDescription="New orders will appear here."
        />
      </section>
    </div>
  );
}
