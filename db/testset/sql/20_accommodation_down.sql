-- Gỡ Bộ 1 Lưu trú: mọi NCC mã TS-KS-* và dữ liệu gắn với chúng, kể cả hợp đồng / bảng giá / giá
-- mà team tạo thêm trên UI cho các NCC này, và tour_item trỏ tới phòng của chúng.
-- Dừng (không xoá gì) nếu còn báo giá dùng giá của các khách sạn này — gỡ bộ báo giá (60) trước.
BEGIN;
SET LOCAL search_path = bbk_travel, public;
SELECT pg_advisory_xact_lock(20261127, 20);

DO $$
DECLARE n INT;
BEGIN
  CREATE TEMP TABLE ts_sup ON COMMIT DROP AS SELECT id FROM supplier WHERE code LIKE 'TS-KS-%';
  IF NOT EXISTS (SELECT 1 FROM ts_sup) THEN RAISE NOTICE 'Không có NCC TS-KS-* — bỏ qua'; RETURN; END IF;

  CREATE TEMP TABLE ts_room ON COMMIT DROP AS
    SELECT rt.id FROM room_type rt JOIN hotel h ON h.id = rt.hotel_id WHERE h.supplier_id IN (SELECT id FROM ts_sup);
  CREATE TEMP TABLE ts_contract ON COMMIT DROP AS
    SELECT id FROM price_contract WHERE supplier_id IN (SELECT id FROM ts_sup);
  CREATE TEMP TABLE ts_price ON COMMIT DROP AS
    SELECT id FROM service_price
     WHERE room_type_id IN (SELECT id FROM ts_room) OR price_contract_id IN (SELECT id FROM ts_contract);

  SELECT count(*) INTO n FROM quotation_item qi
   WHERE qi.service_price_id IN (SELECT id FROM ts_price)
      OR qi.tour_item_id IN (SELECT id FROM tour_item WHERE room_type_id IN (SELECT id FROM ts_room)
                                                        OR service_price_id IN (SELECT id FROM ts_price));
  IF n > 0 THEN
    RAISE EXCEPTION 'Còn % dòng báo giá dùng phòng/giá của TS-KS-* — gỡ báo giá trước (60_quotes_down.sql hoặc wipe)', n;
  END IF;

  DELETE FROM tour_item WHERE room_type_id IN (SELECT id FROM ts_room) OR service_price_id IN (SELECT id FROM ts_price);
  DELETE FROM pricing_rule_condition WHERE rule_id IN (SELECT id FROM pricing_rule WHERE supplier_id IN (SELECT id FROM ts_sup));
  DELETE FROM pricing_rule WHERE supplier_id IN (SELECT id FROM ts_sup);

  DELETE FROM service_price WHERE id IN (SELECT id FROM ts_price);
  UPDATE price_sheet SET previous_version_id = NULL WHERE supplier_id IN (SELECT id FROM ts_sup);
  DELETE FROM price_sheet WHERE supplier_id IN (SELECT id FROM ts_sup);          -- ô giá + lịch sử: CASCADE
  UPDATE contract_addendum SET superseded_by = NULL WHERE price_contract_id IN (SELECT id FROM ts_contract);
  DELETE FROM contract_addendum WHERE price_contract_id IN (SELECT id FROM ts_contract);
  DELETE FROM price_contract WHERE id IN (SELECT id FROM ts_contract);
  DELETE FROM room_type WHERE id IN (SELECT id FROM ts_room);
  DELETE FROM hotel WHERE supplier_id IN (SELECT id FROM ts_sup);
  DELETE FROM supplier WHERE id IN (SELECT id FROM ts_sup);                       -- liên hệ, khảo sát: CASCADE
END $$;

COMMIT;
