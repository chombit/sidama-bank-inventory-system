-- Multi-line requisitions with unlisted items
-- Run after migration-add-ethiopian-fields.sql and migration-role-model.sql.
--
-- Existing single-item requests are backfilled into one request line each. The old
-- header columns (item_id, quantity, unit_cost, estimated_cost) are kept but made
-- nullable so existing installations upgrade without dropping historical data. The
-- application reads request lines exclusively and never writes those legacy columns.

CREATE TABLE IF NOT EXISTS item_request_lines (
  id                        VARCHAR(64) PRIMARY KEY,
  request_id                VARCHAR(64) NOT NULL,
  line_number               INT NOT NULL,
  item_id                   VARCHAR(64) NULL,
  item_name                 VARCHAR(180) NOT NULL,
  description               TEXT NULL,
  unit_of_measurement       VARCHAR(40) NOT NULL DEFAULT 'Unit',
  item_type                 ENUM('consumable', 'fixed_asset') NULL,
  quantity                  INT NOT NULL,
  issued_quantity           INT NOT NULL DEFAULT 0,
  unit_cost                 DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  estimated_cost            DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  requires_stock            TINYINT(1) NOT NULL DEFAULT 1,
  already_ordered_reference VARCHAR(64) NULL,
  created_at                DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at                DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE (request_id, line_number),
  CHECK (quantity > 0),
  CHECK (issued_quantity >= 0),
  CHECK (issued_quantity <= quantity),
  CHECK (unit_cost >= 0),
  CHECK (estimated_cost >= 0),
  FOREIGN KEY (request_id) REFERENCES item_requests (id) ON DELETE CASCADE,
  FOREIGN KEY (item_id) REFERENCES items (id)
) ENGINE=InnoDB;

CREATE INDEX item_request_lines_request_idx ON item_request_lines (request_id);
CREATE INDEX item_request_lines_item_idx ON item_request_lines (item_id);

-- Backfill one line for every existing single-item request.
INSERT INTO item_request_lines
  (id, request_id, line_number, item_id, item_name, description, unit_of_measurement,
   item_type, quantity, issued_quantity, unit_cost, estimated_cost, requires_stock)
SELECT
  LEFT(CONCAT('irl_', r.id), 64),
  r.id,
  1,
  r.item_id,
  i.name,
  i.description,
  i.unit_of_measurement,
  i.item_type,
  r.quantity,
  LEAST(r.quantity, COALESCE((
    SELECT SUM(f.quantity_issued) FROM request_fulfillments f WHERE f.request_id = r.id
  ), 0)),
  r.unit_cost,
  r.estimated_cost,
  1
FROM item_requests r
JOIN items i ON i.id = r.item_id
WHERE r.item_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM item_request_lines l WHERE l.request_id = r.id);

-- Header total used by the new multi-line UI.
ALTER TABLE item_requests
  ADD COLUMN total_estimated_cost DECIMAL(14,2) NOT NULL DEFAULT 0.00 AFTER required_approval_levels;

UPDATE item_requests SET total_estimated_cost = COALESCE(estimated_cost, 0.00);

-- The legacy columns remain for migration history but are no longer required.
ALTER TABLE item_requests
  MODIFY item_id VARCHAR(64) NULL,
  MODIFY quantity INT NULL,
  MODIFY unit_cost DECIMAL(12,2) NULL,
  MODIFY estimated_cost DECIMAL(14,2) NULL;

-- Link new fulfillments to the line they satisfy. Legacy rows keep a NULL line_id.
ALTER TABLE request_fulfillments
  ADD COLUMN line_id VARCHAR(64) NULL AFTER request_id,
  ADD INDEX request_fulfillments_line_idx (line_id),
  ADD CONSTRAINT request_fulfillments_line_fk
    FOREIGN KEY (line_id) REFERENCES item_request_lines (id);
