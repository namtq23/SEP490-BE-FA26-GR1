-- Up Migration
-- E1-06 (bổ sung 26/11/2026): Sale có thể nhập tay TỔNG phụ thu phòng đơn của một dòng lưu trú.
--   single_supplement_override NULL = tự tính như 0048 (phòng × đêm × NET × (1 + markup chung));
--   có số = phụ thu bán của dòng đúng bằng số đó (không nhân phòng/đêm, không cộng markup).
--   Vốn phụ thu (single_supplement_cost_total) và dòng dự toán vẫn tự tính.
-- Đổi công thức cột sinh single_supplement_total: PG16 không có SET EXPRESSION nên bỏ rồi tạo lại cột;
-- ba view dùng qi.* phải bỏ trước và tạo lại sau.
SET LOCAL search_path = bbk_travel, public;

DROP VIEW IF EXISTS bbk_travel.v_quotation_daily_totals;
DROP VIEW IF EXISTS bbk_travel.v_quotation_option_totals;
DROP VIEW IF EXISTS bbk_travel.v_active_quotation_items;

ALTER TABLE bbk_travel.quotation_item
  ADD COLUMN IF NOT EXISTS single_supplement_override NUMERIC(18,2) CHECK (single_supplement_override >= 0);
ALTER TABLE bbk_travel.quotation_item DROP COLUMN single_supplement_total;
ALTER TABLE bbk_travel.quotation_item
  ADD COLUMN single_supplement_total NUMERIC(18,2)
    GENERATED ALWAYS AS (COALESCE(single_supplement_override,
                                  ROUND(single_room_count * occurrence_count * single_supplement_price, 2))) STORED;
COMMENT ON COLUMN bbk_travel.quotation_item.single_supplement_override IS
  'Tổng phụ thu phòng đơn của dòng do Sale nhập tay (tiền báo giá); NULL = tự tính.';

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

-- Bản gửi khách: thêm cờ nhập tay cho phụ thu từng dòng (cả dòng của phương án).
CREATE OR REPLACE FUNCTION bbk_travel.snapshot_quotation(p_id BIGINT) RETURNS JSONB LANGUAGE sql STABLE AS $$
 SELECT jsonb_build_object(
  'quotation_number', q.quotation_number, 'version', q.version_number, 'partner', pa.name,
  'seller', concat_ws(' ', u.last_name, u.middle_name, u.first_name),
  'tour_name', t.name, 'start_date', q.start_date, 'end_date', q.end_date, 'currency', q.currency_code,
  'paying_guests', q.paying_guest_count, 'foc_guests', q.foc_guest_count, 'no_shopping', q.is_no_shopping,
  'total', q.total_amount, 'price_per_person', q.price_per_person,
  'single_room_supplement', (SELECT COALESCE(sum(a.single_supplement_total), 0)
                             FROM bbk_travel.v_active_quotation_items a WHERE a.quotation_id = q.id),
  'single_supplement_included', true,
  'valid_until', q.valid_until,
  'itinerary', (SELECT jsonb_agg(jsonb_build_object('day', td.day_number, 'date', q.start_date + td.day_number - 1,
                 'title', td.title, 'description', td.description) ORDER BY td.day_number)
                FROM bbk_travel.tour_day td WHERE td.tour_id = q.tour_id),
  'items', (SELECT jsonb_agg(jsonb_build_object('id', qi.id, 'day', td.day_number, 'name', qi.name, 'description', qi.description,
             'quantity', qi.quantity, 'sale_quantity', qi.sale_quantity, 'occurrences', qi.occurrence_count, 'unit', qi.unit,
             'selling_unit_price', qi.unit_price, 'selling_amount', qi.total_amount,
             'single_rooms', qi.single_room_count, 'single_supplement_amount', qi.single_supplement_total,
             'single_supplement_manual', qi.single_supplement_override IS NOT NULL) ORDER BY qi.item_order)
            FROM bbk_travel.v_active_quotation_items qi
            LEFT JOIN bbk_travel.tour_item ti ON ti.id = qi.tour_item_id
            LEFT JOIN bbk_travel.tour_day td ON td.id = ti.tour_day_id WHERE qi.quotation_id = q.id),
  'options', (SELECT jsonb_agg(jsonb_build_object('id', o.quotation_option_id, 'code', o.code, 'name', o.name,
               'selected', o.is_selected, 'total', o.total_amount, 'price_per_person', o.price_per_person,
               'single_supplement', (SELECT COALESCE(sum(qi.single_supplement_total), 0)
                          FROM bbk_travel.quotation_option_item oi JOIN bbk_travel.quotation_item qi ON qi.id = oi.quotation_item_id
                          WHERE oi.quotation_option_id = o.quotation_option_id AND qi.is_applied),
               'items', (SELECT jsonb_agg(jsonb_build_object('id', qi.id, 'day', td.day_number, 'name', qi.name,
                          'description', qi.description, 'quantity', qi.quantity, 'sale_quantity', qi.sale_quantity,
                          'occurrences', qi.occurrence_count, 'unit', qi.unit, 'selling_unit_price', qi.unit_price,
                          'amount', qi.total_amount, 'single_rooms', qi.single_room_count,
                          'single_supplement_amount', qi.single_supplement_total,
                          'single_supplement_manual', qi.single_supplement_override IS NOT NULL) ORDER BY qi.item_order)
                         FROM bbk_travel.quotation_option_item oi JOIN bbk_travel.quotation_item qi ON qi.id = oi.quotation_item_id
                         LEFT JOIN bbk_travel.tour_item ti ON ti.id = qi.tour_item_id
                         LEFT JOIN bbk_travel.tour_day td ON td.id = ti.tour_day_id
                         WHERE oi.quotation_option_id = o.quotation_option_id AND qi.is_applied)) ORDER BY o.code)
              FROM bbk_travel.v_quotation_option_totals o WHERE o.quotation_id = q.id),
  'pax_tiers', (SELECT jsonb_agg(jsonb_build_object('min', min_paying_guests, 'max', max_paying_guests) ORDER BY min_paying_guests)
                FROM bbk_travel.quotation_pax_tier WHERE quotation_id = q.id),
  'terms', (SELECT jsonb_agg(jsonb_build_object('type', term_type, 'content', content, 'language', language_code) ORDER BY item_order)
            FROM bbk_travel.quotation_term WHERE quotation_id = q.id))
 FROM bbk_travel.quotation q
 JOIN bbk_travel.partner_agent pa ON pa.id = q.partner_agent_id
 JOIN bbk_travel.app_user u ON u.id = q.created_by
 JOIN bbk_travel.tour t ON t.id = q.tour_id
 WHERE q.id = p_id;
