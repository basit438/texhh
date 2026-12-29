-- Initial D1 schema for the TechChasers API worker.
-- Mirrors worker/src/db/schema.ts (Drizzle) and the Mongoose models in src/models.
-- ids are TEXT on purpose: migrated MongoDB ObjectId hex strings are preserved.

CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`email` text NOT NULL,
	`password_hash` text NOT NULL,
	`role` text DEFAULT 'customer' NOT NULL,
	`phone` text,
	`addresses` text DEFAULT '[]' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_unique` ON `users` (`email`);
--> statement-breakpoint
CREATE TABLE `categories` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`slug` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`image` text DEFAULT '' NOT NULL,
	`parent_category_id` text,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `categories_slug_unique` ON `categories` (`slug`);
--> statement-breakpoint
CREATE INDEX `categories_parent_category_idx` ON `categories` (`parent_category_id`);
--> statement-breakpoint
CREATE TABLE `products` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`slug` text NOT NULL,
	`description` text NOT NULL,
	`short_description` text NOT NULL,
	`price` real NOT NULL,
	`compare_price` real,
	`category_id` text NOT NULL,
	`brand` text NOT NULL,
	`images` text DEFAULT '[]' NOT NULL,
	`specifications` text DEFAULT '{}' NOT NULL,
	`stock` integer DEFAULT 0 NOT NULL,
	`featured` integer DEFAULT false NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`rating` real DEFAULT 0 NOT NULL,
	`review_count` integer DEFAULT 0 NOT NULL,
	`tags` text DEFAULT '[]' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `products_slug_unique` ON `products` (`slug`);
--> statement-breakpoint
CREATE INDEX `products_category_idx` ON `products` (`category_id`);
--> statement-breakpoint
CREATE INDEX `products_featured_idx` ON `products` (`featured`);
--> statement-breakpoint
CREATE INDEX `products_price_idx` ON `products` (`price`);
--> statement-breakpoint
CREATE INDEX `products_active_created_idx` ON `products` (`is_active`,`created_at`);
--> statement-breakpoint
CREATE TABLE `pc_components` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`type` text NOT NULL,
	`brand` text NOT NULL,
	`price` real NOT NULL,
	`image` text DEFAULT '' NOT NULL,
	`specifications` text DEFAULT '{}' NOT NULL,
	`compatibility` text DEFAULT '[]' NOT NULL,
	`stock` integer DEFAULT 0 NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `pc_components_type_idx` ON `pc_components` (`type`);
--> statement-breakpoint
CREATE INDEX `pc_components_brand_idx` ON `pc_components` (`brand`);
--> statement-breakpoint
CREATE INDEX `pc_components_price_idx` ON `pc_components` (`price`);
--> statement-breakpoint
CREATE TABLE `orders` (
	`id` text PRIMARY KEY NOT NULL,
	`order_number` text NOT NULL,
	`user_id` text NOT NULL,
	`items` text DEFAULT '[]' NOT NULL,
	`shipping_address` text NOT NULL,
	`subtotal` real NOT NULL,
	`shipping_cost` real DEFAULT 0 NOT NULL,
	`tax` real DEFAULT 0 NOT NULL,
	`total_amount` real NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`payment_status` text DEFAULT 'pending' NOT NULL,
	`payment_method` text DEFAULT 'cash_on_delivery' NOT NULL,
	`razorpay_order_id` text,
	`razorpay_payment_id` text,
	`razorpay_refund_id` text,
	`refund_state` text DEFAULT 'none' NOT NULL,
	`stock_reservation_state` text DEFAULT 'unreserved' NOT NULL,
	`stock_reserved_at` text,
	`stock_released_at` text,
	`tracking_number` text,
	`carrier` text,
	`estimated_delivery` text,
	`status_history` text DEFAULT '[]' NOT NULL,
	`notes` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `orders_order_number_unique` ON `orders` (`order_number`);
--> statement-breakpoint
CREATE INDEX `orders_user_idx` ON `orders` (`user_id`);
--> statement-breakpoint
CREATE INDEX `orders_status_idx` ON `orders` (`status`);
--> statement-breakpoint
CREATE INDEX `orders_created_at_idx` ON `orders` (`created_at`);
--> statement-breakpoint
CREATE TABLE `settings` (
	`id` text PRIMARY KEY NOT NULL,
	`key` text DEFAULT 'store' NOT NULL,
	`free_shipping_threshold` real DEFAULT 5000 NOT NULL,
	`flat_shipping_rate` real DEFAULT 99 NOT NULL,
	`gst_rate` real DEFAULT 18 NOT NULL,
	`cod_enabled` integer DEFAULT true NOT NULL,
	`cod_max_order_amount` real DEFAULT 10000 NOT NULL,
	`bank_transfer_enabled` integer DEFAULT false NOT NULL,
	`shipping_banner_text` text NOT NULL,
	`hero_product_id` text,
	`home_featured_product_ids` text DEFAULT '[]' NOT NULL,
	`home_feature_selection_configured` integer DEFAULT false NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `settings_key_unique` ON `settings` (`key`);
