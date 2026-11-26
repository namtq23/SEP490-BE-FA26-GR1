-- Up Migration
-- E1-06 / Q05 (quyết định 26/11/2026): phụ thu phòng đơn theo TỪNG DÒNG LƯU TRÚ và cộng vào tổng báo giá.
--   Sale nhập số phòng đơn trên dòng khách sạn; engine điền phụ thu NET/phòng/đêm (từ ô giá, quy đổi tiền
--   báo giá) và giá bán = NET × (1 + markup chung). Phụ thu dòng = số phòng đơn × số đêm × đơn giá.
--   Tổng báo giá / phương án / ngày = tiền dịch vụ + phụ thu; giá/khách = tổng ÷ khách trả tiền (không chia FOC).
-- Thêm cột, không đổi cột cũ: total_amount / cost_total_amount của dòng giữ nguyên ý nghĩa (tiền dịch vụ).
SET LOCAL search_path = bbk_travel, public;

ALTER TABLE bbk_travel.quotation_item
  ADD COLUMN IF NOT EXISTS single_room_count NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (single_room_count >= 0),
  ADD COLUMN IF NOT EXISTS single_supplement_cost NUMERIC(18,6) NOT NULL DEFAULT 0 CHECK (single_supplement_cost >= 0),
  ADD COLUMN IF NOT EXISTS single_supplement_price NUMERIC(18,6) NOT NULL DEFAULT 0 CHECK (single_supplement_price >= 0);
ALTER TABLE bbk_travel.quotation_item
  ADD COLUMN IF NOT EXISTS single_supplement_cost_total NUMERIC(18,2)
    GENERATED ALWAYS AS (ROUND(single_room_count * occurrence_count * single_supplement_cost, 2)) STORED,
  ADD COLUMN IF NOT EXISTS single_supplement_total NUMERIC(18,2)
    GENERATED ALWAYS AS (ROUND(single_room_count * occurrence_count * single_supplement_price, 2)) STORED;

COMMENT ON COLUMN bbk_travel.quotation_item.single_room_count IS
  'Số phòng đơn của dòng lưu trú (Sale nhập, mặc định 0).';
COMMENT ON COLUMN bbk_travel.quotation_item.single_supplement_cost IS
  'Phụ thu phòng đơn NET / phòng / đêm theo tiền báo giá (engine điền từ ô giá).';
COMMENT ON COLUMN bbk_travel.quotation_item.single_supplement_price IS
  'Phụ thu phòng đơn bán / phòng / đêm = NET × (1 + markup chung) (engine điền).';

-- qi.* thêm cột mới ở cuối: OR REPLACE được vì giữ nguyên các cột cũ và thứ tự.
CREATE OR REPLACE VIEW bbk_travel.v_active_quotation_items AS
SELECT qi.* FROM bbk_travel.quotation_item qi
WHERE qi.is_applied AND (
 NOT EXISTS (SELECT 1 FROM bbk_travel.quotation_option o WHERE o.quotation_id = qi.quotation_id)
 OR EXISTS (SELECT 1 FROM bbk_travel.quotation_option o
            JOIN bbk_travel.quotation_option_item oi ON oi.quotation_option_id = o.id
            WHERE o.quotation_id = qi.quotation_id AND o.is_selected AND oi.quotation_item_id = qi.id));

CREATE OR REPLACE VIEW bbk_travel.v_quotation_option_totals AS
SELECT o.id AS quotation_option_id, o.quotation_id, o.code, o.name, o.is_selected,
 COALESCE(sum(qi.cost_total_amount + qi.single_supplement_cost_total) FILTER (WHERE qi.is_applied), 0) AS total_cost_amount,
 COALESCE(sum(qi.total_amount + qi.single_supplement_total) FILTER (WHERE qi.is_applied), 0) AS total_amount,
 ROUND(COALESCE(sum(qi.total_amount + qi.single_supplement_total) FILTER (WHERE qi.is_applied), 0) / q.paying_guest_count, 2) AS price_per_person
FROM bbk_travel.quotation_option o
JOIN bbk_travel.quotation q ON q.id = o.quotation_id
LEFT JOIN bbk_travel.quotation_option_item oi ON oi.quotation_option_id = o.id
LEFT JOIN bbk_travel.quotation_item qi ON qi.id = oi.quotation_item_id
GROUP BY o.id, q.paying_guest_count;

