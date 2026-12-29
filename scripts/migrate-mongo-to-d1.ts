/**
 * One-time MongoDB -> Cloudflare D1 data export.
 *
 * Reads every document from the legacy MongoDB collections and writes
 * `worker/drizzle/seed-from-mongo.sql` as a list of `INSERT OR REPLACE`
 * statements that match the Drizzle schema in `worker/src/db/schema.ts`.
 *
 *   npx tsx --env-file=.env scripts/migrate-mongo-to-d1.ts
 *
 * The export is idempotent: MongoDB `_id` is preserved as the D1 `id`, so the
 * file can be replayed after a failed or partial import. Password hashes are
 * copied verbatim, so existing accounts keep working without a reset.
 *
 * Run order is dependency-safe: categories -> products -> pc_components ->
 * users -> orders -> settings. Foreign keys are declared in the D1 schema.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import mongoose from 'mongoose';
import dbConnect from '../src/lib/db';
import Category from '../src/models/Category';
import Order from '../src/models/Order';
import PCComponent from '../src/models/PCComponent';
import Product from '../src/models/Product';
import Settings from '../src/models/Settings';
import User from '../src/models/User';

const OUTPUT_PATH = resolve(process.cwd(), 'worker/drizzle/seed-from-mongo.sql');
const DATABASE_NAME = 'techchasers-db';
const EPOCH = '1970-01-01T00:00:00.000Z';

type Doc = Record<string, unknown>;
type SqlValue = string | number | null;

interface TableDef {
  table: string;
  columns: string[];
  load: () => Promise<Doc[]>;
  /** `null` skips the row: it cannot satisfy a NOT NULL column. */
  build: (doc: Doc, warn: (message: string) => void) => SqlValue[] | null;
}

/* -------------------------------------------------------------------------- */
/* Value normalisation                                                        */
/* -------------------------------------------------------------------------- */

function idOf(doc: Doc): string {
  const id = doc._id;
  return id === null || id === undefined ? '' : String(id);
}

function isDate(value: unknown): value is Date {
  return value instanceof Date;
}

function isObjectIdLike(value: unknown): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { toHexString?: unknown }).toHexString === 'function'
  );
}

/**
 * Converts a BSON/Mongoose value into something `JSON.stringify` can express
 * without losing information: ObjectIds become hex strings, Dates become ISO
 * strings, and Maps become plain objects.
 */
function toJsonValue(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (isDate(value)) return value.toISOString();
  if (isObjectIdLike(value)) return String(value);
  if (value instanceof Map) {
    return Object.fromEntries([...value.entries()].map(([k, v]) => [String(k), toJsonValue(v)]));
  }
  if (Array.isArray(value)) return value.map(toJsonValue);
  if (typeof value === 'object') {
    return Object.fromEntries(Object.entries(value as Doc).map(([k, v]) => [k, toJsonValue(v)]));
  }
  return value;
}

/** JSON text for array/object columns. `fallback` covers absent values. */
function json(value: unknown, fallback: string, warn?: (message: string) => void, field?: string): string {
  const normalised = toJsonValue(value);
  if (normalised === null) {
    if (warn && field) warn(`${field} is missing; wrote ${fallback}`);
    return fallback;
  }
  return JSON.stringify(normalised);
}

/** Plain text. `null` means an actual SQL NULL for nullable columns. */
function text(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return String(value);
}

/** Text for columns the D1 schema declares NOT NULL. */
function requiredText(
  value: unknown,
  fallback: string,
  warn: (message: string) => void,
  field: string,
): string {
  const result = text(value);
  if (result === null || result.trim() === '') {
    warn(`${field} is missing or empty; wrote ${JSON.stringify(fallback)}`);
    return fallback;
  }
  return result;
}

