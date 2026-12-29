import { Hono } from 'hono';
import { z } from 'zod';
import { and, asc, count, desc, eq, gte, inArray, like, lte, ne, or, type SQL } from 'drizzle-orm';
import { generateId, getDb, serializeProduct } from '../db';
import { categories, products, type CategoryRow } from '../db/schema';
import { optionalAuth, requireAdmin } from '../middleware/auth';
import { cachePrivate, cachePublic } from '../lib/cache';
import type { AppEnv } from '../types/env';

const router = new Hono<AppEnv>();

const createProductSchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters'),
  description: z.string().min(10, 'Description must be at least 10 characters'),
  shortDescription: z.string().min(5, 'Short description must be at least 5 characters'),
  price: z.number().min(0, 'Price must be positive'),
  comparePrice: z.number().min(0).optional(),
  category: z.string().min(1, 'Category is required'),
  brand: z.string().min(1, 'Brand is required'),
  images: z.array(z.string()).optional().default([]),
  specifications: z.record(z.string(), z.string()).optional().default({}),
  stock: z.number().int().min(0).optional().default(0),
  featured: z.boolean().optional().default(false),
  isActive: z.boolean().optional().default(true),
  tags: z.array(z.string()).optional().default([]),
});

const updateProductSchema = z.object({
  name: z.string().min(2).optional(),
  description: z.string().min(10).optional(),
  shortDescription: z.string().min(5).optional(),
  price: z.number().min(0).optional(),
  comparePrice: z.number().min(0).nullable().optional(),
  category: z.string().optional(),
  brand: z.string().optional(),
  images: z.array(z.string()).optional(),
  specifications: z.record(z.string(), z.string()).optional(),
  stock: z.number().int().min(0).optional(),
  featured: z.boolean().optional(),
  isActive: z.boolean().optional(),
  tags: z.array(z.string()).optional(),
});

const OBJECT_ID = /^[a-f\d]{24}$/i;
/** A slug that resolves to nothing must stay an empty result, never a full scan. */
const NO_MATCH_ID = '000000000000000000000000';

function nowIso(): string {
  return new Date().toISOString();
}

function generateSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

