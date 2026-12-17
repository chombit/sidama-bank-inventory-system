-- The return lifecycle queries write item_returns.updated_at on every
-- transition, but the column was missing from the schema. Add it so the
-- Department Head review, inspection, repair and disposal steps can run.
ALTER TABLE item_returns
  ADD COLUMN updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
    ON UPDATE CURRENT_TIMESTAMP(3) AFTER created_at;
