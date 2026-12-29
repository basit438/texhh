import { Hono } from 'hono';
import { z } from 'zod';
import { and, asc, count, desc, eq, inArray, ne } from 'drizzle-orm';import { generateId, getDb, serializeCategory, serializeProduct } from '../db';
import { categories, products, type CategoryRow } from '../db/schema';
import { requireAdmin } from '../middleware/auth';
import { cachePublic } from '../lib/cache';
import type { AppEnv } from '../types/env';

const router = new Hono<AppEnv>();

const createCategorySchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters'),
  description: z.string().optional().default(''),
  image: z.string().optional().default(''),
  parentCategory: z.string().optional(),
  isActive: z.boolean().optional().default(true),
});

const updateCategorySchema = z.object({
  name: z.string().min(2).optional(),
  description: z.string().optional(),
  image: z.string().optional(),
  parentCategory: z.string().nullable().optional(),
  isActive: z.boolean().optional(),
});

const OBJECT_ID = /^[a-f\d]{24}$/i;

function nowIso(): string {
  return new Date().toISOString();
}

function generateSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

function toCategoryRef(row: CategoryRow) {
  return { _id: row.id, name: row.name, slug: row.slug };
}

/** Parent refs for the rows in hand, read in one query. */
async function parentRefs(db: ReturnType<typeof getDb>, parentIds: (string | null)[]) {
  const wanted = [...new Set(parentIds.filter((id): id is string => Boolean(id)))];
  if (wanted.length === 0) return new Map<string, CategoryRow>();

  const rows = await db.select().from(categories).where(inArray(categories.id, wanted));
  const map = new Map<string, CategoryRow>();
  for (const row of rows) map.set(row.id, row);
  return map;
}

router.get('/', async (c) => {
  try {
    const db = getDb(c.env.DB);

    const rows = await db
      .select()
      .from(categories)
      .where(eq(categories.isActive, true))
      .orderBy(asc(categories.name));

    const parents = await parentRefs(
      db,
      rows.map((row) => row.parentCategoryId)
    );

    const data = rows.map((row) => {
      const parentId = row.parentCategoryId;
      const parent = parentId ? parents.get(parentId) : undefined;
      return serializeCategory(row, parent ? toCategoryRef(parent) : parentId);
    });

    cachePublic(c);
    return c.json({ success: true, data });
  } catch (error) {
    console.error('Get categories error:', error);
    return c.json({ success: false, error: 'Internal server error' }, 500);
  }
});

router.post('/', requireAdmin, async (c) => {
  try {
    const db = getDb(c.env.DB);
    const body = await c.req.json().catch(() => null);
    const validation = createCategorySchema.safeParse(body);

    if (!validation.success) {
      return c.json({ success: false, error: validation.error.issues[0]?.message ?? 'Invalid input' }, 400);
    }

    const data = validation.data;
    let slug = generateSlug(data.name);

    const existing = await db
      .select({ id: categories.id })
      .from(categories)
      .where(eq(categories.slug, slug))
      .limit(1);
    if (existing.length > 0) {
      slug = `${slug}-${Date.now().toString(36)}`;
    }

    const now = nowIso();
    const [row] = await db
      .insert(categories)
      .values({
        id: generateId(),
        name: data.name,
        slug,
        description: data.description,
        image: data.image,
        parentCategoryId: data.parentCategory ?? null,
        isActive: data.isActive,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    if (!row) {
      return c.json({ success: false, error: 'Internal server error' }, 500);
    }

    return c.json({ success: true, data: serializeCategory(row) }, 201);
  } catch (error) {
    console.error('Create category error:', error);
    return c.json({ success: false, error: 'Internal server error' }, 500);
  }
});

router.get('/:id', async (c) => {
  try {
    const db = getDb(c.env.DB);
    const id = c.req.param('id');

    // Try by id, then by slug.
    let row = OBJECT_ID.test(id)
      ? (await db.select().from(categories).where(eq(categories.id, id)).limit(1))[0]
      : undefined;

    if (!row) {
      row = (await db.select().from(categories).where(eq(categories.slug, id)).limit(1))[0];
    }

    if (!row) {
      return c.json({ success: false, error: 'Category not found' }, 404);
    }

    const parentId = row.parentCategoryId;
    const parent = parentId
      ? (await db.select().from(categories).where(eq(categories.id, parentId)).limit(1))[0]
      : undefined;

    const productRows = await db
      .select()
      .from(products)
      .where(and(eq(products.categoryId, row.id), eq(products.isActive, true)))
      .orderBy(desc(products.createdAt));

    const category = serializeCategory(row, parent ? toCategoryRef(parent) : parentId);

    cachePublic(c);
    return c.json({
      success: true,
      data: {
        ...category,
        products: productRows.map((product) => serializeProduct(product, toCategoryRef(row))),
      },
    });
  } catch (error) {
    console.error('Get category error:', error);
    return c.json({ success: false, error: 'Internal server error' }, 500);
  }
});

router.put('/:id', requireAdmin, async (c) => {
  try {
    const db = getDb(c.env.DB);
    const id = c.req.param('id');
    const body = await c.req.json().catch(() => null);
    const validation = updateCategorySchema.safeParse(body);

    if (!validation.success) {
      return c.json({ success: false, error: validation.error.issues[0]?.message ?? 'Invalid input' }, 400);
    }

    const data = validation.data;
    const updates: Partial<typeof categories.$inferInsert> = { updatedAt: nowIso() };

    if (data.name !== undefined) updates.name = data.name;
    if (data.description !== undefined) updates.description = data.description;
    if (data.image !== undefined) updates.image = data.image;
    if (data.parentCategory !== undefined) updates.parentCategoryId = data.parentCategory ?? null;
    if (data.isActive !== undefined) updates.isActive = data.isActive;

    if (data.name) {
      let slug = generateSlug(data.name);
      const existing = await db
        .select({ id: categories.id })
        .from(categories)
        .where(and(eq(categories.slug, slug), ne(categories.id, id)))
        .limit(1);
      if (existing.length > 0) {
        slug = `${slug}-${Date.now().toString(36)}`;
      }
      updates.slug = slug;
    }

    const [row] = await db.update(categories).set(updates).where(eq(categories.id, id)).returning();

    if (!row) {
      return c.json({ success: false, error: 'Category not found' }, 404);
    }

    const parentId = row.parentCategoryId;
    const parent = parentId
      ? (await db.select().from(categories).where(eq(categories.id, parentId)).limit(1))[0]
      : undefined;

    return c.json({
      success: true,
      data: serializeCategory(row, parent ? toCategoryRef(parent) : parentId),
    });
  } catch (error) {
    console.error('Update category error:', error);
    return c.json({ success: false, error: 'Internal server error' }, 500);
  }
});

router.delete('/:id', requireAdmin, async (c) => {
  try {
    const db = getDb(c.env.DB);
    const id = c.req.param('id');

    const used = await db
      .select({ value: count() })
      .from(products)
      .where(eq(products.categoryId, id));
    const productCount = used[0]?.value ?? 0;

    if (productCount > 0) {
      return c.json(
        {
          success: false,
          error: `Cannot delete category: ${productCount} product(s) are assigned to it`,
        },
        400
      );
    }

    const deleted = await db
      .delete(categories)
      .where(eq(categories.id, id))
      .returning({ id: categories.id });

    if (deleted.length === 0) {
      return c.json({ success: false, error: 'Category not found' }, 404);
    }

    return c.json({ success: true, message: 'Category deleted successfully' });
  } catch (error) {
    console.error('Delete category error:', error);
    return c.json({ success: false, error: 'Internal server error' }, 500);
  }
});

export default router;
