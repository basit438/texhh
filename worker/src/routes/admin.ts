import { Hono } from 'hono';
import { and, count, desc, eq, gt, inArray, like, lte, ne, or, sql, type SQL } from 'drizzle-orm';
import { getDb, serializeOrder, serializeUser } from '../db';
import { orders, products, users } from '../db/schema';
import { expirePendingOrders } from '../lib/pendingOrders';
import { requireAdmin } from '../middleware/auth';
import type { AppEnv } from '../types/env';

const router = new Hono<AppEnv>();

const LOW_STOCK_THRESHOLD = 5;

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`);
}

function parseClamped(value: string | undefined, fallback: number, max: number): number {
  const parsed = Number.parseInt(value ?? '', 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(1, parsed));
}

router.get('/stats', requireAdmin, async (c) => {
  try {
    const db = getDb(c.env.DB);

    // The cron runs daily; refreshing here keeps the dashboard clean sooner
    // whenever an admin opens it.
    await expirePendingOrders(c.env);

    const [revenueRows, orderCountRows, productCountRows, customerCountRows] = await Promise.all([
      db
        .select({ value: sql<number>`coalesce(sum(${orders.totalAmount}), 0)` })
        .from(orders)
        .where(eq(orders.paymentStatus, 'paid')),
      db.select({ value: count() }).from(orders).where(ne(orders.paymentStatus, 'abandoned')),
      db.select({ value: count() }).from(products).where(eq(products.isActive, true)),
      db.select({ value: count() }).from(users).where(eq(users.role, 'customer')),
    ]);

    const recentRows = await db
      .select()
      .from(orders)
      .where(ne(orders.paymentStatus, 'abandoned'))
      .orderBy(desc(orders.createdAt))
      .limit(10);

    const ownerIds = [...new Set(recentRows.map((row) => row.userId))];
    const ownerRows =
      ownerIds.length > 0
        ? await db
            .select({ id: users.id, name: users.name, email: users.email })
            .from(users)
            .where(inArray(users.id, ownerIds))
        : [];
    const owners = new Map<string, { id: string; name: string; email: string }>();
    for (const owner of ownerRows) owners.set(owner.id, owner);

    const recentOrders = recentRows.map((row) => {
      const owner = owners.get(row.userId);
      return serializeOrder(
        row,
        owner ? { _id: owner.id, name: owner.name, email: owner.email } : null
      );
    });

    const [statusRows, pendingRows, lowStock, outOfStockRows] = await Promise.all([
      db
        .select({ status: orders.status, value: count() })
        .from(orders)
        .where(ne(orders.paymentStatus, 'abandoned'))
        .groupBy(orders.status),
      db
        .select({ value: count() })
        .from(orders)
        .where(eq(orders.paymentStatus, 'pending')),
      db
        .select({
          _id: products.id,
          name: products.name,
          slug: products.slug,
          stock: products.stock,
        })
        .from(products)
        .where(
          and(
            eq(products.isActive, true),
            gt(products.stock, 0),
            lte(products.stock, LOW_STOCK_THRESHOLD)
          )
        )
        .orderBy(products.stock)
        .limit(8),
      db
        .select({ value: count() })
        .from(products)
        .where(and(eq(products.isActive, true), eq(products.stock, 0))),
    ]);

    const statusBreakdown: Record<string, number> = {};
    for (const entry of statusRows) {
      statusBreakdown[entry.status] = entry.value;
    }

    // Orders that need operational attention (placed/paid but not yet shipped).
    const ordersToFulfill = (statusBreakdown.pending ?? 0) + (statusBreakdown.processing ?? 0);

    return c.json({
      success: true,
      data: {
        totalRevenue: revenueRows[0]?.value ?? 0,
        orderCount: orderCountRows[0]?.value ?? 0,
        productCount: productCountRows[0]?.value ?? 0,
        customerCount: customerCountRows[0]?.value ?? 0,
        statusBreakdown,
        recentOrders,
        ordersToFulfill,
        pendingPayments: pendingRows[0]?.value ?? 0,
        outOfStock: outOfStockRows[0]?.value ?? 0,
        lowStock,
      },
    });
  } catch (error) {
    console.error('Get admin stats error:', error);
    return c.json({ success: false, error: 'Internal server error' }, 500);
  }
});

router.get('/customers', requireAdmin, async (c) => {
  try {
    const db = getDb(c.env.DB);
    const { searchParams } = new URL(c.req.url);
    const page = parseClamped(searchParams.get('page') ?? undefined, 1, Number.MAX_SAFE_INTEGER);
    const limit = parseClamped(searchParams.get('limit') ?? undefined, 25, 100);
    const search = searchParams.get('search')?.trim();

    const filters: SQL[] = [eq(users.role, 'customer')];
    if (search) {
      const pattern = `%${escapeLike(search)}%`;
      const searchFilter = or(like(users.name, pattern), like(users.email, pattern));
      if (searchFilter) filters.push(searchFilter);
    }
    const where = and(...filters);
    const skip = (page - 1) * limit;

    const [userRows, totals] = await Promise.all([
      db
        .select()
        .from(users)
        .where(where)
        .orderBy(desc(users.createdAt))
        .limit(limit)
        .offset(skip),
      db.select({ value: count() }).from(users).where(where),
    ]);

    const ids = userRows.map((row) => row.id);

    // Only the customers on this page need their order totals.
    const orderRows =
      ids.length > 0
        ? await db
            .select({
              userId: orders.userId,
              value: count(),
              totalSpent: sql<number>`coalesce(sum(${orders.totalAmount}), 0)`,
            })
            .from(orders)
            .where(inArray(orders.userId, ids))
            .groupBy(orders.userId)
        : [];

    const stats = new Map<string, { count: number; totalSpent: number }>();
    for (const row of orderRows) {
      stats.set(row.userId, { count: row.value, totalSpent: row.totalSpent });
    }

    const data = userRows.map((row) => {
      const customerStats = stats.get(row.id);
      return {
        ...serializeUser(row),
        orderCount: customerStats?.count ?? 0,
        totalSpent: customerStats?.totalSpent ?? 0,
      };
    });

    const total = totals[0]?.value ?? 0;

    return c.json({
      success: true,
      data,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    console.error('Get customers error:', error);
    return c.json({ success: false, error: 'Internal server error' }, 500);
  }
});

export default router;
