CREATE TABLE IF NOT EXISTS service_availability_exceptions (
  id CHAR(36) NOT NULL PRIMARY KEY,
  service_id CHAR(36) NOT NULL,
  exception_date DATE NOT NULL,
  is_blocked BOOLEAN NOT NULL DEFAULT TRUE,
  start_time TIME NULL,
  end_time TIME NULL,
  note VARCHAR(240) NULL,
  created_by_user_id CHAR(36) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY service_availability_exception_date_unique (service_id, exception_date),
  KEY service_availability_exception_date_idx (exception_date, service_id),
  CONSTRAINT service_availability_exception_service_fk
    FOREIGN KEY (service_id) REFERENCES services (id),
  CONSTRAINT service_availability_exception_creator_fk
    FOREIGN KEY (created_by_user_id) REFERENCES users (id)
);

CREATE TABLE IF NOT EXISTS service_bookings (
  id CHAR(36) NOT NULL PRIMARY KEY,
  service_id CHAR(36) NOT NULL,
  customer_user_id CHAR(36) NOT NULL,
  provider_user_id CHAR(36) NOT NULL,
  provider_role VARCHAR(24) NOT NULL,
  idempotency_key VARCHAR(100) NOT NULL,
  request_hash CHAR(64) NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'pending_confirmation',
  starts_at DATETIME(3) NOT NULL,
  ends_at DATETIME(3) NOT NULL,
  busy_until DATETIME(3) NOT NULL,
  time_zone VARCHAR(80) NOT NULL,
  delivery_method VARCHAR(32) NOT NULL,
  service_location VARCHAR(500) NULL,
  customer_name VARCHAR(160) NOT NULL,
  customer_phone VARCHAR(32) NOT NULL,
  customer_notes TEXT NULL,
  selected_options JSON NULL,
  price_amount DECIMAL(10, 2) NULL,
  price_currency CHAR(3) NULL,
  requested_starts_at DATETIME(3) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY service_booking_customer_idempotency_unique (customer_user_id, idempotency_key),
  KEY service_bookings_provider_status_start_idx (provider_user_id, status, starts_at),
  KEY service_bookings_customer_status_start_idx (customer_user_id, status, starts_at),
  KEY service_bookings_service_start_idx (service_id, starts_at),
  CONSTRAINT service_bookings_service_fk
    FOREIGN KEY (service_id) REFERENCES services (id),
  CONSTRAINT service_bookings_customer_fk
    FOREIGN KEY (customer_user_id) REFERENCES users (id),
  CONSTRAINT service_bookings_provider_fk
    FOREIGN KEY (provider_user_id) REFERENCES users (id),
  CONSTRAINT service_bookings_provider_role_fk
    FOREIGN KEY (provider_user_id, provider_role) REFERENCES user_roles (user_id, role)
);

CREATE TABLE IF NOT EXISTS service_booking_slot_claims (
  provider_user_id CHAR(36) NOT NULL,
  slot_start_utc DATETIME(3) NOT NULL,
  booking_id CHAR(36) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (provider_user_id, slot_start_utc),
  UNIQUE KEY service_booking_slot_claim_booking_unique (booking_id, slot_start_utc),
  KEY service_booking_slot_claim_booking_idx (booking_id),
  CONSTRAINT service_booking_slot_claim_provider_fk
    FOREIGN KEY (provider_user_id) REFERENCES users (id),
  CONSTRAINT service_booking_slot_claim_booking_fk
    FOREIGN KEY (booking_id) REFERENCES service_bookings (id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS service_booking_status_history (
  id CHAR(36) NOT NULL PRIMARY KEY,
  booking_id CHAR(36) NOT NULL,
  from_status VARCHAR(32) NULL,
  to_status VARCHAR(32) NOT NULL,
  actor_user_id CHAR(36) NOT NULL,
  reason VARCHAR(1000) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY service_booking_history_booking_idx (booking_id, created_at),
  CONSTRAINT service_booking_history_booking_fk
    FOREIGN KEY (booking_id) REFERENCES service_bookings (id),
  CONSTRAINT service_booking_history_actor_fk
    FOREIGN KEY (actor_user_id) REFERENCES users (id)
);

CREATE TABLE IF NOT EXISTS service_booking_events (
  id CHAR(36) NOT NULL PRIMARY KEY,
  booking_id CHAR(36) NOT NULL,
  event_type VARCHAR(32) NOT NULL,
  payload JSON NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY service_booking_events_booking_idx (booking_id, created_at),
  KEY service_booking_events_type_idx (event_type, created_at),
  CONSTRAINT service_booking_events_booking_fk
    FOREIGN KEY (booking_id) REFERENCES service_bookings (id)
);
