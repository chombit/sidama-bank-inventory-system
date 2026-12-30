-- Consolidate stock locations to exactly two:
--   lc_ho_wh  Addis Ababa Head Office Store
--   lc_hws_st Hawassa District Store
--
-- All other locations are remapped before deletion. Append-only tables are
-- updated by temporarily dropping and recreating their UPDATE guards; this is
-- a one-off data migration, not a change to the append-only policy.
--
-- Run: mysql -u root sidama_iam < db/migration-two-store-locations.sql

-- ---------------------------------------------------------------------------
-- 1. Merge duplicate stock balances caused by the remap.
-- ---------------------------------------------------------------------------
UPDATE stock_balances k
JOIN stock_balances d
  ON d.item_id = k.item_id
 AND d.location_id = 'lc_yrg_st'
 AND k.location_id = 'lc_hws_st'
SET k.on_hand_quantity = k.on_hand_quantity + d.on_hand_quantity,
    k.reserved_quantity = k.reserved_quantity + d.reserved_quantity;

UPDATE stock_balances k
JOIN stock_balances d
  ON d.item_id = k.item_id
 AND d.location_id = 'lc_alw_st'
 AND k.location_id = 'lc_hws_st'
SET k.on_hand_quantity = k.on_hand_quantity + d.on_hand_quantity,
    k.reserved_quantity = k.reserved_quantity + d.reserved_quantity;

DELETE FROM stock_balances WHERE location_id IN ('lc_yrg_st', 'lc_alw_st');

-- ---------------------------------------------------------------------------
-- 2. Remap ordinary transactional tables.
-- ---------------------------------------------------------------------------
UPDATE stock_balances SET location_id = 'lc_ho_wh' WHERE location_id IN ('lc_ho_st', 'lc_ho_it');
UPDATE stock_balances SET location_id = 'lc_hws_st' WHERE location_id = 'lc_hws_ar';

UPDATE goods_receiving_vouchers SET location_id = 'lc_ho_wh' WHERE location_id IN ('lc_ho_st', 'lc_ho_it');
UPDATE goods_receiving_vouchers SET location_id = 'lc_hws_st' WHERE location_id IN ('lc_hws_ar', 'lc_yrg_st', 'lc_alw_st');

UPDATE goods_issue_vouchers SET location_id = 'lc_ho_wh' WHERE location_id IN ('lc_ho_st', 'lc_ho_it');
UPDATE goods_issue_vouchers SET location_id = 'lc_hws_st' WHERE location_id IN ('lc_hws_ar', 'lc_yrg_st', 'lc_alw_st');

UPDATE item_requests SET delivery_location_id = 'lc_ho_wh' WHERE delivery_location_id IN ('lc_ho_st', 'lc_ho_it');
UPDATE item_requests SET delivery_location_id = 'lc_hws_st' WHERE delivery_location_id IN ('lc_hws_ar', 'lc_yrg_st', 'lc_alw_st');

UPDATE item_returns SET location_id = 'lc_ho_wh' WHERE location_id IN ('lc_ho_st', 'lc_ho_it');
UPDATE item_returns SET location_id = 'lc_hws_st' WHERE location_id IN ('lc_hws_ar', 'lc_yrg_st', 'lc_alw_st');

UPDATE item_serial_numbers SET current_location_id = 'lc_ho_wh' WHERE current_location_id IN ('lc_ho_st', 'lc_ho_it');
UPDATE item_serial_numbers SET current_location_id = 'lc_hws_st' WHERE current_location_id IN ('lc_hws_ar', 'lc_yrg_st', 'lc_alw_st');

UPDATE stock_adjustments SET location_id = 'lc_ho_wh' WHERE location_id IN ('lc_ho_st', 'lc_ho_it');
UPDATE stock_adjustments SET location_id = 'lc_hws_st' WHERE location_id IN ('lc_hws_ar', 'lc_yrg_st', 'lc_alw_st');

UPDATE fixed_assets SET location_id = 'lc_ho_wh' WHERE location_id IN ('lc_ho_st', 'lc_ho_it');
UPDATE fixed_assets SET location_id = 'lc_hws_st' WHERE location_id IN ('lc_hws_ar', 'lc_yrg_st', 'lc_alw_st');

UPDATE asset_transfers SET to_location_id = 'lc_ho_wh' WHERE to_location_id IN ('lc_ho_st', 'lc_ho_it');
UPDATE asset_transfers SET to_location_id = 'lc_hws_st' WHERE to_location_id IN ('lc_hws_ar', 'lc_yrg_st', 'lc_alw_st');

UPDATE verification_lines SET location_id = 'lc_ho_wh' WHERE location_id IN ('lc_ho_st', 'lc_ho_it');
UPDATE verification_lines SET location_id = 'lc_hws_st' WHERE location_id IN ('lc_hws_ar', 'lc_yrg_st', 'lc_alw_st');

-- ---------------------------------------------------------------------------
-- 3. Remap append-only tables under a controlled, temporary trigger removal.
-- ---------------------------------------------------------------------------
DROP TRIGGER IF EXISTS request_fulfillments_no_update;
DROP TRIGGER IF EXISTS stock_transactions_no_update;
DROP TRIGGER IF EXISTS asset_events_no_update;

UPDATE request_fulfillments SET location_id = 'lc_ho_wh' WHERE location_id IN ('lc_ho_st', 'lc_ho_it');
UPDATE request_fulfillments SET location_id = 'lc_hws_st' WHERE location_id IN ('lc_hws_ar', 'lc_yrg_st', 'lc_alw_st');

UPDATE stock_transactions SET location_id = 'lc_ho_wh' WHERE location_id IN ('lc_ho_st', 'lc_ho_it');
UPDATE stock_transactions SET location_id = 'lc_hws_st' WHERE location_id IN ('lc_hws_ar', 'lc_yrg_st', 'lc_alw_st');

UPDATE asset_events SET location_id = 'lc_ho_wh' WHERE location_id IN ('lc_ho_st', 'lc_ho_it');
UPDATE asset_events SET location_id = 'lc_hws_st' WHERE location_id IN ('lc_hws_ar', 'lc_yrg_st', 'lc_alw_st');

CREATE TRIGGER request_fulfillments_no_update
  BEFORE UPDATE ON request_fulfillments
  FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'request_fulfillments is append-only';

CREATE TRIGGER stock_transactions_no_update
  BEFORE UPDATE ON stock_transactions
  FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'stock_transactions is append-only';

CREATE TRIGGER asset_events_no_update
  BEFORE UPDATE ON asset_events
  FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'asset_events is append-only';

-- ---------------------------------------------------------------------------
-- 4. Rename the two retained locations and their branches, then delete the rest.
-- ---------------------------------------------------------------------------
UPDATE branches SET name = 'Addis Ababa Head Office' WHERE id = 'br_ho';
UPDATE branches SET name = 'Hawassa District' WHERE id = 'br_hws';

UPDATE locations
SET name = 'Addis Ababa Head Office Store',
    type = 'warehouse',
    custodian_user_id = 'u_store_ho',
    status = 'active'
WHERE id = 'lc_ho_wh';

UPDATE locations
SET name = 'Hawassa District Store',
    type = 'store',
    custodian_user_id = 'u_store_hws',
    status = 'active'
WHERE id = 'lc_hws_st';

DELETE FROM locations WHERE id NOT IN ('lc_ho_wh', 'lc_hws_st');
