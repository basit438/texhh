import { drizzle } from 'drizzle-orm/d1';
import * as schema from './schema';
import type {
  CategoryRow,
  OrderRow,
  PCComponentRow,
  ProductRow,
  SettingsRow,
  UserRow,
} from './schema';

/** The only way the worker opens the database. */
export function getDb(d1: D1Database) {
  return drizzle(d1, { schema });
}

export type Database = ReturnType<typeof getDb>;

/**
 * 24-char lowercase hex id.
 *
 * MongoDB ObjectIds are 12 random bytes rendered as 24 hex characters. Keeping
 * the same shape means migrated documents and existing `/^[a-f\d]{24}$/i`
 * validators in the routes keep working against D1.
 */
export function generateId(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);

  let id = '';
  for (const byte of bytes) {
    id += byte.toString(16).padStart(2, '0');
  }
  return id;
}

export interface CategoryRef {
  _id: string;
  name: string;
  slug: string;
}

export interface UserRef {
  _id: string;
  name: string;
  email: string;
}

function asCategoryRef(
  category: CategoryRef | string | null | undefined,
  fallbackId: string,
): CategoryRef | string {
  if (!category) return fallbackId;
  if (typeof category === 'string') return category;
  return { _id: category._id, name: category.name, slug: category.slug };
}

/**
 * JSON shape for `src/types/index.ts#IUser`. `passwordHash` is only emitted for
 * the login/registration paths that need it.
 */
export function serializeUser(row: UserRow, options?: { includePasswordHash?: boolean }) {
  const user = {
    _id: row.id,
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    emailVerified: Boolean(row.emailVerified),
    phone: row.phone ?? undefined,
    addresses: row.addresses ?? [],
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };

  return options?.includePasswordHash ? { ...user, passwordHash: row.passwordHash } : user;
}

/** JSON shape for `ICategory`, with `parentCategory` populated when provided. */
export function serializeCategory(
  row: CategoryRow,
  parentCategory?: CategoryRef | string | null,
) {
  const parent = parentCategory
    ? typeof parentCategory === 'string'
      ? parentCategory
      : {
          _id: parentCategory._id,
          name: parentCategory.name,
          slug: parentCategory.slug,
        }
    : (row.parentCategoryId ?? undefined);

  return {
    _id: row.id,
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description,
    image: row.image,
    parentCategory: parent,
    isActive: row.isActive,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** JSON shape for `IProduct`; `category` is populated when a ref is passed. */
export function serializeProduct(
  row: ProductRow,
  category?: CategoryRef | string | null,
) {
  return {
    _id: row.id,
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description,
    shortDescription: row.shortDescription,
    price: row.price,
    comparePrice: row.comparePrice ?? undefined,
    category: asCategoryRef(category, row.categoryId),
    brand: row.brand,
    images: row.images ?? [],
    specifications: row.specifications ?? {},
    stock: row.stock,
    featured: row.featured,
    isActive: row.isActive,
    rating: row.rating,
    reviewCount: row.reviewCount,
    tags: row.tags ?? [],
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** JSON shape for `IPCComponent`. */
export function serializePCComponent(row: PCComponentRow) {
  return {
    _id: row.id,
    id: row.id,
    name: row.name,
    type: row.type,
    brand: row.brand,
    price: row.price,
    image: row.image,
    specifications: row.specifications ?? {},
    compatibility: row.compatibility ?? [],
    stock: row.stock,
    isActive: row.isActive,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** JSON shape for `IOrder`; `user` is populated when a ref is passed. */
export function serializeOrder(row: OrderRow, user?: UserRef | null) {
  const owner = user
    ? { _id: user._id, name: user.name, email: user.email }
    : row.userId;

  return {
    _id: row.id,
    id: row.id,
    orderNumber: row.orderNumber,
    user: owner,
    items: row.items ?? [],
    shippingAddress: row.shippingAddress,
    subtotal: row.subtotal,
    shippingCost: row.shippingCost,
    tax: row.tax,
    totalAmount: row.totalAmount,
    status: row.status,
    paymentStatus: row.paymentStatus,
    paymentMethod: row.paymentMethod,
    razorpayOrderId: row.razorpayOrderId ?? undefined,
    razorpayPaymentId: row.razorpayPaymentId ?? undefined,
    razorpayRefundId: row.razorpayRefundId ?? undefined,
    refundState: row.refundState,
    stockReservationState: row.stockReservationState,
    stockReservedAt: row.stockReservedAt ?? undefined,
    stockReleasedAt: row.stockReleasedAt ?? undefined,
    trackingNumber: row.trackingNumber ?? undefined,
    carrier: row.carrier ?? undefined,
    estimatedDelivery: row.estimatedDelivery ?? undefined,
    statusHistory: row.statusHistory ?? [],
    notes: row.notes ?? undefined,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** JSON shape for the settings document. */
export function serializeSettings(row: SettingsRow) {
  return {
    _id: row.id,
    id: row.id,
    key: row.key,
    freeShippingThreshold: row.freeShippingThreshold,
    flatShippingRate: row.flatShippingRate,
    gstRate: row.gstRate,
    codEnabled: row.codEnabled,
    codMaxOrderAmount: row.codMaxOrderAmount,
    bankTransferEnabled: row.bankTransferEnabled,
    shippingBannerText: row.shippingBannerText,
    heroProductId: row.heroProductId ?? null,
    homeFeaturedProductIds: row.homeFeaturedProductIds ?? [],
    homeFeatureSelectionConfigured: row.homeFeatureSelectionConfigured,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
