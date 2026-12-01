CREATE TABLE IF NOT EXISTS commerce_carts (
  id CHAR(36) NOT NULL PRIMARY KEY,
  customer_user_id CHAR(36) NOT NULL,
  seller_user_id CHAR(36) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY commerce_cart_customer_unique (customer_user_id),
  KEY commerce_cart_seller_idx (seller_user_id),
  CONSTRAINT commerce_cart_customer_fk
    FOREIGN KEY (customer_user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT commerce_cart_seller_fk
    FOREIGN KEY (seller_user_id) REFERENCES users (id)
);

CREATE TABLE IF NOT EXISTS commerce_cart_items (
  id CHAR(36) NOT NULL PRIMARY KEY,
  cart_id CHAR(36) NOT NULL,
  product_id CHAR(36) NOT NULL,
  variant_id CHAR(36) NULL,
  variant_key CHAR(36) NOT NULL,
  quantity INT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY commerce_cart_product_variant_unique (cart_id, product_id, variant_key),
  KEY commerce_cart_items_product_idx (product_id),
  CONSTRAINT commerce_cart_items_cart_fk
    FOREIGN KEY (cart_id) REFERENCES commerce_carts (id) ON DELETE CASCADE,
  CONSTRAINT commerce_cart_items_product_fk
    FOREIGN KEY (product_id) REFERENCES products (id)
);

CREATE TABLE IF NOT EXISTS commerce_addresses (
  id CHAR(36) NOT NULL PRIMARY KEY,
  customer_user_id CHAR(36) NOT NULL,
  label VARCHAR(60) NOT NULL,
  full_name VARCHAR(160) NOT NULL,
  phone VARCHAR(32) NOT NULL,
  address_line_1 VARCHAR(240) NOT NULL,
  address_line_2 VARCHAR(240) NULL,
  city VARCHAR(120) NOT NULL,
  state VARCHAR(120) NULL,
  postal_code VARCHAR(24) NOT NULL,
  country VARCHAR(80) NOT NULL,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY commerce_addresses_customer_idx (customer_user_id, is_default, created_at),
  CONSTRAINT commerce_addresses_customer_fk
    FOREIGN KEY (customer_user_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS commerce_orders (
  id CHAR(36) NOT NULL PRIMARY KEY,
  customer_user_id CHAR(36) NOT NULL,
  seller_user_id CHAR(36) NOT NULL,
  address_id CHAR(36) NULL,
  address_snapshot JSON NULL,
  pickup_location_id CHAR(36) NULL,
  pickup_snapshot JSON NULL,
  contact_name VARCHAR(160) NOT NULL,
  contact_phone VARCHAR(32) NOT NULL,
  fulfillment_method VARCHAR(16) NOT NULL,
  customer_notes VARCHAR(1000) NULL,
  currency VARCHAR(8) NOT NULL,
  items_subtotal_amount DECIMAL(12, 2) NOT NULL,
  shipping_estimate_amount DECIMAL(12, 2) NULL,
  tax_amount DECIMAL(12, 2) NULL,
  total_amount DECIMAL(12, 2) NULL,
  reservation_expires_at DATETIME NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'pending_payment',
  payment_status VARCHAR(24) NOT NULL DEFAULT 'pending',
  idempotency_key VARCHAR(100) NOT NULL,
  request_hash CHAR(64) NOT NULL,
  cart_fingerprint CHAR(64) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY commerce_order_customer_idempotency_unique (customer_user_id, idempotency_key),
  KEY commerce_orders_customer_idx (customer_user_id, created_at),
  KEY commerce_orders_seller_idx (seller_user_id, status, created_at),
  KEY commerce_orders_status_expiry_idx (status, reservation_expires_at),
  CONSTRAINT commerce_orders_customer_fk
    FOREIGN KEY (customer_user_id) REFERENCES users (id),
  CONSTRAINT commerce_orders_seller_fk
    FOREIGN KEY (seller_user_id) REFERENCES users (id),
  CONSTRAINT commerce_orders_address_fk
    FOREIGN KEY (address_id) REFERENCES commerce_addresses (id) ON DELETE SET NULL,
  CONSTRAINT commerce_orders_pickup_fk
    FOREIGN KEY (pickup_location_id) REFERENCES business_shop_locations (id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS commerce_seller_orders (
  id CHAR(36) NOT NULL PRIMARY KEY,
  order_id CHAR(36) NOT NULL,
  seller_user_id CHAR(36) NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'pending_payment',
  fulfillment_method VARCHAR(16) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY commerce_seller_order_unique (order_id, seller_user_id),
  KEY commerce_seller_orders_inbox_idx (seller_user_id, status, created_at),
  CONSTRAINT commerce_seller_orders_order_fk
    FOREIGN KEY (order_id) REFERENCES commerce_orders (id) ON DELETE CASCADE,
  CONSTRAINT commerce_seller_orders_seller_fk
    FOREIGN KEY (seller_user_id) REFERENCES users (id)
);

CREATE TABLE IF NOT EXISTS commerce_order_items (
  id CHAR(36) NOT NULL PRIMARY KEY,
  order_id CHAR(36) NOT NULL,
  seller_order_id CHAR(36) NOT NULL,
  product_id CHAR(36) NOT NULL,
  variant_id CHAR(36) NULL,
  product_name VARCHAR(180) NOT NULL,
  product_sku VARCHAR(100) NULL,
  variant_snapshot JSON NULL,
  return_policy_snapshot TEXT NULL,
  unit_price DECIMAL(10, 2) NOT NULL,
  quantity INT UNSIGNED NOT NULL,
  line_total DECIMAL(12, 2) NOT NULL,
  currency VARCHAR(8) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY commerce_order_items_order_idx (order_id),
  KEY commerce_order_items_seller_idx (seller_order_id),
  CONSTRAINT commerce_order_items_order_fk
    FOREIGN KEY (order_id) REFERENCES commerce_orders (id) ON DELETE CASCADE,
  CONSTRAINT commerce_order_items_seller_order_fk
    FOREIGN KEY (seller_order_id) REFERENCES commerce_seller_orders (id),
  CONSTRAINT commerce_order_items_product_fk
    FOREIGN KEY (product_id) REFERENCES products (id)
);

CREATE TABLE IF NOT EXISTS commerce_inventory_movements (
  id CHAR(36) NOT NULL PRIMARY KEY,
  product_id CHAR(36) NOT NULL,
  variant_id CHAR(36) NULL,
  order_id CHAR(36) NULL,
  order_item_id CHAR(36) NULL,
  changed_by_user_id CHAR(36) NULL,
  quantity_delta INT NOT NULL,
  reason VARCHAR(48) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY commerce_inventory_product_idx (product_id, created_at),
  KEY commerce_inventory_order_idx (order_id),
  CONSTRAINT commerce_inventory_product_fk
    FOREIGN KEY (product_id) REFERENCES products (id),
  CONSTRAINT commerce_inventory_order_fk
    FOREIGN KEY (order_id) REFERENCES commerce_orders (id),
  CONSTRAINT commerce_inventory_order_item_fk
    FOREIGN KEY (order_item_id) REFERENCES commerce_order_items (id),
  CONSTRAINT commerce_inventory_actor_fk
    FOREIGN KEY (changed_by_user_id) REFERENCES users (id)
);

CREATE TABLE IF NOT EXISTS commerce_order_status_history (
  id CHAR(36) NOT NULL PRIMARY KEY,
  order_id CHAR(36) NOT NULL,
  seller_order_id CHAR(36) NULL,
  from_status VARCHAR(32) NULL,
  to_status VARCHAR(32) NOT NULL,
  actor_user_id CHAR(36) NULL,
  reason VARCHAR(500) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY commerce_order_history_idx (order_id, created_at),
  CONSTRAINT commerce_order_history_order_fk
    FOREIGN KEY (order_id) REFERENCES commerce_orders (id) ON DELETE CASCADE,
  CONSTRAINT commerce_order_history_seller_order_fk
    FOREIGN KEY (seller_order_id) REFERENCES commerce_seller_orders (id),
  CONSTRAINT commerce_order_history_actor_fk
    FOREIGN KEY (actor_user_id) REFERENCES users (id)
);

CREATE TABLE IF NOT EXISTS commerce_payments (
  id CHAR(36) NOT NULL PRIMARY KEY,
  order_id CHAR(36) NOT NULL,
  provider VARCHAR(40) NOT NULL,
  provider_payment_id VARCHAR(160) NULL,
  amount DECIMAL(12, 2) NOT NULL,
  currency VARCHAR(8) NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'pending',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY commerce_payment_provider_id_unique (provider, provider_payment_id),
  KEY commerce_payments_order_idx (order_id, created_at),
  CONSTRAINT commerce_payments_order_fk
    FOREIGN KEY (order_id) REFERENCES commerce_orders (id)
);

CREATE TABLE IF NOT EXISTS commerce_payment_events (
  id CHAR(36) NOT NULL PRIMARY KEY,
  provider VARCHAR(40) NOT NULL,
  provider_event_id VARCHAR(180) NOT NULL,
  order_id CHAR(36) NOT NULL,
  event_type VARCHAR(48) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY commerce_payment_event_unique (provider, provider_event_id),
  KEY commerce_payment_events_order_idx (order_id, created_at),
  CONSTRAINT commerce_payment_events_order_fk
    FOREIGN KEY (order_id) REFERENCES commerce_orders (id)
);
