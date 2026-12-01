CREATE TABLE IF NOT EXISTS conversations (
  id CHAR(36) NOT NULL PRIMARY KEY,
  context_type VARCHAR(24) NOT NULL,
  context_id CHAR(36) NOT NULL,
  context_title VARCHAR(180) NOT NULL,
  created_by_user_id CHAR(36) NOT NULL,
  last_message_at DATETIME(3) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY conversations_context_unique (context_type, context_id),
  KEY conversations_last_message_idx (last_message_at, id),
  CONSTRAINT conversations_creator_fk
    FOREIGN KEY (created_by_user_id) REFERENCES users (id)
);

CREATE TABLE IF NOT EXISTS conversation_participants (
  conversation_id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  participant_role VARCHAR(32) NOT NULL,
  last_read_at DATETIME(3) NULL,
  joined_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (conversation_id, user_id),
  KEY conversation_participants_user_idx (user_id, joined_at),
  CONSTRAINT conversation_participants_conversation_fk
    FOREIGN KEY (conversation_id) REFERENCES conversations (id) ON DELETE CASCADE,
  CONSTRAINT conversation_participants_user_fk
    FOREIGN KEY (user_id) REFERENCES users (id)
);

CREATE TABLE IF NOT EXISTS messages (
  id CHAR(36) NOT NULL PRIMARY KEY,
  conversation_id CHAR(36) NOT NULL,
  sender_user_id CHAR(36) NOT NULL,
  body TEXT NULL,
  idempotency_key VARCHAR(100) NOT NULL,
  request_hash CHAR(64) NOT NULL,
  delivered_at DATETIME(3) NULL,
  read_at DATETIME(3) NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY messages_sender_idempotency_unique
    (conversation_id, sender_user_id, idempotency_key),
  KEY messages_conversation_created_idx (conversation_id, created_at, id),
  KEY messages_conversation_unread_idx (conversation_id, sender_user_id, read_at),
  CONSTRAINT messages_conversation_fk
    FOREIGN KEY (conversation_id) REFERENCES conversations (id) ON DELETE CASCADE,
  CONSTRAINT messages_sender_participant_fk
    FOREIGN KEY (conversation_id, sender_user_id)
    REFERENCES conversation_participants (conversation_id, user_id)
);

CREATE TABLE IF NOT EXISTS message_attachments (
  id CHAR(36) NOT NULL PRIMARY KEY,
  message_id CHAR(36) NOT NULL,
  media_asset_id CHAR(36) NOT NULL,
  object_key VARCHAR(512) NOT NULL,
  file_name VARCHAR(255) NOT NULL,
  content_type VARCHAR(120) NOT NULL,
  byte_size BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY message_attachments_asset_unique (message_id, media_asset_id),
  KEY message_attachments_message_idx (message_id, created_at),
  CONSTRAINT message_attachments_message_fk
    FOREIGN KEY (message_id) REFERENCES messages (id) ON DELETE CASCADE,
  CONSTRAINT message_attachments_media_fk
    FOREIGN KEY (media_asset_id) REFERENCES media_assets (id)
);

CREATE TABLE IF NOT EXISTS notifications (
  id CHAR(36) NOT NULL PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  category VARCHAR(32) NOT NULL,
  event_type VARCHAR(64) NOT NULL,
  title VARCHAR(180) NOT NULL,
  body VARCHAR(500) NOT NULL,
  target_type VARCHAR(32) NULL,
  target_id CHAR(36) NULL,
  target_url VARCHAR(255) NULL,
  dedupe_key VARCHAR(180) NOT NULL,
  read_at DATETIME(3) NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY notifications_user_dedupe_unique (user_id, dedupe_key),
  KEY notifications_user_created_idx (user_id, created_at, id),
  KEY notifications_user_unread_idx (user_id, read_at, created_at),
  CONSTRAINT notifications_user_fk
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS notification_preferences (
  user_id CHAR(36) NOT NULL,
  category VARCHAR(32) NOT NULL,
  email_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  push_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, category),
  CONSTRAINT notification_preferences_user_fk
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS device_tokens (
  id CHAR(36) NOT NULL PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  token_hash CHAR(64) NOT NULL,
  token_value VARCHAR(512) NOT NULL,
  platform VARCHAR(16) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  last_seen_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY device_tokens_hash_unique (token_hash),
  KEY device_tokens_user_active_idx (user_id, is_active, last_seen_at),
  CONSTRAINT device_tokens_user_fk
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS notification_deliveries (
  id CHAR(36) NOT NULL PRIMARY KEY,
  notification_id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  channel VARCHAR(16) NOT NULL,
  target_key VARCHAR(100) NOT NULL,
  device_token_id CHAR(36) NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'queued',
  attempt_count INT UNSIGNED NOT NULL DEFAULT 0,
  available_at DATETIME(3) NULL,
  claimed_at DATETIME(3) NULL,
  provider_ticket_id VARCHAR(100) NULL,
  last_error VARCHAR(120) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY notification_deliveries_target_unique
    (notification_id, channel, target_key),
  KEY notification_deliveries_queue_idx (status, available_at, created_at),
  KEY notification_deliveries_receipt_idx (channel, status, created_at),
  CONSTRAINT notification_deliveries_notification_fk
    FOREIGN KEY (notification_id) REFERENCES notifications (id) ON DELETE CASCADE,
  CONSTRAINT notification_deliveries_user_fk
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT notification_deliveries_device_fk
    FOREIGN KEY (device_token_id) REFERENCES device_tokens (id) ON DELETE SET NULL
);
