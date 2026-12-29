import { Hono } from 'hono';
import { z } from 'zod';
import { and, asc, count, eq, gte, like, lte } from 'drizzle-orm';
import { generateId, getDb, serializePCComponent } from '../db';
import { pcComponents } from '../db/schema';
import { requireAdmin } from '../middleware/auth';
import { cachePublic } from '../lib/cache';
import type { AppEnv } from '../types/env';

const router = new Hono<AppEnv>();

const componentTypes = [
  'CPU',
  'GPU',
  'RAM',
  'Storage',
  'Motherboard',
  'PSU',
  'Case',
  'Cooler',
] as const;

const createComponentSchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters'),
  type: z.enum(componentTypes, { message: 'Invalid component type' }),
  brand: z.string().min(1, 'Brand is required'),
  price: z.number().min(0, 'Price must be positive'),
  image: z.string().optional().default(''),
  specifications: z.record(z.string(), z.string()).optional().default({}),
  compatibility: z.array(z.string()).optional().default([]),
  stock: z.number().int().min(0).optional().default(0),
  isActive: z.boolean().optional().default(true),
});

const updateComponentSchema = z.object({
  name: z.string().min(2).optional(),
  type: z.enum(componentTypes).optional(),
  brand: z.string().min(1).optional(),
  price: z.number().min(0).optional(),
  image: z.string().optional(),
  specifications: z.record(z.string(), z.string()).optional(),
  compatibility: z.array(z.string()).optional(),
  stock: z.number().int().min(0).optional(),
  isActive: z.boolean().optional(),
});

function nowIso(): string {
  return new Date().toISOString();
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`);
}

function parsePositiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

router.get('/', async (c) => {
  try {
    const db = getDb(c.env.DB);
    const { searchParams } = new URL(c.req.url);

    const type = searchParams.get('type');
    const brand = searchParams.get('brand');
    const minPrice = searchParams.get('minPrice');
    const maxPrice = searchParams.get('maxPrice');
    const page = parsePositiveInt(searchParams.get('page') ?? undefined, 1);
    const limit = parsePositiveInt(searchParams.get('limit') ?? undefined, 20);

    const filters = [eq(pcComponents.isActive, true)];

    if (type) filters.push(eq(pcComponents.type, type as (typeof componentTypes)[number]));
    if (brand) filters.push(like(pcComponents.brand, `%${escapeLike(brand)}%`));

    const min = minPrice ? Number.parseFloat(minPrice) : Number.NaN;
    const max = maxPrice ? Number.parseFloat(maxPrice) : Number.NaN;
    if (Number.isFinite(min)) filters.push(gte(pcComponents.price, min));
    if (Number.isFinite(max)) filters.push(lte(pcComponents.price, max));

    const where = and(...filters);
    const skip = (page - 1) * limit;

    const [rows, totals] = await Promise.all([
      db
        .select()
        .from(pcComponents)
        .where(where)
        .orderBy(asc(pcComponents.type), asc(pcComponents.price))
        .limit(limit)
        .offset(skip),
      db.select({ value: count() }).from(pcComponents).where(where),
    ]);

    const total = totals[0]?.value ?? 0;

    cachePublic(c);
    return c.json({
      success: true,
      data: rows.map(serializePCComponent),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    console.error('Get components error:', error);
    return c.json({ success: false, error: 'Internal server error' }, 500);
  }
});

router.post('/', requireAdmin, async (c) => {
  try {
    const db = getDb(c.env.DB);
    const body = await c.req.json().catch(() => null);
    const validation = createComponentSchema.safeParse(body);

    if (!validation.success) {
      return c.json({ success: false, error: validation.error.issues[0]?.message ?? 'Invalid input' }, 400);
    }

    const data = validation.data;
    const now = nowIso();

    const [row] = await db
      .insert(pcComponents)
      .values({
        id: generateId(),
        name: data.name,
        type: data.type,
        brand: data.brand,
        price: data.price,
        image: data.image,
        specifications: data.specifications,
        compatibility: data.compatibility,
        stock: data.stock,
        isActive: data.isActive,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    if (!row) {
      return c.json({ success: false, error: 'Internal server error' }, 500);
    }

    return c.json({ success: true, data: serializePCComponent(row) }, 201);
  } catch (error) {
    console.error('Create component error:', error);
    return c.json({ success: false, error: 'Internal server error' }, 500);
  }
});

router.put('/:id', requireAdmin, async (c) => {
  try {
    const db = getDb(c.env.DB);
    const id = c.req.param('id');
    const body = await c.req.json().catch(() => null);
    const validation = updateComponentSchema.safeParse(body);

    if (!validation.success) {
      return c.json({ success: false, error: validation.error.issues[0]?.message ?? 'Invalid input' }, 400);
    }

    const data = validation.data;
    const updates: Partial<typeof pcComponents.$inferInsert> = { updatedAt: nowIso() };

    if (data.name !== undefined) updates.name = data.name;
    if (data.type !== undefined) updates.type = data.type;
    if (data.brand !== undefined) updates.brand = data.brand;
    if (data.price !== undefined) updates.price = data.price;
    if (data.image !== undefined) updates.image = data.image;
    if (data.specifications !== undefined) updates.specifications = data.specifications;
    if (data.compatibility !== undefined) updates.compatibility = data.compatibility;
    if (data.stock !== undefined) updates.stock = data.stock;
    if (data.isActive !== undefined) updates.isActive = data.isActive;

    const [row] = await db
      .update(pcComponents)
      .set(updates)
      .where(eq(pcComponents.id, id))
      .returning();

    if (!row) {
      return c.json({ success: false, error: 'Component not found' }, 404);
    }

    return c.json({ success: true, data: serializePCComponent(row) });
  } catch (error) {
    console.error('Update component error:', error);
    return c.json({ success: false, error: 'Internal server error' }, 500);
  }
});

router.delete('/:id', requireAdmin, async (c) => {
  try {
    const db = getDb(c.env.DB);
    const id = c.req.param('id');
    const deleted = await db
      .delete(pcComponents)
      .where(eq(pcComponents.id, id))
      .returning({ id: pcComponents.id });

    if (deleted.length === 0) {
      return c.json({ success: false, error: 'Component not found' }, 404);
    }

    return c.json({ success: true, message: 'Component deleted successfully' });
  } catch (error) {
    console.error('Delete component error:', error);
    return c.json({ success: false, error: 'Internal server error' }, 500);
  }
});

export default router;