function number(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  if (value && typeof value === 'object' && 'toString' in value) {
    const parsed = Number(String(value));
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

/** SQLite has no boolean type; the schema stores 0/1 integers. */
function boolean(value: unknown, fallback: number): number {
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'number') return value ? 1 : 0;
  if (typeof value === 'string') {
    const lowered = value.trim().toLowerCase();
    if (['1', 'true', 'yes', 'on'].includes(lowered)) return 1;
    if (['0', 'false', 'no', 'off', ''].includes(lowered)) return 0;
  }
  return fallback;
}

/** ISO-8601 text, the representation the D1 text columns expect. */
function timestamp(
  value: unknown,
  warn: (message: string) => void,
  field: string,
): string {
  if (value === null || value === undefined || value === '') {
    warn(`${field} is missing; wrote ${EPOCH}`);
    return EPOCH;
  }
  if (isDate(value)) return value.toISOString();
  const parsed = new Date(value as string | number);
  if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  warn(`${field} is not a valid date; wrote ${EPOCH}`);
  return EPOCH;
}

function nullableTimestamp(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (isDate(value)) return value.toISOString();
  const parsed = new Date(value as string | number);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

/** Optional ObjectId reference as hex text, or NULL. */
function reference(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const result = text(value);
  return result === null || result === '' ? null : result;
}

/* -------------------------------------------------------------------------- */
/* SQL emission                                                               */
/* -------------------------------------------------------------------------- */

function sqlLiteral(value: SqlValue): string {
  if (value === null) return 'NULL';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'NULL';
  // Strip characters SQLite/SQL files cannot carry, then escape single quotes.
  const sanitised = value.replace(/\u0000/g, '');
  return `'${sanitised.replace(/'/g, "''")}'`;
}

function insertStatement(table: string, columns: string[], values: SqlValue[]): string {
  return `INSERT OR REPLACE INTO ${table} (${columns.join(', ')}) VALUES (${values
    .map(sqlLiteral)
    .join(', ')});`;
}

/* -------------------------------------------------------------------------- */
/* Table definitions                                                          */
/* -------------------------------------------------------------------------- */

function buildUser(doc: Doc, warn: (message: string) => void): SqlValue[] {
  const passwordHash = text(doc.passwordHash) ?? '';
  if (!passwordHash) {
    warn('passwordHash is missing; the account cannot log in until it is reset');
  } else if (!passwordHash.startsWith('$2')) {
    warn('passwordHash does not look like a bcrypt hash; copied verbatim, verify manually');
  }

  return [
    idOf(doc),
    requiredText(doc.name, '', warn, 'name'),
    requiredText(doc.email, '', warn, 'email').toLowerCase(),
    passwordHash,
    text(doc.role) ?? 'customer',
    text(doc.phone),
    json(doc.addresses, '[]', warn, 'addresses'),
    timestamp(doc.createdAt ?? doc.updatedAt, warn, 'createdAt'),
    timestamp(doc.updatedAt ?? doc.createdAt, warn, 'updatedAt'),
  ];
}

function buildCategory(doc: Doc, warn: (message: string) => void): SqlValue[] {
  return [
    idOf(doc),
    requiredText(doc.name, '', warn, 'name'),
    requiredText(doc.slug, '', warn, 'slug').toLowerCase(),
    text(doc.description) ?? '',
    text(doc.image) ?? '',
    reference(doc.parentCategory),
    boolean(doc.isActive, 1),
    timestamp(doc.createdAt ?? doc.updatedAt, warn, 'createdAt'),
    timestamp(doc.updatedAt ?? doc.createdAt, warn, 'updatedAt'),
  ];
}

function buildProduct(doc: Doc, warn: (message: string) => void): SqlValue[] | null {
  // category_id is NOT NULL and carries the catalogue relationship. A product
  // without one is unusable, so skip it and let the operator fix the source.
  if (!doc.category) {
    warn('category is missing; row skipped because products.category_id is NOT NULL');
    return null;
  }
  return [
    idOf(doc),
    requiredText(doc.name, '', warn, 'name'),
    requiredText(doc.slug, '', warn, 'slug').toLowerCase(),
    text(doc.description) ?? '',
    text(doc.shortDescription) ?? '',
    number(doc.price, 0),
    doc.comparePrice === null || doc.comparePrice === undefined ? null : number(doc.comparePrice, 0),
    reference(doc.category),
    text(doc.brand) ?? '',
    json(doc.images, '[]', warn, 'images'),
    json(doc.specifications, '{}', warn, 'specifications'),
    number(doc.stock, 0),
    boolean(doc.featured, 0),
    boolean(doc.isActive, 1),
    number(doc.rating, 0),
    number(doc.reviewCount, 0),
    json(doc.tags, '[]', warn, 'tags'),
    timestamp(doc.createdAt ?? doc.updatedAt, warn, 'createdAt'),
    timestamp(doc.updatedAt ?? doc.createdAt, warn, 'updatedAt'),
  ];
}

function buildPCComponent(doc: Doc, warn: (message: string) => void): SqlValue[] {
  return [
    idOf(doc),
    requiredText(doc.name, '', warn, 'name'),
    requiredText(doc.type, '', warn, 'type'),
    text(doc.brand) ?? '',
    number(doc.price, 0),
    text(doc.image) ?? '',
    json(doc.specifications, '{}', warn, 'specifications'),
    json(doc.compatibility, '[]', warn, 'compatibility'),
    number(doc.stock, 0),
    boolean(doc.isActive, 1),
    timestamp(doc.createdAt ?? doc.updatedAt, warn, 'createdAt'),
    timestamp(doc.updatedAt ?? doc.createdAt, warn, 'updatedAt'),
  ];
}

function buildOrder(doc: Doc, warn: (message: string) => void): SqlValue[] | null {
  // user_id is NOT NULL: an order without an owner would break every account
  // screen, so skip it rather than import an orphan.
  if (!doc.user) {
    warn('user is missing; row skipped because orders.user_id is NOT NULL');
    return null;
  }
  return [
    idOf(doc),
    requiredText(doc.orderNumber, '', warn, 'orderNumber'),
    reference(doc.user),
    json(doc.items, '[]', warn, 'items'),
    json(doc.shippingAddress, '{}', warn, 'shippingAddress'),
    number(doc.subtotal, 0),
    number(doc.shippingCost, 0),
    number(doc.tax, 0),
    number(doc.totalAmount, 0),
    text(doc.status) ?? 'pending',
    text(doc.paymentStatus) ?? 'pending',
    text(doc.paymentMethod) ?? 'cash_on_delivery',
    text(doc.razorpayOrderId),
    text(doc.razorpayPaymentId),
    text(doc.razorpayRefundId),
    text(doc.refundState) ?? 'none',
    text(doc.stockReservationState) ?? 'unreserved',
    nullableTimestamp(doc.stockReservedAt),
    nullableTimestamp(doc.stockReleasedAt),
    text(doc.trackingNumber),
    text(doc.carrier),
    nullableTimestamp(doc.estimatedDelivery),
    json(doc.statusHistory, '[]', warn, 'statusHistory'),
    text(doc.notes),
    timestamp(doc.createdAt ?? doc.updatedAt, warn, 'createdAt'),
    timestamp(doc.updatedAt ?? doc.createdAt, warn, 'updatedAt'),
  ];
}

function buildSettings(doc: Doc, warn: (message: string) => void): SqlValue[] {
  return [
    idOf(doc),
    requiredText(doc.key, 'store', warn, 'key'),
    number(doc.freeShippingThreshold, 5000),
    number(doc.flatShippingRate, 99),
    number(doc.gstRate, 18),
    boolean(doc.codEnabled, 1),
    number(doc.codMaxOrderAmount, 10000),
    boolean(doc.bankTransferEnabled, 0),
    text(doc.shippingBannerText) ?? '',
    reference(doc.heroProductId),
    json(doc.homeFeaturedProductIds, '[]', warn, 'homeFeaturedProductIds'),
    boolean(doc.homeFeatureSelectionConfigured, 0),
    timestamp(doc.createdAt ?? doc.updatedAt, warn, 'createdAt'),
    timestamp(doc.updatedAt ?? doc.createdAt, warn, 'updatedAt'),
  ];
}

const TABLES: TableDef[] = [
  {
    table: 'categories',
    columns: [
      'id',
      'name',
      'slug',
      'description',
      'image',
      'parent_category_id',
      'is_active',
      'created_at',
      'updated_at',
    ],
    load: async () => (await Category.find().lean()) as unknown as Doc[],
    build: buildCategory,
  },
  {
    table: 'products',
    columns: [
      'id',
      'name',
      'slug',
      'description',
      'short_description',
      'price',
      'compare_price',
      'category_id',
      'brand',
      'images',
      'specifications',
      'stock',
      'featured',
      'is_active',
      'rating',
      'review_count',
      'tags',
      'created_at',
      'updated_at',
    ],
    load: async () => (await Product.find().lean()) as unknown as Doc[],
    build: buildProduct,
  },
  {
    table: 'pc_components',
    columns: [
      'id',
      'name',
      'type',
      'brand',
      'price',
      'image',
      'specifications',
      'compatibility',
      'stock',
      'is_active',
      'created_at',
      'updated_at',
    ],
    load: async () => (await PCComponent.find().lean()) as unknown as Doc[],
    build: buildPCComponent,
  },
  {
    table: 'users',
    columns: [
      'id',
      'name',
      'email',
      'password_hash',
      'role',
      'phone',
      'addresses',
      'created_at',
      'updated_at',
    ],
    load: async () => (await User.find().lean()) as unknown as Doc[],
    build: buildUser,
  },
  {
    table: 'orders',
    columns: [
      'id',
      'order_number',
      'user_id',
      'items',
      'shipping_address',
      'subtotal',
      'shipping_cost',
      'tax',
      'total_amount',
      'status',
      'payment_status',
      'payment_method',
      'razorpay_order_id',
      'razorpay_payment_id',
      'razorpay_refund_id',
      'refund_state',
      'stock_reservation_state',
      'stock_reserved_at',
      'stock_released_at',
      'tracking_number',
      'carrier',
      'estimated_delivery',
      'status_history',
      'notes',
      'created_at',
      'updated_at',
    ],
    load: async () => (await Order.find().lean()) as unknown as Doc[],
    build: buildOrder,
  },
  {
    table: 'settings',
    columns: [
      'id',
      'key',
      'free_shipping_threshold',
      'flat_shipping_rate',
      'gst_rate',
      'cod_enabled',
      'cod_max_order_amount',
      'bank_transfer_enabled',
      'shipping_banner_text',
      'hero_product_id',
      'home_featured_product_ids',
      'home_feature_selection_configured',
      'created_at',
      'updated_at',
    ],
    load: async () => (await Settings.find().lean()) as unknown as Doc[],
    build: buildSettings,
  },
];

/* -------------------------------------------------------------------------- */
/* Main                                                                       */
/* -------------------------------------------------------------------------- */

async function main(): Promise<void> {
  if (!process.env.MONGODB_URI) {
    throw new Error('MONGODB_URI is not set. Run with: npx tsx --env-file=.env scripts/migrate-mongo-to-d1.ts');
  }

  await dbConnect();
  console.log('Connected to MongoDB. Exporting collections...\n');

  const statements: string[] = [];
  const summary: { table: string; rows: number; skipped: number }[] = [];
  const problems: string[] = [];
  const categoryIds = new Set<string>();
  const userIds = new Set<string>();
  const productCategoryRefs: string[] = [];
  const orderUserRefs: string[] = [];

  for (const definition of TABLES) {
    const docs = (await definition.load()).sort((a, b) => idOf(a).localeCompare(idOf(b)));

    // Single-row settings table: drop whatever a fresh Worker install seeded so
    // the surviving row is the one the application already knows about.
    if (definition.table === 'settings' && docs.length > 0) {
      statements.push('-- settings is a single-row table; replace whatever the Worker seeded');
      statements.push('DELETE FROM settings;');
    }

    const seenIds = new Set<string>();
    const seenUnique = new Set<string>();
    let rows = 0;
    let skipped = 0;

    for (const doc of docs) {
      const id = idOf(doc);
      if (!id) {
        problems.push(`${definition.table}: skipped a document without _id`);
        continue;
      }
      if (seenIds.has(id)) {
        problems.push(`${definition.table}: duplicate _id ${id}, kept the last one`);
      }
      seenIds.add(id);

      const warn = (message: string) => problems.push(`${definition.table} ${id}: ${message}`);
      const values = definition.build(doc, warn);
      if (values === null) {
        skipped += 1;
        continue;
      }

      const uniqueKey =
        definition.table === 'users'
          ? text(doc.email)?.toLowerCase()
          : definition.table === 'products' || definition.table === 'categories'
            ? text(doc.slug)?.toLowerCase()
            : definition.table === 'orders'
              ? text(doc.orderNumber)
              : definition.table === 'settings'
                ? text(doc.key)
                : undefined;
      if (uniqueKey) {
        if (seenUnique.has(uniqueKey)) {
          problems.push(`${definition.table}: duplicate key ${uniqueKey}; INSERT OR REPLACE will keep only one row`);
        }
        seenUnique.add(uniqueKey);
      }

      if (definition.table === 'categories') categoryIds.add(id);
      if (definition.table === 'users') userIds.add(id);
      if (definition.table === 'products' && values[7]) productCategoryRefs.push(String(values[7]));
      if (definition.table === 'orders' && values[2]) orderUserRefs.push(String(values[2]));

      statements.push(insertStatement(definition.table, definition.columns, values));
      rows += 1;
    }

    summary.push({ table: definition.table, rows, skipped });
    const skipNote = skipped > 0 ? `  (${skipped} skipped)` : '';
    console.log(`  ${definition.table.padEnd(14)} ${String(rows).padStart(5)} rows${skipNote}`);
  }

  for (const categoryId of productCategoryRefs) {
    if (!categoryIds.has(categoryId)) problems.push(`products: category_id ${categoryId} does not exist in the export`);
  }
  for (const userId of orderUserRefs) {
    if (!userIds.has(userId)) problems.push(`orders: user_id ${userId} does not exist in the export`);
  }

  const header = [
    '-- TechChasers: MongoDB -> Cloudflare D1 seed',
    `-- Generated by scripts/migrate-mongo-to-d1.ts on ${new Date().toISOString()}.`,
    '--',
    '-- Idempotent: every statement is INSERT OR REPLACE keyed on the MongoDB _id,',
    '-- so the file can be replayed. Settings is a single-row table and is rewritten.',
    '-- Import after the D1 migrations have created the schema.',
    '',
    '',
  ].join('\n');

  const sql = `${header}${statements.join('\n')}\n`;
  await mkdir(resolve(process.cwd(), 'worker/drizzle'), { recursive: true });
  await writeFile(OUTPUT_PATH, sql, 'utf8');

  const totalRows = summary.reduce((sum, entry) => sum + entry.rows, 0);
  const totalSkipped = summary.reduce((sum, entry) => sum + entry.skipped, 0);
  const kilobytes = (Buffer.byteLength(sql, 'utf8') / 1024).toFixed(1);

  console.log(`\nWrote ${totalRows} rows (${kilobytes} KB) to ${OUTPUT_PATH}`);
  if (totalSkipped > 0) {
    console.log(`${totalSkipped} row(s) were skipped and are NOT in the file — fix them in MongoDB and re-run.`);
  }

  if (problems.length > 0) {
    console.log(`\n${problems.length} data warning(s):`);
    for (const problem of problems.slice(0, 50)) console.log(`  - ${problem}`);
    if (problems.length > 50) console.log(`  ... and ${problems.length - 50} more`);
  } else {
    console.log('No data warnings.');
  }

  console.log(`\nImport into D1 (run from the worker/ directory):`);
  console.log(`  cd worker`);
  console.log(`  npx wrangler d1 execute ${DATABASE_NAME} --local  --file=drizzle/seed-from-mongo.sql`);
  console.log(`  npx wrangler d1 execute ${DATABASE_NAME} --remote --file=drizzle/seed-from-mongo.sql`);
  console.log(`\nVerify the import:`);
  console.log(`  npx wrangler d1 execute ${DATABASE_NAME} --remote --command "SELECT COUNT(*) FROM products;"`);

  await mongoose.disconnect();
}

main().catch(async (error: unknown) => {
  console.error('\nExport failed:', error instanceof Error ? error.message : error);
  await mongoose.disconnect().catch(() => undefined);
  process.exit(1);
});