CREATE OR REPLACE VIEW bbk_travel.v_quotation_daily_totals AS
SELECT qi.quotation_id, td.day_number, td.title,
 SUM(qi.cost_total_amount + qi.single_supplement_cost_total) AS total_cost_amount,
 SUM(qi.total_amount + qi.single_supplement_total) AS total_amount
FROM bbk_travel.v_active_quotation_items qi
LEFT JOIN bbk_travel.tour_item ti ON ti.id = qi.tour_item_id
LEFT JOIN bbk_travel.tour_day td ON td.id = ti.tour_day_id
GROUP BY qi.quotation_id, td.day_number, td.title;

CREATE OR REPLACE FUNCTION bbk_travel.recalculate_quotation(p_id BIGINT) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE c NUMERIC; s NUMERIC;
BEGIN
 PERFORM 1 FROM bbk_travel.quotation WHERE id = p_id FOR UPDATE;
 SELECT COALESCE(sum(cost_total_amount + single_supplement_cost_total), 0),
        COALESCE(sum(total_amount + single_supplement_total), 0) INTO c, s
 FROM bbk_travel.v_active_quotation_items WHERE quotation_id = p_id;
 UPDATE bbk_travel.quotation SET total_cost_amount = c, total_amount = s,
  price_per_person = ROUND(s / paying_guest_count, 2) WHERE id = p_id;
END $$;

CREATE OR REPLACE FUNCTION bbk_travel.check_quotation_totals() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE q bbk_travel.quotation%ROWTYPE; c NUMERIC; s NUMERIC; has_options BOOLEAN;
BEGIN
 SELECT * INTO q FROM bbk_travel.quotation WHERE id = NEW.id;
 has_options := EXISTS (SELECT 1 FROM bbk_travel.quotation_option WHERE quotation_id = q.id);
 IF has_options AND EXISTS (SELECT 1 FROM bbk_travel.quotation_item qi WHERE qi.quotation_id = q.id AND qi.is_applied
    AND NOT EXISTS (SELECT 1 FROM bbk_travel.quotation_option_item oi WHERE oi.quotation_item_id = qi.id)) THEN
  RAISE EXCEPTION 'Báo giá % có dòng chưa thuộc phương án nào: nối dòng vào phương án (dòng dùng chung nối vào mọi phương án)', q.quotation_number;
 END IF;
 SELECT COALESCE(sum(cost_total_amount + single_supplement_cost_total), 0),
        COALESCE(sum(total_amount + single_supplement_total), 0) INTO c, s
 FROM bbk_travel.v_active_quotation_items WHERE quotation_id = q.id;
 IF q.total_cost_amount <> c OR q.total_amount <> s OR q.price_per_person <> ROUND(s / q.paying_guest_count, 2) THEN
  RAISE EXCEPTION 'Tổng báo giá không khớp dòng. Gọi recalculate_quotation(%)', q.id; END IF;
 IF has_options AND q.status IN ('READY','SENT','CONFIRMED','ARCHIVED')
    AND (SELECT count(*) FROM bbk_travel.quotation_option WHERE quotation_id = q.id AND is_selected) <> 1 THEN
  RAISE EXCEPTION 'Phải chọn đúng một phương án'; END IF;
 RETURN NULL;
END $$;

-- Down Migration
SET LOCAL search_path = bbk_travel, public;