$$;

-- Down Migration
SET LOCAL search_path = bbk_travel, public;

-- Lùi sẽ mất số nhập tay và làm tổng đã lưu/đã gửi lệch công thức: không lùi khi đã có dữ liệu.
-- Khoá trước khi kiểm tra để không có số nhập tay nào được ghi giữa lúc kiểm tra và lúc bỏ cột.
-- LOCK trên view khoá đệ quy cả bảng nền, nên vẫn có thể tranh khoá với API đang đọc tổng. Không để treo:
-- quá lock_timeout (hoặc PostgreSQL phát hiện deadlock) thì cả migration rollback, dữ liệu giữ nguyên,
-- chạy lại lúc vắng truy cập.
SET LOCAL lock_timeout = '10s';
LOCK TABLE bbk_travel.v_quotation_option_totals, bbk_travel.v_quotation_daily_totals,
  bbk_travel.v_active_quotation_items, bbk_travel.quotation_item IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
 IF EXISTS (SELECT 1 FROM bbk_travel.quotation_item WHERE single_supplement_override IS NOT NULL) THEN
  RAISE EXCEPTION 'Không lùi được 0049: đã có dòng báo giá có phụ thu phòng đơn nhập tay';
 END IF;
END $$;

DROP VIEW IF EXISTS bbk_travel.v_quotation_daily_totals;
DROP VIEW IF EXISTS bbk_travel.v_quotation_option_totals;
DROP VIEW IF EXISTS bbk_travel.v_active_quotation_items;
ALTER TABLE bbk_travel.quotation_item DROP COLUMN single_supplement_total;
ALTER TABLE bbk_travel.quotation_item DROP COLUMN IF EXISTS single_supplement_override;
ALTER TABLE bbk_travel.quotation_item
  ADD COLUMN single_supplement_total NUMERIC(18,2)
    GENERATED ALWAYS AS (ROUND(single_room_count * occurrence_count * single_supplement_price, 2)) STORED;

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

