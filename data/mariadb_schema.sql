-- MariaDB schema for UniBid platform.

CREATE DATABASE IF NOT EXISTS `202311640`
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE `202311640`;

CREATE TABLE IF NOT EXISTS users (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  student_id VARCHAR(32) NOT NULL UNIQUE,
  email VARCHAR(255) NOT NULL UNIQUE,
  real_name VARCHAR(100) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  nickname VARCHAR(64) NOT NULL UNIQUE,
  nickname_last_changed_at DATETIME NULL,
  balance DECIMAL(18, 2) NOT NULL DEFAULT 0,
  reputation INT NOT NULL DEFAULT 0,
  is_admin TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_users_nickname (nickname)
);

CREATE TABLE IF NOT EXISTS nickname_history (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  old_nickname VARCHAR(64) NOT NULL,
  new_nickname VARCHAR(64) NOT NULL,
  changed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS sessions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  session_token VARCHAR(255) NOT NULL UNIQUE,
  ip_address VARCHAR(45) NULL,
  user_agent VARCHAR(255) NULL,
  expires_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_sessions_expires_at (expires_at)
);

CREATE TABLE IF NOT EXISTS reputation_events (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  delta DECIMAL(6,1) NOT NULL,
  resulting_score DECIMAL(6,1) NOT NULL,
  reason VARCHAR(255) NOT NULL,
  source VARCHAR(64) NOT NULL,
  reference_id VARCHAR(64) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_reputation_user_created (user_id, created_at)
);

CREATE TABLE IF NOT EXISTS auction_audit_logs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  auction_mongo_id CHAR(24) NOT NULL,
  bid_mongo_id CHAR(24) NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  nickname VARCHAR(64) NOT NULL,
  amount DECIMAL(18, 2) NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'KRW',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_audit_auction (auction_mongo_id),
  INDEX idx_audit_user (user_id, created_at)
);

CREATE TABLE IF NOT EXISTS admin_access_logs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  admin_user_id BIGINT UNSIGNED NOT NULL,
  target_user_id BIGINT UNSIGNED NOT NULL,
  action VARCHAR(64) NOT NULL,
  reason TEXT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (admin_user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (target_user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_admin_access (admin_user_id, created_at)
);

CREATE TABLE IF NOT EXISTS file_access_logs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  auction_mongo_id CHAR(24) NOT NULL,
  attachment_id CHAR(24) NOT NULL,
  action ENUM('UPLOAD', 'DOWNLOAD') NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_file_access (auction_mongo_id, action)
);

CREATE TABLE IF NOT EXISTS reports (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  reporter_user_id BIGINT UNSIGNED NOT NULL,
  reported_user_id BIGINT UNSIGNED NULL,
  auction_mongo_id CHAR(24) NULL,
  target_nickname VARCHAR(64) NOT NULL,
  category VARCHAR(64) NOT NULL,
  description TEXT NOT NULL,
  status ENUM('PENDING', 'RESOLVED', 'DISMISSED') NOT NULL DEFAULT 'PENDING',
  resolution TEXT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  resolved_by BIGINT UNSIGNED NULL,
  resolved_at DATETIME NULL,
  FOREIGN KEY (reporter_user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_reports_status (status),
  UNIQUE KEY uniq_reporter_auction (reporter_user_id, auction_mongo_id)
);

ALTER TABLE reports
  ADD COLUMN IF NOT EXISTS reported_user_id BIGINT UNSIGNED NULL AFTER reporter_user_id,
  ADD COLUMN IF NOT EXISTS auction_mongo_id CHAR(24) NULL AFTER reported_user_id,
  ADD COLUMN IF NOT EXISTS resolved_by BIGINT UNSIGNED NULL AFTER resolution,
  ADD COLUMN IF NOT EXISTS resolved_at DATETIME NULL AFTER resolved_by;

CREATE TABLE IF NOT EXISTS user_settings (
  user_id BIGINT UNSIGNED PRIMARY KEY,
  receive_email TINYINT(1) NOT NULL DEFAULT 1,
  receive_push TINYINT(1) NOT NULL DEFAULT 1,
  theme VARCHAR(32) NOT NULL DEFAULT 'light',
  language VARCHAR(16) NOT NULL DEFAULT 'ko',
  timezone VARCHAR(64) NOT NULL DEFAULT 'Asia/Seoul',
  accent_color VARCHAR(16) NOT NULL DEFAULT '#2563eb',
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

ALTER TABLE user_settings
  ADD COLUMN IF NOT EXISTS accent_color VARCHAR(16) NOT NULL DEFAULT '#2563eb' AFTER timezone;

-- Adjust reputation types to support fractional scores
ALTER TABLE users
  MODIFY COLUMN reputation DECIMAL(6,1) NOT NULL DEFAULT 0;
ALTER TABLE reputation_events
  MODIFY COLUMN delta DECIMAL(6,1) NOT NULL,
  MODIFY COLUMN resulting_score DECIMAL(6,1) NOT NULL;

-- Wallet transactions for top-ups and purchases
CREATE TABLE IF NOT EXISTS wallet_transactions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  type ENUM('DEPOSIT', 'SPEND', 'EARN', 'WITHDRAW') NOT NULL,
  amount DECIMAL(18, 2) NOT NULL,
  description VARCHAR(255) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_wallet_user (user_id, created_at)
);

-- Ensure users has a wallet_balance column for wallet accounting
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS wallet_balance DECIMAL(18, 2) NOT NULL DEFAULT 0 AFTER balance;

-- If the wallet_transactions table exists from legacy schema, perform safe migration:
-- 1) Temporarily expand enum to include legacy values
ALTER TABLE wallet_transactions
  MODIFY COLUMN type ENUM('DEPOSIT','SPEND','EARN','WITHDRAW','CHARGE','DEBIT_BID','PURCHASE','REFUND') NOT NULL;