CREATE OR REPLACE FUNCTION bbk_travel.check_quotation_totals() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE q bbk_travel.quotation%ROWTYPE; c NUMERIC; s NUMERIC; has_options BOOLEAN;
BEGIN
 SELECT * INTO q FROM bbk_travel.quotation WHERE id = NEW.id;
 has_options := EXISTS (SELECT 1 FROM bbk_travel.quotation_option WHERE quotation_id = q.id);
 IF has_options AND EXISTS (SELECT 1 FROM bbk_travel.quotation_item qi WHERE qi.quotation_id = q.id AND qi.is_applied
    AND NOT EXISTS (SELECT 1 FROM bbk_travel.quotation_option_item oi WHERE oi.quotation_item_id = qi.id)) THEN
  RAISE EXCEPTION 'Báo giá % có dòng chưa thuộc phương án nào: nối dòng vào phương án (dòng dùng chung nối vào mọi phương án)', q.quotation_number;
 END IF;
 SELECT COALESCE(sum(cost_total_amount), 0), COALESCE(sum(total_amount), 0) INTO c, s
 FROM bbk_travel.v_active_quotation_items WHERE quotation_id = q.id;
 IF q.total_cost_amount <> c OR q.total_amount <> s OR q.price_per_person <> ROUND(s / q.paying_guest_count, 2) THEN
  RAISE EXCEPTION 'Tổng báo giá không khớp dòng. Gọi recalculate_quotation(%)', q.id; END IF;
 IF has_options AND q.status IN ('READY','SENT','CONFIRMED','ARCHIVED')
    AND (SELECT count(*) FROM bbk_travel.quotation_option WHERE quotation_id = q.id AND is_selected) <> 1 THEN
  RAISE EXCEPTION 'Phải chọn đúng một phương án'; END IF;
 RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION bbk_travel.recalculate_quotation(p_id BIGINT) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE c NUMERIC; s NUMERIC;
BEGIN
 PERFORM 1 FROM bbk_travel.quotation WHERE id = p_id FOR UPDATE;
 SELECT COALESCE(sum(cost_total_amount), 0), COALESCE(sum(total_amount), 0) INTO c, s
 FROM bbk_travel.v_active_quotation_items WHERE quotation_id = p_id;
 UPDATE bbk_travel.quotation SET total_cost_amount = c, total_amount = s,
  price_per_person = ROUND(s / paying_guest_count, 2) WHERE id = p_id;
END $$;

DROP VIEW IF EXISTS bbk_travel.v_quotation_daily_totals;
DROP VIEW IF EXISTS bbk_travel.v_quotation_option_totals;
DROP VIEW IF EXISTS bbk_travel.v_active_quotation_items;
ALTER TABLE bbk_travel.quotation_item
  DROP COLUMN IF EXISTS single_supplement_total,
  DROP COLUMN IF EXISTS single_supplement_cost_total,
  DROP COLUMN IF EXISTS single_supplement_price,
  DROP COLUMN IF EXISTS single_supplement_cost,
  DROP COLUMN IF EXISTS single_room_count;
CREATE VIEW bbk_travel.v_active_quotation_items AS
SELECT qi.* FROM bbk_travel.quotation_item qi
WHERE qi.is_applied AND (
 NOT EXISTS (SELECT 1 FROM bbk_travel.quotation_option o WHERE o.quotation_id = qi.quotation_id)
 OR EXISTS (SELECT 1 FROM bbk_travel.quotation_option o
            JOIN bbk_travel.quotation_option_item oi ON oi.quotation_option_id = o.id
            WHERE o.quotation_id = qi.quotation_id AND o.is_selected AND oi.quotation_item_id = qi.id));
CREATE VIEW bbk_travel.v_quotation_option_totals AS
SELECT o.id AS quotation_option_id, o.quotation_id, o.code, o.name, o.is_selected,
 COALESCE(sum(qi.cost_total_amount) FILTER (WHERE qi.is_applied), 0) AS total_cost_amount,
 COALESCE(sum(qi.total_amount) FILTER (WHERE qi.is_applied), 0) AS total_amount,
 ROUND(COALESCE(sum(qi.total_amount) FILTER (WHERE qi.is_applied), 0) / q.paying_guest_count, 2) AS price_per_person
FROM bbk_travel.quotation_option o
JOIN bbk_travel.quotation q ON q.id = o.quotation_id
LEFT JOIN bbk_travel.quotation_option_item oi ON oi.quotation_option_id = o.id
LEFT JOIN bbk_travel.quotation_item qi ON qi.id = oi.quotation_item_id
GROUP BY o.id, q.paying_guest_count;
CREATE VIEW bbk_travel.v_quotation_daily_totals AS
SELECT qi.quotation_id, td.day_number, td.title,
 SUM(qi.cost_total_amount) AS total_cost_amount, SUM(qi.total_amount) AS total_amount
FROM bbk_travel.v_active_quotation_items qi
LEFT JOIN bbk_travel.tour_item ti ON ti.id = qi.tour_item_id
LEFT JOIN bbk_travel.tour_day td ON td.id = ti.tour_day_id
GROUP BY qi.quotation_id, td.day_number, td.title;
