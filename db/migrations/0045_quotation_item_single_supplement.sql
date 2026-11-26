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

-- Dự toán: vốn phụ thu phòng đơn là một dòng riêng (line_kind SINGLE_SUPPLEMENT) cạnh dòng dịch vụ của khách sạn.
ALTER TABLE bbk_travel.cost_estimate_line
  ADD COLUMN IF NOT EXISTS line_kind VARCHAR(20) NOT NULL DEFAULT 'SERVICE'
    CHECK (line_kind IN ('SERVICE', 'SINGLE_SUPPLEMENT'));
ALTER TABLE bbk_travel.cost_estimate_line
  DROP CONSTRAINT IF EXISTS cost_estimate_line_cost_estimate_id_quotation_item_id_key;
ALTER TABLE bbk_travel.cost_estimate_line
  ADD CONSTRAINT cost_estimate_line_estimate_item_kind_key UNIQUE (cost_estimate_id, quotation_item_id, line_kind);
COMMENT ON COLUMN bbk_travel.cost_estimate_line.line_kind IS
  'SERVICE: vốn dịch vụ của dòng báo giá; SINGLE_SUPPLEMENT: vốn phụ thu phòng đơn của dòng lưu trú (0045).';

CREATE OR REPLACE FUNCTION bbk_travel.check_estimate_source() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE e bbk_travel.cost_estimate%ROWTYPE; qi bbk_travel.quotation_item%ROWTYPE;
BEGIN
 SELECT * INTO STRICT e FROM bbk_travel.cost_estimate WHERE id = NEW.cost_estimate_id;
 SELECT * INTO STRICT qi FROM bbk_travel.quotation_item WHERE id = NEW.quotation_item_id;
 IF qi.quotation_id <> e.quotation_id OR NEW.currency_code <> e.currency_code THEN
  RAISE EXCEPTION 'Dòng dự toán khác báo giá/tiền tệ nguồn'; END IF;
 IF NOT EXISTS (SELECT 1 FROM bbk_travel.estimate_category WHERE id = NEW.estimate_category_id AND entry_type = 'COST') THEN
  RAISE EXCEPTION 'Dòng dự toán phải thuộc nhóm COST'; END IF;
 IF NOT EXISTS (SELECT 1 FROM bbk_travel.v_active_quotation_items WHERE id = qi.id) THEN
  RAISE EXCEPTION 'Dòng dự toán nằm ngoài phương án đang chọn'; END IF;
 IF NEW.line_kind = 'SINGLE_SUPPLEMENT' THEN
  IF qi.single_room_count <= 0 OR NEW.quantity <> qi.single_room_count OR NEW.occurrence_count <> qi.occurrence_count
     OR NEW.unit_price <> qi.single_supplement_cost THEN
   RAISE EXCEPTION 'Dòng phụ thu phòng đơn của dự toán phải giữ nguyên số phòng đơn và giá vốn phụ thu của báo giá'; END IF;
 ELSIF NEW.quantity <> qi.cost_quantity OR NEW.occurrence_count <> qi.occurrence_count
    OR NEW.unit_price <> qi.cost_unit_price OR NEW.unit <> qi.unit THEN
  RAISE EXCEPTION 'Dòng dự toán phải giữ nguyên giá vốn của báo giá'; END IF;
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION bbk_travel.generate_cost_estimate(p_quote BIGINT, p_number VARCHAR, p_version INTEGER DEFAULT 1)
RETURNS BIGINT LANGUAGE plpgsql AS $$
DECLARE q bbk_travel.quotation%ROWTYPE; eid BIGINT; oid BIGINT;
BEGIN
 SELECT * INTO STRICT q FROM bbk_travel.quotation WHERE id = p_quote FOR UPDATE;
 PERFORM bbk_travel.validate_quotation(p_quote);
 SELECT id INTO oid FROM bbk_travel.quotation_option WHERE quotation_id = p_quote AND is_selected;
 INSERT INTO bbk_travel.cost_estimate(quotation_id, quotation_option_id, estimate_number, version_number,
  paying_guest_count, foc_guest_count, currency_code, exchange_rate_base_currency, exchange_rate)
 VALUES (q.id, oid, p_number, p_version, q.paying_guest_count, q.foc_guest_count, q.currency_code,
  q.exchange_rate_base_currency, q.exchange_rate)
 RETURNING id INTO eid;
 INSERT INTO bbk_travel.cost_estimate_line(cost_estimate_id, quotation_item_id, estimate_category_id,
  description, quantity, occurrence_count, unit, unit_price, currency_code)
 SELECT eid, qi.id, ec.id, qi.name, qi.cost_quantity, qi.occurrence_count, qi.unit, qi.cost_unit_price, qi.currency_code
 FROM bbk_travel.v_active_quotation_items qi
 LEFT JOIN bbk_travel.tour_item ti ON ti.id = qi.tour_item_id
 JOIN bbk_travel.estimate_category ec ON ec.code = COALESCE(ti.service_category, 'OTHER') AND ec.entry_type = 'COST'
 WHERE qi.quotation_id = p_quote;
 -- 0045: vốn phụ thu phòng đơn của dòng lưu trú, cùng nhóm chi phí với khách sạn.
 INSERT INTO bbk_travel.cost_estimate_line(cost_estimate_id, quotation_item_id, estimate_category_id,
  description, quantity, occurrence_count, unit, unit_price, currency_code, line_kind)
 SELECT eid, qi.id, ec.id, qi.name || ' · Phụ thu phòng đơn', qi.single_room_count, qi.occurrence_count,
  'Phòng đơn', qi.single_supplement_cost, qi.currency_code, 'SINGLE_SUPPLEMENT'
 FROM bbk_travel.v_active_quotation_items qi
 LEFT JOIN bbk_travel.tour_item ti ON ti.id = qi.tour_item_id
 JOIN bbk_travel.estimate_category ec ON ec.code = COALESCE(ti.service_category, 'OTHER') AND ec.entry_type = 'COST'
 WHERE qi.quotation_id = p_quote AND qi.single_room_count > 0 AND qi.single_supplement_cost > 0;
 IF (SELECT count(*) FROM bbk_travel.cost_estimate_line WHERE cost_estimate_id = eid)
    <> (SELECT count(*) + count(*) FILTER (WHERE single_room_count > 0 AND single_supplement_cost > 0)
        FROM bbk_travel.v_active_quotation_items WHERE quotation_id = p_quote) THEN
  RAISE EXCEPTION 'Thiếu nhóm chi phí (estimate_category) cho một dịch vụ'; END IF;
 RETURN eid;