-- Khôi phục snapshot_quotation của 0048.
CREATE OR REPLACE FUNCTION bbk_travel.snapshot_quotation(p_id BIGINT) RETURNS JSONB LANGUAGE sql STABLE AS $$
 SELECT jsonb_build_object(
  'quotation_number', q.quotation_number, 'version', q.version_number, 'partner', pa.name,
  'seller', concat_ws(' ', u.last_name, u.middle_name, u.first_name),
  'tour_name', t.name, 'start_date', q.start_date, 'end_date', q.end_date, 'currency', q.currency_code,
  'paying_guests', q.paying_guest_count, 'foc_guests', q.foc_guest_count, 'no_shopping', q.is_no_shopping,
  'total', q.total_amount, 'price_per_person', q.price_per_person,
  'single_room_supplement', (SELECT COALESCE(sum(a.single_supplement_total), 0)
                             FROM bbk_travel.v_active_quotation_items a WHERE a.quotation_id = q.id),
  'single_supplement_included', true,
  'valid_until', q.valid_until,
  'itinerary', (SELECT jsonb_agg(jsonb_build_object('day', td.day_number, 'date', q.start_date + td.day_number - 1,
                 'title', td.title, 'description', td.description) ORDER BY td.day_number)
                FROM bbk_travel.tour_day td WHERE td.tour_id = q.tour_id),
  'items', (SELECT jsonb_agg(jsonb_build_object('id', qi.id, 'day', td.day_number, 'name', qi.name, 'description', qi.description,
             'quantity', qi.quantity, 'sale_quantity', qi.sale_quantity, 'occurrences', qi.occurrence_count, 'unit', qi.unit,
             'selling_unit_price', qi.unit_price, 'selling_amount', qi.total_amount,
             'single_rooms', qi.single_room_count, 'single_supplement_amount', qi.single_supplement_total) ORDER BY qi.item_order)
            FROM bbk_travel.v_active_quotation_items qi
            LEFT JOIN bbk_travel.tour_item ti ON ti.id = qi.tour_item_id
            LEFT JOIN bbk_travel.tour_day td ON td.id = ti.tour_day_id WHERE qi.quotation_id = q.id),
  'options', (SELECT jsonb_agg(jsonb_build_object('id', o.quotation_option_id, 'code', o.code, 'name', o.name,
               'selected', o.is_selected, 'total', o.total_amount, 'price_per_person', o.price_per_person,
               'single_supplement', (SELECT COALESCE(sum(qi.single_supplement_total), 0)
                          FROM bbk_travel.quotation_option_item oi JOIN bbk_travel.quotation_item qi ON qi.id = oi.quotation_item_id
                          WHERE oi.quotation_option_id = o.quotation_option_id AND qi.is_applied),
               'items', (SELECT jsonb_agg(jsonb_build_object('id', qi.id, 'day', td.day_number, 'name', qi.name,
                          'description', qi.description, 'quantity', qi.quantity, 'sale_quantity', qi.sale_quantity,
                          'occurrences', qi.occurrence_count, 'unit', qi.unit, 'selling_unit_price', qi.unit_price,
                          'amount', qi.total_amount, 'single_rooms', qi.single_room_count,
                          'single_supplement_amount', qi.single_supplement_total) ORDER BY qi.item_order)
                         FROM bbk_travel.quotation_option_item oi JOIN bbk_travel.quotation_item qi ON qi.id = oi.quotation_item_id
                         LEFT JOIN bbk_travel.tour_item ti ON ti.id = qi.tour_item_id
                         LEFT JOIN bbk_travel.tour_day td ON td.id = ti.tour_day_id
                         WHERE oi.quotation_option_id = o.quotation_option_id AND qi.is_applied)) ORDER BY o.code)
              FROM bbk_travel.v_quotation_option_totals o WHERE o.quotation_id = q.id),
  'pax_tiers', (SELECT jsonb_agg(jsonb_build_object('min', min_paying_guests, 'max', max_paying_guests) ORDER BY min_paying_guests)
                FROM bbk_travel.quotation_pax_tier WHERE quotation_id = q.id),
  'terms', (SELECT jsonb_agg(jsonb_build_object('type', term_type, 'content', content, 'language', language_code) ORDER BY item_order)
            FROM bbk_travel.quotation_term WHERE quotation_id = q.id))
 FROM bbk_travel.quotation q
 JOIN bbk_travel.partner_agent pa ON pa.id = q.partner_agent_id
 JOIN bbk_travel.app_user u ON u.id = q.created_by
 JOIN bbk_travel.tour t ON t.id = q.tour_id
 WHERE q.id = p_id;
$$;

