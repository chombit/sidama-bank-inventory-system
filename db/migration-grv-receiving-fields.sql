-- GRV receiving fields: editable purchase receipt reference, supplier snapshot
-- and per-line unit of measurement.
--
-- Run once on the development/staging database. The ALTER statements below are
-- intentionally one-shot: MySQL/MariaDB do not support ADD COLUMN IF NOT EXISTS.
-- Fresh installations should use db/schema.sql instead.
--
-- Safety:
--   * No table or column is dropped.
--   * receipt_id keeps the existing foreign key to purchase_receipts.
--   * receipt_reference stores a typed reference when no receipt record matches.
--   * supplier_id is only set when an existing supplier matches; supplier_name
--     is always a point-in-time snapshot.
--   * Historical rows are backfilled from the receipt/supplier/item they used.

ALTER TABLE goods_receiving_vouchers
  ADD COLUMN receipt_reference VARCHAR(64) NULL
    COMMENT 'Typed purchase receipt / invoice reference'
    AFTER receipt_id,
  ADD COLUMN supplier_id VARCHAR(64) NULL
    COMMENT 'Matched supplier master record, when one exists'
    AFTER receipt_reference,
  ADD COLUMN supplier_name VARCHAR(180) NULL
    COMMENT 'Supplier name captured on receipt'
    AFTER supplier_id,
  ADD CONSTRAINT grv_supplier_fk FOREIGN KEY (supplier_id) REFERENCES suppliers (id),
  ADD INDEX grv_supplier_idx (supplier_id);

ALTER TABLE grv_items
  ADD COLUMN unit_of_measurement VARCHAR(40) NULL
    COMMENT 'Unit used on this receiving line (independent of catalogue unit)'
    AFTER quantity;

-- Preserve the relationship for existing GRVs and show the receipt number and
-- supplier they already imply through purchase_receipts.
UPDATE goods_receiving_vouchers g
JOIN purchase_receipts pr ON pr.id = g.receipt_id
JOIN suppliers s ON s.id = pr.supplier_id
SET g.receipt_reference = pr.receipt_number,
    g.supplier_id = pr.supplier_id,
    g.supplier_name = s.name
WHERE g.receipt_id IS NOT NULL;

-- Historical lines inherit the catalogue unit as their recorded unit.
UPDATE grv_items gi
JOIN items i ON i.id = gi.item_id
SET gi.unit_of_measurement = i.unit_of_measurement
WHERE gi.unit_of_measurement IS NULL;