END $$;

-- Bản gửi khách: thêm phụ thu phòng đơn từng dòng, tổng phụ thu từng phương án và cờ đã gồm trong giá.
-- single_room_supplement = tổng phụ thu các dòng đang áp dụng (khớp tổng, kể cả bản xem trước khi chưa gửi).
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

-- Down Migration
SET LOCAL search_path = bbk_travel, public;

-- Lùi khi đã có phụ thu theo dòng sẽ làm tổng đã lưu/đã gửi lệch công thức cũ (check_quotation_totals chặn
-- mọi thao tác sau đó) và mất dữ liệu phụ thu: không lùi, phải xử lý dữ liệu trước.
DO $$
BEGIN
 IF EXISTS (SELECT 1 FROM bbk_travel.quotation_item WHERE single_room_count > 0)
    OR EXISTS (SELECT 1 FROM bbk_travel.cost_estimate_line WHERE line_kind = 'SINGLE_SUPPLEMENT') THEN
  RAISE EXCEPTION 'Không lùi được 0045: đã có dòng báo giá có phòng đơn hoặc dự toán có dòng phụ thu phòng đơn';
 END IF;
END $$;

-- Khôi phục bản 0001 của ba hàm trước khi bỏ cột line_kind.
CREATE OR REPLACE FUNCTION bbk_travel.check_estimate_source() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE e bbk_travel.cost_estimate%ROWTYPE; qi bbk_travel.quotation_item%ROWTYPE;
BEGIN
 SELECT * INTO STRICT e FROM bbk_travel.cost_estimate WHERE id = NEW.cost_estimate_id;
 SELECT * INTO STRICT qi FROM bbk_travel.quotation_item WHERE id = NEW.quotation_item_id;
 IF qi.quotation_id <> e.quotation_id OR NEW.currency_code <> e.currency_code THEN
  RAISE EXCEPTION 'Dòng dự toán khác báo giá/tiền tệ nguồn'; END IF;
 IF NOT EXISTS (SELECT 1 FROM bbk_travel.estimate_category WHERE id = NEW.estimate_category_id AND entry_type = 'COST') THEN
  RAISE EXCEPTION 'Dòng dự toán phải thuộc nhóm COST'; END IF;
 IF NOT EXISTS (SELECT 1 FROM bbk_travel.v_active_quotation_items WHERE id = qi.id) THEN
  RAISE EXCEPTION 'Dòng dự toán nằm ngoài phương án đang chọn'; END IF;
 IF NEW.quantity <> qi.cost_quantity OR NEW.occurrence_count <> qi.occurrence_count
    OR NEW.unit_price <> qi.cost_unit_price OR NEW.unit <> qi.unit THEN
  RAISE EXCEPTION 'Dòng dự toán phải giữ nguyên giá vốn của báo giá'; END IF;
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION bbk_travel.generate_cost_estimate(p_quote BIGINT, p_number VARCHAR, p_version INTEGER DEFAULT 1)
RETURNS BIGINT LANGUAGE plpgsql AS $$
DECLARE q bbk_travel.quotation%ROWTYPE; eid BIGINT; oid BIGINT;
BEGIN
 SELECT * INTO STRICT q FROM bbk_travel.quotation WHERE id = p_quote FOR UPDATE;
 PERFORM bbk_travel.validate_quotation(p_quote);
 SELECT id INTO oid FROM bbk_travel.quotation_option WHERE quotation_id = p_quote AND is_selected;
 INSERT INTO bbk_travel.cost_estimate(quotation_id, quotation_option_id, estimate_number, version_number,
  paying_guest_count, foc_guest_count, currency_code, exchange_rate_base_currency, exchange_rate)
 VALUES (q.id, oid, p_number, p_version, q.paying_guest_count, q.foc_guest_count, q.currency_code,
  q.exchange_rate_base_currency, q.exchange_rate)
 RETURNING id INTO eid;
 INSERT INTO bbk_travel.cost_estimate_line(cost_estimate_id, quotation_item_id, estimate_category_id,
  description, quantity, occurrence_count, unit, unit_price, currency_code)
 SELECT eid, qi.id, ec.id, qi.name, qi.cost_quantity, qi.occurrence_count, qi.unit, qi.cost_unit_price, qi.currency_code
 FROM bbk_travel.v_active_quotation_items qi
 LEFT JOIN bbk_travel.tour_item ti ON ti.id = qi.tour_item_id
 JOIN bbk_travel.estimate_category ec ON ec.code = COALESCE(ti.service_category, 'OTHER') AND ec.entry_type = 'COST'
 WHERE qi.quotation_id = p_quote;
 IF (SELECT count(*) FROM bbk_travel.cost_estimate_line WHERE cost_estimate_id = eid)
    <> (SELECT count(*) FROM bbk_travel.v_active_quotation_items WHERE quotation_id = p_quote) THEN
  RAISE EXCEPTION 'Thiếu nhóm chi phí (estimate_category) cho một dịch vụ'; END IF;
 RETURN eid;
