import { and, eq, gte, sql } from 'drizzle-orm';
import { getDb, type Database } from '../db';
import { pcComponents, products } from '../db/schema';
import type { Env } from '../types/env';

export type OrderItemType = 'product' | 'component';

/** One line as the client sent it. Price and name are advisory only. */
export interface RequestedItem {
  product: string;
  itemType?: OrderItemType;
  name?: string;
  price?: number;
  quantity: number;
}

/** One line rebuilt from the database — the only version an order is ever built from. */
export interface ResolvedItem {
  product: string;
  itemType: OrderItemType;
  name: string;
  price: number;
  quantity: number;
  image: string;
  /** Stock on hand at resolution time, so callers can warn before payment. */
  stock: number;
}

export interface ResolutionChange {
  product: string;
  name: string;
  kind: 'price' | 'stock' | 'unavailable';
  /** What the client believed. Absent when the client sent nothing to compare. */
  was?: number;
  /** What the database says. */
  now?: number;
  message: string;
}

export interface Resolution {
  items: ResolvedItem[];
  /** Non-fatal differences worth showing the customer before they pay. */
  changes: ResolutionChange[];
  /** Fatal problems — an order must not be created while any of these stand. */
  blockers: ResolutionChange[];
  subtotal: number;
}

interface CatalogEntry {
  id: string;
  name: string;
  price: number;
  stock: number;
  isActive: boolean;
  image: string;
}

function nowIso(): string {
  return new Date().toISOString();
}

async function findProductEntry(db: Database, id: string): Promise<CatalogEntry | null> {
  const rows = await db
    .select({
      id: products.id,
      name: products.name,
      price: products.price,
      stock: products.stock,
      isActive: products.isActive,
      images: products.images,
    })
    .from(products)
    .where(eq(products.id, id))
    .limit(1);

  const product = rows[0];
  if (!product) return null;

  return {
    id: product.id,
    name: product.name,
    price: product.price,
    stock: product.stock,
    isActive: product.isActive,
    image: product.images?.[0] || '',
  };
}

async function findComponentEntry(db: Database, id: string): Promise<CatalogEntry | null> {
  const rows = await db
    .select({
      id: pcComponents.id,
      name: pcComponents.name,
      type: pcComponents.type,
      price: pcComponents.price,
      stock: pcComponents.stock,
      isActive: pcComponents.isActive,
      image: pcComponents.image,
    })
    .from(pcComponents)
    .where(eq(pcComponents.id, id))
    .limit(1);

  const component = rows[0];
  if (!component) return null;

  return {
    id: component.id,
    name: `${component.type}: ${component.name}`,
    price: component.price,
    stock: component.stock,
    isActive: component.isActive,
    image: component.image || '',
  };
}

/**
 * A build part and a catalogue product live in different tables, so the line
 * carries its own `itemType`. Older carts (persisted before the field existed)
 * send nothing, so an absent type falls back to trying both catalogues.
 */
async function findCatalogEntry(
  db: Database,
  id: string,
  itemType?: OrderItemType,
): Promise<{ entry: CatalogEntry; itemType: OrderItemType } | null> {
  if (itemType === 'component') {
    const entry = await findComponentEntry(db, id);
    return entry ? { entry, itemType: 'component' } : null;
  }
  if (itemType === 'product') {
    const entry = await findProductEntry(db, id);
    return entry ? { entry, itemType: 'product' } : null;
  }

  const product = await findProductEntry(db, id);
  if (product) return { entry: product, itemType: 'product' };

  const component = await findComponentEntry(db, id);
  return component ? { entry: component, itemType: 'component' } : null;
}

/**
 * Rebuilds every cart line from the database: authoritative price, name, image and
 * stock. Client-sent prices are compared, never trusted — a mismatch becomes a
 * `change` the caller can surface before taking money.
 */