-- 2) Add description column if missing
ALTER TABLE wallet_transactions
  ADD COLUMN IF NOT EXISTS description VARCHAR(255) NULL AFTER amount;
-- 3) Remap legacy values to the new canonical set to avoid truncation
UPDATE wallet_transactions SET type = 'DEPOSIT' WHERE type IN ('CHARGE');
UPDATE wallet_transactions SET type = 'SPEND'   WHERE type IN ('WITHDRAW','PURCHASE','DEBIT_BID');
UPDATE wallet_transactions SET type = 'EARN'    WHERE type IN ('REFUND');
-- 4) Remove any invalid/empty values that cannot be mapped
DELETE FROM wallet_transactions WHERE type NOT IN ('DEPOSIT','SPEND','EARN','WITHDRAW') OR type = '' OR type IS NULL;
-- 5) Shrink enum to the final set
ALTER TABLE wallet_transactions
  MODIFY COLUMN type ENUM('DEPOSIT','SPEND','EARN','WITHDRAW') NOT NULL;

-- Recently viewed auctions per user (keep latest 5)
CREATE TABLE IF NOT EXISTS user_recent_viewed (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  auction_mongo_id CHAR(24) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uniq_user_auction (user_id, auction_mongo_id),
  INDEX idx_recent_user_created (user_id, created_at),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- In case the schema already existed without balance
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS balance DECIMAL(18, 2) NOT NULL DEFAULT 0 AFTER nickname_last_changed_at;

CREATE TABLE IF NOT EXISTS user_notifications (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  title VARCHAR(120) NOT NULL,
  body TEXT NOT NULL,
  type VARCHAR(32) NOT NULL DEFAULT 'GENERAL',
  is_read TINYINT(1) NOT NULL DEFAULT 0,
  read_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_user_notifications_user (user_id, is_read, created_at)
);

-- User settlement transactions (deposit/withdraw on auction close)
CREATE TABLE IF NOT EXISTS user_transactions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  type ENUM('DEPOSIT', 'WITHDRAW', 'SPEND', 'EARN') NOT NULL,
  amount DECIMAL(18, 2) NOT NULL,
  auction_mongo_id CHAR(24) NOT NULL,
  auction_title VARCHAR(255) NOT NULL,
  counterparty VARCHAR(64) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_transactions_user_created (user_id, created_at)
);

-- Cleanup any legacy/invalid enum values that would cause truncation warnings
DELETE FROM user_transactions WHERE type NOT IN ('DEPOSIT','WITHDRAW','SPEND','EARN') OR type = '' OR type IS NULL;
