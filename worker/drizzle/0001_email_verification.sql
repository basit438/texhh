-- Add email verification columns to users.
-- Existing accounts (seeded admins and early customers) are marked verified so
-- nobody is locked out by the migration.
ALTER TABLE `users` ADD COLUMN `email_verified` integer NOT NULL DEFAULT 0;
ALTER TABLE `users` ADD COLUMN `email_verified_at` text;
ALTER TABLE `users` ADD COLUMN `verification_token_hash` text;
ALTER TABLE `users` ADD COLUMN `verification_expires_at` text;

CREATE INDEX IF NOT EXISTS `users_verification_token_idx` ON `users` (`verification_token_hash`);

UPDATE `users` SET `email_verified` = 1, `email_verified_at` = `created_at` WHERE `email_verified` = 0;
