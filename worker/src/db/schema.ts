import { index, integer, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

/**
 * D1 schema mirroring the Mongoose models in `src/models/*`.
 *
 * Two deliberate differences, both invisible to the storefront:
 * - ids are TEXT and keep whatever 24-char hex string they had in MongoDB, so
 *   migrated rows and existing `/^[a-f\d]{24}$/i` validators keep working.
 * - timestamps are TEXT ISO-8601 strings, which sort and compare exactly like
 *   the dates they replace, and serialize to the same JSON.
 */

export type UserRole = 'admin' | 'customer';

export type PCComponentType =
  | 'CPU'
  | 'GPU'
  | 'RAM'
  | 'Storage'
  | 'Motherboard'
  | 'PSU'
  | 'Case'
  | 'Cooler';

export type OrderItemType = 'product' | 'component';

export type OrderStatus = 'pending' | 'processing' | 'shipped' | 'delivered' | 'cancelled';

export type PaymentStatus = 'pending' | 'paid' | 'failed' | 'refunded' | 'abandoned';

export type RefundState = 'none' | 'processing' | 'initiated' | 'offline';

export type StockReservationState =
  | 'unreserved'
  | 'reserving'
  | 'reserved'
  | 'releasing'
  | 'released';

export interface Address {
  fullName: string;
  street: string;
  city: string;
  state: string;
  zipCode: string;
  country: string;
  phone: string;
  isDefault?: boolean;
}

export interface ShippingAddress {
  fullName: string;
  street: string;
  city: string;
  state: string;
  zipCode: string;
  country: string;
  phone: string;
}

export interface OrderItemLine {
  product: string;
  itemType: OrderItemType;
  name: string;
  price: number;
  quantity: number;
  image: string;
}

export interface StatusHistoryEntry {
  status: string;
  note?: string;
  /** ISO-8601 timestamp. */
  timestamp: string;
}

export const users = sqliteTable(
  'users',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    email: text('email').notNull(),
    passwordHash: text('password_hash').notNull(),
    role: text('role').$type<UserRole>().notNull().default('customer'),
    phone: text('phone'),
    addresses: text('addresses', { mode: 'json' }).$type<Address[]>().notNull(),
    emailVerified: integer('email_verified', { mode: 'boolean' }).notNull().default(false),
    emailVerifiedAt: text('email_verified_at'),
    verificationTokenHash: text('verification_token_hash'),
    verificationExpiresAt: text('verification_expires_at'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('users_email_unique').on(table.email),
    index('users_verification_token_idx').on(table.verificationTokenHash),
  ],
);

export const categories = sqliteTable(
  'categories',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    description: text('description').notNull().default(''),
    image: text('image').notNull().default(''),
    parentCategoryId: text('parent_category_id'),
    isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('categories_slug_unique').on(table.slug),
    index('categories_parent_category_idx').on(table.parentCategoryId),
  ],
);

export const products = sqliteTable(
  'products',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    description: text('description').notNull(),
    shortDescription: text('short_description').notNull(),
    price: real('price').notNull(),
    comparePrice: real('compare_price'),
    categoryId: text('category_id').notNull(),
    brand: text('brand').notNull(),
    images: text('images', { mode: 'json' }).$type<string[]>().notNull(),
    specifications: text('specifications', { mode: 'json' })
      .$type<Record<string, string>>()
      .notNull(),
    stock: integer('stock').notNull().default(0),
    featured: integer('featured', { mode: 'boolean' }).notNull().default(false),
    isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
    rating: real('rating').notNull().default(0),
    reviewCount: integer('review_count').notNull().default(0),
    tags: text('tags', { mode: 'json' }).$type<string[]>().notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('products_slug_unique').on(table.slug),
    index('products_category_idx').on(table.categoryId),
    index('products_featured_idx').on(table.featured),
    index('products_price_idx').on(table.price),
    index('products_active_created_idx').on(table.isActive, table.createdAt),
  ],
);

