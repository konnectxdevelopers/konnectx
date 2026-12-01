ALTER TABLE enquiries
  ADD COLUMN IF NOT EXISTS contact_preference VARCHAR(24) NOT NULL DEFAULT 'in_app';

CREATE INDEX IF NOT EXISTS enquiries_sender_created_idx
  ON enquiries (sender_user_id, created_at);

CREATE INDEX IF NOT EXISTS favorites_created_idx
  ON favorites (user_id, created_at);