END $$;

CREATE OR REPLACE FUNCTION bbk_travel.snapshot_quotation(p_id BIGINT) RETURNS JSONB LANGUAGE sql STABLE AS $$
 SELECT jsonb_build_object(
  'quotation_number', q.quotation_number, 'version', q.version_number, 'partner', pa.name,
  'seller', concat_ws(' ', u.last_name, u.middle_name, u.first_name),
  'tour_name', t.name, 'start_date', q.start_date, 'end_date', q.end_date, 'currency', q.currency_code,
  'paying_guests', q.paying_guest_count, 'foc_guests', q.foc_guest_count, 'no_shopping', q.is_no_shopping,
  'total', q.total_amount, 'price_per_person', q.price_per_person, 'single_room_supplement', q.single_room_supplement,
  'valid_until', q.valid_until,
  'itinerary', (SELECT jsonb_agg(jsonb_build_object('day', td.day_number, 'date', q.start_date + td.day_number - 1,
                 'title', td.title, 'description', td.description) ORDER BY td.day_number)
                FROM bbk_travel.tour_day td WHERE td.tour_id = q.tour_id),
  'items', (SELECT jsonb_agg(jsonb_build_object('id', qi.id, 'day', td.day_number, 'name', qi.name, 'description', qi.description,
             'quantity', qi.quantity, 'sale_quantity', qi.sale_quantity, 'occurrences', qi.occurrence_count, 'unit', qi.unit,
             'selling_unit_price', qi.unit_price, 'selling_amount', qi.total_amount) ORDER BY qi.item_order)
            FROM bbk_travel.v_active_quotation_items qi
            LEFT JOIN bbk_travel.tour_item ti ON ti.id = qi.tour_item_id
            LEFT JOIN bbk_travel.tour_day td ON td.id = ti.tour_day_id WHERE qi.quotation_id = q.id),
  'options', (SELECT jsonb_agg(jsonb_build_object('id', o.quotation_option_id, 'code', o.code, 'name', o.name,
               'selected', o.is_selected, 'total', o.total_amount, 'price_per_person', o.price_per_person,
               'items', (SELECT jsonb_agg(jsonb_build_object('id', qi.id, 'day', td.day_number, 'name', qi.name,
                          'description', qi.description, 'quantity', qi.quantity, 'sale_quantity', qi.sale_quantity,
                          'occurrences', qi.occurrence_count, 'unit', qi.unit, 'selling_unit_price', qi.unit_price,
                          'amount', qi.total_amount) ORDER BY qi.item_order)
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

ALTER TABLE bbk_travel.cost_estimate_line DROP CONSTRAINT IF EXISTS cost_estimate_line_estimate_item_kind_key;
ALTER TABLE bbk_travel.cost_estimate_line DROP COLUMN IF EXISTS line_kind;
ALTER TABLE bbk_travel.cost_estimate_line
  ADD CONSTRAINT cost_estimate_line_cost_estimate_id_quotation_item_id_key UNIQUE (cost_estimate_id, quotation_item_id);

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
