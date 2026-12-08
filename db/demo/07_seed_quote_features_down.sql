-- Gỡ dữ liệu demo 07_seed_quote_features.sql: chỉ đụng NCC mã DEMO-QF-*.
-- Báo giá đã dùng giá demo vẫn giữ dòng (giá đã chụp vào dòng báo giá); chỉ bỏ liên kết tới giá bị xoá.
-- Giữ public như kết nối mặc định (src/db/database.ts): pool dùng lại phiên này vẫn thấy toán tử vector.
SET search_path = bbk_travel, public;

BEGIN;

DO $$
DECLARE
  v_sups BIGINT[] := ARRAY(SELECT id FROM supplier WHERE code LIKE 'DEMO-QF-%');
BEGIN
  IF cardinality(v_sups) = 0 THEN
    RAISE NOTICE 'Khong co NCC DEMO-QF-* — bo qua.';
    RETURN;
  END IF;

  UPDATE quotation_item SET service_price_id = NULL
   WHERE service_price_id IN (SELECT p.id FROM service_price p JOIN price_contract c ON c.id = p.price_contract_id
                               WHERE c.supplier_id = ANY (v_sups));
  UPDATE tour_item SET service_price_id = NULL
   WHERE service_price_id IN (SELECT p.id FROM service_price p JOIN price_contract c ON c.id = p.price_contract_id
                               WHERE c.supplier_id = ANY (v_sups));
  DELETE FROM service_price
   WHERE price_contract_id IN (SELECT id FROM price_contract WHERE supplier_id = ANY (v_sups));
  DELETE FROM price_contract WHERE supplier_id = ANY (v_sups);
  DELETE FROM menu_package WHERE restaurant_id IN (SELECT id FROM restaurant WHERE supplier_id = ANY (v_sups))
     AND NOT EXISTS (SELECT 1 FROM tour_item ti WHERE ti.menu_package_id = menu_package.id);
  DELETE FROM restaurant WHERE supplier_id = ANY (v_sups)
     AND NOT EXISTS (SELECT 1 FROM menu_package mp WHERE mp.restaurant_id = restaurant.id);
  DELETE FROM room_type WHERE hotel_id IN (SELECT id FROM hotel WHERE supplier_id = ANY (v_sups))
     AND NOT EXISTS (SELECT 1 FROM tour_item ti WHERE ti.room_type_id = room_type.id);
  DELETE FROM hotel WHERE supplier_id = ANY (v_sups)
     AND NOT EXISTS (SELECT 1 FROM room_type rt WHERE rt.hotel_id = hotel.id);
  -- NCC còn được dịch vụ trong lịch trình dùng thì chuyển ngưng hoạt động thay vì xoá.
  UPDATE supplier SET status = 'INACTIVE'
   WHERE id = ANY (v_sups)
     AND (EXISTS (SELECT 1 FROM hotel h WHERE h.supplier_id = supplier.id)
          OR EXISTS (SELECT 1 FROM restaurant r WHERE r.supplier_id = supplier.id));
  DELETE FROM supplier WHERE id = ANY (v_sups)
     AND NOT EXISTS (SELECT 1 FROM hotel h WHERE h.supplier_id = supplier.id)
     AND NOT EXISTS (SELECT 1 FROM restaurant r WHERE r.supplier_id = supplier.id);
END $$;

COMMIT;