export const pcComponents = sqliteTable(
  'pc_components',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    type: text('type').$type<PCComponentType>().notNull(),
    brand: text('brand').notNull(),
    price: real('price').notNull(),
    image: text('image').notNull().default(''),
    specifications: text('specifications', { mode: 'json' })
      .$type<Record<string, string>>()
      .notNull(),
    compatibility: text('compatibility', { mode: 'json' }).$type<string[]>().notNull(),
    stock: integer('stock').notNull().default(0),
    isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('pc_components_type_idx').on(table.type),
    index('pc_components_brand_idx').on(table.brand),
    index('pc_components_price_idx').on(table.price),
  ],
);

export const orders = sqliteTable(
  'orders',
  {
    id: text('id').primaryKey(),
    orderNumber: text('order_number').notNull(),
    userId: text('user_id').notNull(),
    items: text('items', { mode: 'json' }).$type<OrderItemLine[]>().notNull(),
    shippingAddress: text('shipping_address', { mode: 'json' })
      .$type<ShippingAddress>()
      .notNull(),
    subtotal: real('subtotal').notNull(),
    shippingCost: real('shipping_cost').notNull().default(0),
    tax: real('tax').notNull().default(0),
    totalAmount: real('total_amount').notNull(),
    status: text('status').$type<OrderStatus>().notNull().default('pending'),
    paymentStatus: text('payment_status').$type<PaymentStatus>().notNull().default('pending'),
    paymentMethod: text('payment_method').notNull().default('cash_on_delivery'),
    razorpayOrderId: text('razorpay_order_id'),
    razorpayPaymentId: text('razorpay_payment_id'),
    razorpayRefundId: text('razorpay_refund_id'),
    refundState: text('refund_state').$type<RefundState>().notNull().default('none'),
    stockReservationState: text('stock_reservation_state')
      .$type<StockReservationState>()
      .notNull()
      .default('unreserved'),
    stockReservedAt: text('stock_reserved_at'),
    stockReleasedAt: text('stock_released_at'),
    trackingNumber: text('tracking_number'),
    carrier: text('carrier'),
    estimatedDelivery: text('estimated_delivery'),
    statusHistory: text('status_history', { mode: 'json' })
      .$type<StatusHistoryEntry[]>()
      .notNull(),
    notes: text('notes'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('orders_order_number_unique').on(table.orderNumber),
    index('orders_user_idx').on(table.userId),
    index('orders_status_idx').on(table.status),
    index('orders_created_at_idx').on(table.createdAt),
  ],
);

export const settings = sqliteTable(
  'settings',
  {
    id: text('id').primaryKey(),
    key: text('key').notNull().default('store'),
    freeShippingThreshold: real('free_shipping_threshold').notNull().default(5000),
    flatShippingRate: real('flat_shipping_rate').notNull().default(99),
    gstRate: real('gst_rate').notNull().default(18),
    codEnabled: integer('cod_enabled', { mode: 'boolean' }).notNull().default(true),
    codMaxOrderAmount: real('cod_max_order_amount').notNull().default(10000),
    bankTransferEnabled: integer('bank_transfer_enabled', { mode: 'boolean' })
      .notNull()
      .default(false),
    shippingBannerText: text('shipping_banner_text').notNull(),
    heroProductId: text('hero_product_id'),
    homeFeaturedProductIds: text('home_featured_product_ids', { mode: 'json' })
      .$type<string[]>()
      .notNull(),
    homeFeatureSelectionConfigured: integer('home_feature_selection_configured', {
      mode: 'boolean',
    })
      .notNull()
      .default(false),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [uniqueIndex('settings_key_unique').on(table.key)],
);

export type UserRow = typeof users.$inferSelect;
export type CategoryRow = typeof categories.$inferSelect;
export type ProductRow = typeof products.$inferSelect;
export type PCComponentRow = typeof pcComponents.$inferSelect;
export type OrderRow = typeof orders.$inferSelect;
export type SettingsRow = typeof settings.$inferSelect;