/** Escapes LIKE wildcards so a brand filter cannot be widened by user input. */
function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`);
}

function parsePositiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function sortColumn(sort: string) {
  const descending = sort.startsWith('-');
  const field = descending ? sort.slice(1) : sort;

  const columns = {
    createdAt: products.createdAt,
    updatedAt: products.updatedAt,
    name: products.name,
    price: products.price,
    stock: products.stock,
    rating: products.rating,
    featured: products.featured,
  } as const;

  const column = columns[field as keyof typeof columns] ?? products.createdAt;
  return descending || !(field in columns) ? desc(column) : asc(column);
}

async function categoryRefs(db: ReturnType<typeof getDb>, categoryIds: string[]) {
  const unique = [...new Set(categoryIds)];
  if (unique.length === 0) return new Map<string, CategoryRow>();

  const rows = await db.select().from(categories).where(inArray(categories.id, unique));
  const map = new Map<string, CategoryRow>();
  for (const row of rows) map.set(row.id, row);
  return map;
}

function toCategoryRef(row: CategoryRow | undefined) {
  return row ? { _id: row.id, name: row.name, slug: row.slug } : undefined;
}

router.get('/', async (c) => {
  try {
    const db = getDb(c.env.DB);
    const { searchParams } = new URL(c.req.url);

    const page = parsePositiveInt(searchParams.get('page') ?? undefined, 1);
    const limit = parsePositiveInt(searchParams.get('limit') ?? undefined, 12);
    const category = searchParams.get('category');
    const brand = searchParams.get('brand');
    const minPrice = searchParams.get('minPrice');
    const maxPrice = searchParams.get('maxPrice');
    const search = searchParams.get('search');
    const featured = searchParams.get('featured');
    const sort = searchParams.get('sort') || '-createdAt';
    const isActive = searchParams.get('isActive');

    const filters: SQL[] = [];

    if (category) {
      if (OBJECT_ID.test(category)) {
        filters.push(eq(products.categoryId, category));
      } else {
        const found = await db
          .select({ id: categories.id })
          .from(categories)
          .where(and(eq(categories.slug, category), eq(categories.isActive, true)))
          .limit(1);
        filters.push(eq(products.categoryId, found[0]?.id ?? NO_MATCH_ID));
      }
    }
    if (brand) filters.push(like(products.brand, `%${escapeLike(brand)}%`));
    if (searchParams.get('inStock') === 'true') filters.push(gte(products.stock, 1));
    if (featured === 'true') filters.push(eq(products.featured, true));
    if (isActive !== 'all') filters.push(eq(products.isActive, isActive !== 'false'));

    const min = minPrice ? Number.parseFloat(minPrice) : Number.NaN;
    const max = maxPrice ? Number.parseFloat(maxPrice) : Number.NaN;
    if (Number.isFinite(min)) filters.push(gte(products.price, min));
    if (Number.isFinite(max)) filters.push(lte(products.price, max));

    if (search) {
      const pattern = `%${escapeLike(search)}%`;
      const searchFilter = or(
        like(products.name, pattern),
        like(products.brand, pattern),
        like(products.description, pattern),
        like(products.tags, pattern)
      );
      if (searchFilter) filters.push(searchFilter);
    }

    const where = filters.length > 0 ? and(...filters) : undefined;
    const skip = (page - 1) * limit;

    const [rows, totals] = await Promise.all([
      db
        .select()
        .from(products)
        .where(where)
        .orderBy(sortColumn(sort), asc(products.id))
        .limit(limit)
        .offset(skip),
      db.select({ value: count() }).from(products).where(where),
    ]);

    const refs = await categoryRefs(
      db,
      rows.map((row) => row.categoryId)
    );

    // Card/list views never use these heavy fields — excluding them keeps the
    // payload small and identical to the previous API.
    const data = rows.map((row) => {
      const product = serializeProduct(row, toCategoryRef(refs.get(row.categoryId)));
      const { description: _description, specifications: _specifications, ...card } = product;
      return card;
    });

    const total = totals[0]?.value ?? 0;

    // `isActive=all` is the admin listing: it includes unpublished rows, so the
    // response must never be shared by the edge cache.
    if (isActive === 'all') {
      cachePrivate(c);
    } else {
      cachePublic(c);
    }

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
    console.error('Get products error:', error);
    return c.json({ success: false, error: 'Internal server error' }, 500);
  }
});

router.post('/', requireAdmin, async (c) => {
  try {
    const db = getDb(c.env.DB);
    const body = await c.req.json().catch(() => null);
    const validation = createProductSchema.safeParse(body);

    if (!validation.success) {
      return c.json({ success: false, error: validation.error.issues[0]?.message ?? 'Invalid input' }, 400);
    }

    const data = validation.data;
    let slug = generateSlug(data.name);

    const existing = await db
      .select({ id: products.id })
      .from(products)
      .where(eq(products.slug, slug))
      .limit(1);
    if (existing.length > 0) {
      slug = `${slug}-${Date.now().toString(36)}`;
    }

    const now = nowIso();
    const [row] = await db
      .insert(products)
      .values({
        id: generateId(),
        name: data.name,
        slug,
        description: data.description,
        shortDescription: data.shortDescription,
        price: data.price,
        comparePrice: data.comparePrice ?? null,
        categoryId: data.category,
        brand: data.brand,
        images: data.images,
        specifications: data.specifications,
        stock: data.stock,
        featured: data.featured,
        isActive: data.isActive,
        rating: 0,
        reviewCount: 0,
        tags: data.tags,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    if (!row) {
      return c.json({ success: false, error: 'Internal server error' }, 500);
    }

    const refs = await categoryRefs(db, [row.categoryId]);

    return c.json({ success: true, data: serializeProduct(row, toCategoryRef(refs.get(row.categoryId))) }, 201);
  } catch (error) {
    console.error('Create product error:', error);
    return c.json({ success: false, error: 'Internal server error' }, 500);
  }
});

router.get('/:id', optionalAuth, async (c) => {
  try {
    const db = getDb(c.env.DB);
    const id = c.req.param('id');
    const user = c.get('user');
    const isAdmin = user?.role === 'admin';

    // Try the id first, then the slug.
    let row = OBJECT_ID.test(id)
      ? (
          await db.select().from(products).where(eq(products.id, id)).limit(1)
        )[0]
      : undefined;

    if (!row) {
      row = (await db.select().from(products).where(eq(products.slug, id)).limit(1))[0];
    }

    // Admins can preview unpublished products; shoppers cannot reach them by URL.
    if (row && !isAdmin && !row.isActive) row = undefined;

    if (!row) {
      return c.json({ success: false, error: 'Product not found' }, 404);
    }

    const refs = await categoryRefs(db, [row.categoryId]);

    // An admin preview can return an unpublished product, so only the
    // anonymous read is safe to share through the edge cache.
    if (isAdmin) {
      cachePrivate(c);
    } else {
      cachePublic(c);
    }

    return c.json({ success: true, data: serializeProduct(row, toCategoryRef(refs.get(row.categoryId))) });
  } catch (error) {
    console.error('Get product error:', error);
    return c.json({ success: false, error: 'Internal server error' }, 500);
  }
});

router.put('/:id', requireAdmin, async (c) => {
  try {
    const db = getDb(c.env.DB);
    const id = c.req.param('id');
    const body = await c.req.json().catch(() => null);
    const validation = updateProductSchema.safeParse(body);

    if (!validation.success) {
      return c.json({ success: false, error: validation.error.issues[0]?.message ?? 'Invalid input' }, 400);
    }

    const data = validation.data;
    const updates: Partial<typeof products.$inferInsert> = { updatedAt: nowIso() };

    if (data.name !== undefined) updates.name = data.name;
    if (data.description !== undefined) updates.description = data.description;
    if (data.shortDescription !== undefined) updates.shortDescription = data.shortDescription;
    if (data.price !== undefined) updates.price = data.price;
    if (data.comparePrice !== undefined) updates.comparePrice = data.comparePrice ?? null;
    if (data.category !== undefined) updates.categoryId = data.category;
    if (data.brand !== undefined) updates.brand = data.brand;
    if (data.images !== undefined) updates.images = data.images;
    if (data.specifications !== undefined) updates.specifications = data.specifications;
    if (data.stock !== undefined) updates.stock = data.stock;
    if (data.featured !== undefined) updates.featured = data.featured;
    if (data.isActive !== undefined) updates.isActive = data.isActive;
    if (data.tags !== undefined) updates.tags = data.tags;

    // A renamed product gets a fresh slug, kept unique by suffixing when taken.
    if (data.name) {
      let slug = generateSlug(data.name);
      const existing = await db
        .select({ id: products.id })
        .from(products)
        .where(and(eq(products.slug, slug), ne(products.id, id)))
        .limit(1);
      if (existing.length > 0) {
        slug = `${slug}-${Date.now().toString(36)}`;
      }
      updates.slug = slug;
    }

    const [row] = await db.update(products).set(updates).where(eq(products.id, id)).returning();

    if (!row) {
      return c.json({ success: false, error: 'Product not found' }, 404);
    }

    const refs = await categoryRefs(db, [row.categoryId]);

    return c.json({ success: true, data: serializeProduct(row, toCategoryRef(refs.get(row.categoryId))) });
  } catch (error) {
    console.error('Update product error:', error);
    return c.json({ success: false, error: 'Internal server error' }, 500);
  }
});

router.delete('/:id', requireAdmin, async (c) => {
  try {
    const db = getDb(c.env.DB);
    const id = c.req.param('id');
    const deleted = await db.delete(products).where(eq(products.id, id)).returning({ id: products.id });

    if (deleted.length === 0) {
      return c.json({ success: false, error: 'Product not found' }, 404);
    }

    return c.json({ success: true, message: 'Product deleted successfully' });
  } catch (error) {
    console.error('Delete product error:', error);
    return c.json({ success: false, error: 'Internal server error' }, 500);
  }
});

export default router;