export async function resolveOrderItems(
  env: Env,
  requested: RequestedItem[],
): Promise<Resolution> {
  const db = getDb(env.DB);
  const items: ResolvedItem[] = [];
  const changes: ResolutionChange[] = [];
  const blockers: ResolutionChange[] = [];
  let subtotal = 0;

  for (const line of requested) {
    const found = await findCatalogEntry(db, line.product, line.itemType);

    if (!found) {
      blockers.push({
        product: line.product,
        name: line.name || 'Item',
        kind: 'unavailable',
        message: `"${line.name || 'This item'}" is no longer in our catalogue. Remove it to continue.`,
      });
      continue;
    }

    const { entry, itemType } = found;

    if (!entry.isActive) {
      blockers.push({
        product: line.product,
        name: entry.name,
        kind: 'unavailable',
        message: `"${entry.name}" is no longer available. Remove it to continue.`,
      });
      continue;
    }

    if (entry.stock < line.quantity) {
      blockers.push({
        product: line.product,
        name: entry.name,
        kind: 'stock',
        was: line.quantity,
        now: entry.stock,
        message:
          entry.stock === 0
            ? `"${entry.name}" just went out of stock.`
            : `Only ${entry.stock} left of "${entry.name}" — reduce the quantity to continue.`,
      });
      continue;
    }

    if (typeof line.price === 'number' && Math.abs(line.price - entry.price) > 0.009) {
      changes.push({
        product: line.product,
        name: entry.name,
        kind: 'price',
        was: line.price,
        now: entry.price,
        message: `The price of "${entry.name}" changed.`,
      });
    }

    subtotal += entry.price * line.quantity;
    items.push({
      product: entry.id,
      itemType,
      name: entry.name,
      price: entry.price,
      quantity: line.quantity,
      image: entry.image,
      stock: entry.stock,
    });
  }

  return { items, changes, blockers, subtotal };
}

/** Conditional decrement: only matches while enough stock remains. */
async function takeProductStock(
  db: Database,
  id: string,
  quantity: number,
): Promise<boolean> {
  const updated = await db
    .update(products)
    .set({
      stock: sql`${products.stock} - ${quantity}`,
      updatedAt: nowIso(),
    })
    .where(and(eq(products.id, id), gte(products.stock, quantity)))
    .returning({ id: products.id });

  return updated.length > 0;
}

async function takeComponentStock(
  db: Database,
  id: string,
  quantity: number,
): Promise<boolean> {
  const updated = await db
    .update(pcComponents)
    .set({
      stock: sql`${pcComponents.stock} - ${quantity}`,
      updatedAt: nowIso(),
    })
    .where(and(eq(pcComponents.id, id), gte(pcComponents.stock, quantity)))
    .returning({ id: pcComponents.id });

  return updated.length > 0;
}

/**
 * Decrements stock for every line atomically, one conditional update per line: the
 * update only matches while enough stock remains, so two orders racing for the last
 * unit cannot both succeed and stock can never go negative.
 *
 * Returns the lines that could not be taken. On partial failure the caller must put
 * back whatever was already taken — `restoreStock` does that.
 */
export async function decrementStock(
  env: Env,
  items: ResolvedItem[],
): Promise<{ ok: boolean; failed: ResolvedItem[]; taken: ResolvedItem[] }> {
  const db = getDb(env.DB);
  const taken: ResolvedItem[] = [];
  const failed: ResolvedItem[] = [];

  for (const item of items) {
    const updated =
      item.itemType === 'component'
        ? await takeComponentStock(db, item.product, item.quantity)
        : await takeProductStock(db, item.product, item.quantity);

    if (updated) {
      taken.push(item);
    } else {
      failed.push(item);
    }
  }

  return { ok: failed.length === 0, failed, taken };
}

/** Puts stock back — used to unwind a partially-taken order. */
export async function restoreStock(env: Env, items: ResolvedItem[]): Promise<void> {
  const db = getDb(env.DB);

  for (const item of items) {
    if (item.itemType === 'component') {
      await db
        .update(pcComponents)
        .set({
          stock: sql`${pcComponents.stock} + ${item.quantity}`,
          updatedAt: nowIso(),
        })
        .where(eq(pcComponents.id, item.product));
    } else {
      await db
        .update(products)
        .set({
          stock: sql`${products.stock} + ${item.quantity}`,
          updatedAt: nowIso(),
        })
        .where(eq(products.id, item.product));
    }
  }
}
