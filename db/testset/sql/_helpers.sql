-- TESTSET — hàm dùng chung cho các file nạp NCC (20_, 30_, 40_…). scripts/db-testset.mjs tự chạy file này
-- trước mỗi file nạp. Chạy tay bằng psql: cat _helpers.sql 20_accommodation.sql | psql …
-- Hàm nằm trong pg_temp: chỉ sống trong phiên kết nối hiện tại, không để lại gì trong DB.
-- Luồng bảng giá mô phỏng đúng app: price-sheets.service (tạo, gửi duyệt) + approve-sheet.ts (duyệt).
SET search_path = bbk_travel, public;

CREATE TEMP TABLE IF NOT EXISTS ts_item_base (
  service_type TEXT NOT NULL, item_id BIGINT NOT NULL, base NUMERIC NOT NULL,
  vehicle_type_id BIGINT, extra_km NUMERIC, PRIMARY KEY (service_type, item_id)
);
-- Điều kiện riêng của NCC (vd Gala Giáng sinh – Năm mới) ghi nối vào điều kiện từng ô giá khách sạn,
-- để duyệt xong thành service_price.conditions — nguồn "Điều kiện giá" mà AI hỏi tài liệu đọc.
CREATE TEMP TABLE IF NOT EXISTS ts_supplier_terms (supplier_id BIGINT PRIMARY KEY, terms TEXT NOT NULL);

CREATE OR REPLACE FUNCTION pg_temp.ts_uid(p_code TEXT) RETURNS BIGINT LANGUAGE sql AS
$$ SELECT id FROM bbk_travel.app_user WHERE employee_code = p_code $$;

CREATE OR REPLACE FUNCTION pg_temp.ts_as(p_code TEXT) RETURNS VOID LANGUAGE sql AS
$$ SELECT set_config('app.user_id', pg_temp.ts_uid(p_code)::text, true) $$;

-- Link PDF: bản copy ở FE public/testset (xem tools/make-docs.mjs).
CREATE OR REPLACE FUNCTION pg_temp.ts_doc(p_folder TEXT, p_path TEXT) RETURNS TEXT LANGUAGE sql AS
$$ SELECT 'http://localhost:5174/testset/' || p_folder || '/' || p_path $$;

CREATE OR REPLACE FUNCTION pg_temp.ts_round(p_x NUMERIC, p_step NUMERIC) RETURNS NUMERIC LANGUAGE sql AS
$$ SELECT round(p_x / p_step) * p_step $$;

-- Loại bảng giá theo loại NCC (price-sheets.repository#serviceTypeOfCategory).
CREATE OR REPLACE FUNCTION pg_temp.ts_type(p_category TEXT) RETURNS TEXT LANGUAGE sql AS $$
  SELECT CASE p_category WHEN 'ACCOMMODATION' THEN 'hotel' WHEN 'TRANSPORT' THEN 'vehicle'
         WHEN 'DINING' THEN 'restaurant' WHEN 'ATTRACTION' THEN 'attraction' ELSE 'visa' END
$$;

CREATE OR REPLACE FUNCTION pg_temp.ts_supplier(
  p_code TEXT, p_category TEXT, p_company TEXT, p_company_en TEXT, p_company_zh TEXT,
  p_area TEXT, p_address TEXT, p_tax TEXT, p_status TEXT,
  p_contact TEXT, p_position TEXT, p_phone TEXT, p_email TEXT, p_region TEXT DEFAULT NULL
) RETURNS BIGINT LANGUAGE plpgsql AS $$
DECLARE s BIGINT;
BEGIN
  INSERT INTO bbk_travel.supplier (code, name, name_en, chinese_name, service_category, tax_code, address, status,
                                   country_id, administrative_area_id, vehicle_region_id)
  VALUES (p_code, p_company, p_company_en, p_company_zh, p_category, p_tax, p_address, p_status,
          (SELECT id FROM bbk_travel.country WHERE code = 'VN'),
          (SELECT id FROM bbk_travel.administrative_area WHERE code = p_area),
          (SELECT id FROM bbk_travel.vehicle_region WHERE code = p_region))
  RETURNING id INTO s;
  INSERT INTO bbk_travel.supplier_contact (supplier_id, name, position, phone, email, is_primary)
  VALUES (s, p_contact, p_position, p_phone, p_email, TRUE);
  RETURN s;
END $$;

CREATE OR REPLACE FUNCTION pg_temp.ts_contract(
  p_supplier TEXT, p_number TEXT, p_kind TEXT, p_from DATE, p_to DATE, p_doc TEXT,
  p_negotiating BOOLEAN, p_note TEXT, p_staff TEXT
) RETURNS BIGINT LANGUAGE sql AS $$
  INSERT INTO bbk_travel.price_contract (supplier_id, recorded_by, contract_number, valid_from, valid_to,
                                         document_url, kind, negotiating, note)
  VALUES ((SELECT id FROM bbk_travel.supplier WHERE code = p_supplier), pg_temp.ts_uid(p_staff),
          p_number, p_from, p_to, p_doc, p_kind, p_negotiating, p_note)
  RETURNING id
$$;

-- Như contracts.service: phụ lục cùng (HĐ, loại) có version = max+1 và supersede bản chưa bị thay thế.
CREATE OR REPLACE FUNCTION pg_temp.ts_addendum(
  p_contract BIGINT, p_number TEXT, p_kind TEXT, p_from DATE, p_to DATE, p_doc TEXT, p_note TEXT
) RETURNS BIGINT LANGUAGE plpgsql AS $$
DECLARE r BIGINT; v INT;
BEGIN
  SELECT COALESCE(max(version), 0) + 1 INTO v FROM bbk_travel.contract_addendum
   WHERE price_contract_id = p_contract AND kind = p_kind;
  INSERT INTO bbk_travel.contract_addendum (price_contract_id, addendum_number, valid_from, valid_to,
                                            document_url, kind, note, version)
  VALUES (p_contract, p_number, p_from, p_to, p_doc, p_kind, p_note, v)
  RETURNING id INTO r;
  UPDATE bbk_travel.contract_addendum SET superseded_by = r
   WHERE price_contract_id = p_contract AND kind = p_kind AND id <> r AND superseded_by IS NULL;
  RETURN r;
END $$;

-- Tạo bảng giá DRAFT + ô giá cho mọi mục đang bán (× 3 phân khúc, trừ nhà hàng).
-- Giá chung = giá gốc × hệ số mùa; giá offer BBK = giá chung × hệ số phân khúc của từng loại dịch vụ.
-- Tiền tệ như app: nhà hàng USD, còn lại VND (price-sheets.service#create).
CREATE OR REPLACE FUNCTION pg_temp.ts_sheet(
  p_contract BIGINT, p_season TEXT, p_version INT, p_prev BIGINT, p_addendum BIGINT, p_factor NUMERIC,
  p_foc_paid INT, p_foc_free INT, p_doc TEXT, p_at TIMESTAMPTZ, p_staff TEXT
) RETURNS BIGINT LANGUAGE plpgsql AS $$
DECLARE sh BIGINT; sup BIGINT; typ TEXT; cur TEXT; n INT;
BEGIN
  PERFORM pg_temp.ts_as(p_staff);
  SELECT c.supplier_id, pg_temp.ts_type(s.service_category) INTO sup, typ
    FROM bbk_travel.price_contract c JOIN bbk_travel.supplier s ON s.id = c.supplier_id WHERE c.id = p_contract;
  cur := CASE WHEN typ = 'restaurant' THEN 'USD' ELSE 'VND' END;
  INSERT INTO bbk_travel.price_sheet (supplier_id, price_contract_id, season_id, service_type, currency_code,
                                      version, previous_version_id, status, created_by, created_at, updated_at,
                                      document_url, contract_addendum_id)
  VALUES (sup, p_contract, (SELECT id FROM bbk_travel.season WHERE code = p_season), typ, cur,
          p_version, p_prev, 'DRAFT', pg_temp.ts_uid(p_staff), p_at, p_at, p_doc, p_addendum)
  RETURNING id INTO sh;

  IF typ = 'hotel' THEN
    -- Chỉ khách sạn đầu (sắp theo tên) của NCC, như price-sheets.repository#firstHotelId.
    INSERT INTO bbk_travel.price_sheet_cell (price_sheet_id, market_segment_id, room_type_id, common_price,
                offer_price, single_supplement, foc_paid_quantity, foc_free_quantity, note, updated_at)
    SELECT sh, ms.id, rt.id, c.common, pg_temp.ts_round(c.common * seg.k, 10000),
           CASE WHEN rt.max_occupancy <= 2 THEN pg_temp.ts_round(c.common * 0.5, 10000) END,
           p_foc_paid, p_foc_free,
           concat_ws('. ', 'Giá/phòng/đêm, đã gồm ăn sáng, phí phục vụ và VAT',
                     (SELECT t.terms FROM ts_supplier_terms t WHERE t.supplier_id = sup)), p_at
      FROM bbk_travel.room_type rt
      JOIN ts_item_base b ON b.service_type = 'hotel' AND b.item_id = rt.id
      CROSS JOIN LATERAL (SELECT pg_temp.ts_round(b.base * p_factor, 10000) AS common) c
      CROSS JOIN (VALUES ('TW', 0.85), ('CN', 0.88), ('HKMO', 0.90)) AS seg(code, k)
      JOIN bbk_travel.market_segment ms ON ms.code = seg.code
     WHERE rt.is_active AND rt.hotel_id = (SELECT id FROM bbk_travel.hotel WHERE supplier_id = sup ORDER BY name, id LIMIT 1);
  ELSIF typ = 'attraction' THEN
    INSERT INTO bbk_travel.price_sheet_cell (price_sheet_id, market_segment_id, ticket_type_id, common_price,
                offer_price, foc_paid_quantity, foc_free_quantity, note, updated_at)
    SELECT sh, ms.id, t.id, c.common, pg_temp.ts_round(c.common * seg.k, 1000), p_foc_paid, p_foc_free,
           'Giá/khách, đã gồm VAT', p_at
      FROM bbk_travel.ticket_type t JOIN bbk_travel.attraction a ON a.id = t.attraction_id AND a.supplier_id = sup
      JOIN ts_item_base b ON b.service_type = 'attraction' AND b.item_id = t.id
      CROSS JOIN LATERAL (SELECT pg_temp.ts_round(b.base * p_factor, 1000) AS common) c
      CROSS JOIN (VALUES ('TW', 0.90), ('CN', 0.92), ('HKMO', 0.95)) AS seg(code, k)
      JOIN bbk_travel.market_segment ms ON ms.code = seg.code
     WHERE t.is_active;
  ELSIF typ = 'vehicle' THEN
    INSERT INTO bbk_travel.price_sheet_cell (price_sheet_id, market_segment_id, vehicle_route_id, vehicle_type_id,
                common_price, offer_price, extra_km_price, note, updated_at)
    SELECT sh, ms.id, r.id, b.vehicle_type_id, c.common, pg_temp.ts_round(c.common * seg.k, 10000), b.extra_km,
           'Giá/chuyến, đã gồm xăng dầu, cầu đường, lương lái xe; chưa gồm VAT', p_at
      FROM bbk_travel.vehicle_route r
      JOIN ts_item_base b ON b.service_type = 'vehicle' AND b.item_id = r.id
      CROSS JOIN LATERAL (SELECT pg_temp.ts_round(b.base * p_factor, 10000) AS common) c
      CROSS JOIN (VALUES ('TW', 0.93), ('CN', 0.95), ('HKMO', 0.97)) AS seg(code, k)
      JOIN bbk_travel.market_segment ms ON ms.code = seg.code
     WHERE r.is_active AND r.supplier_id = sup;
  ELSE -- restaurant: một suất = một ô, không chia phân khúc, USD/pax
    INSERT INTO bbk_travel.price_sheet_cell (price_sheet_id, market_segment_id, menu_package_id, common_price,
                offer_price, foc_paid_quantity, foc_free_quantity, note, updated_at)
    SELECT sh, NULL, m.id, c.common, pg_temp.ts_round(c.common * 0.90, 0.5), p_foc_paid, p_foc_free,
           'Giá/khách, đã gồm nước trà đá và VAT; chưa gồm đồ uống khác', p_at
      FROM bbk_travel.menu_package m JOIN bbk_travel.restaurant r ON r.id = m.restaurant_id AND r.supplier_id = sup
      JOIN ts_item_base b ON b.service_type = 'restaurant' AND b.item_id = m.id
      CROSS JOIN LATERAL (SELECT pg_temp.ts_round(b.base * p_factor, 0.5) AS common) c
     WHERE m.is_active;
  END IF;
  GET DIAGNOSTICS n = ROW_COUNT;

  INSERT INTO bbk_travel.price_sheet_approval_history (price_sheet_id, action, actor_id, at, cell_count)
  VALUES (sh, CASE WHEN p_version = 1 THEN 'created' ELSE 'new_version' END, pg_temp.ts_uid(p_staff), p_at, n);
  RETURN sh;
END $$;

CREATE OR REPLACE FUNCTION pg_temp.ts_submit(p_sheet BIGINT, p_at TIMESTAMPTZ, p_staff TEXT, p_resubmit BOOLEAN DEFAULT FALSE)
RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.ts_as(p_staff);
  UPDATE bbk_travel.price_sheet SET status = 'PENDING', submitted_by = pg_temp.ts_uid(p_staff),
         submitted_at = p_at, updated_at = p_at
   WHERE id = p_sheet;
  INSERT INTO bbk_travel.price_sheet_approval_history (price_sheet_id, action, actor_id, at)
  VALUES (p_sheet, CASE WHEN p_resubmit THEN 'resubmitted' ELSE 'submitted' END, pg_temp.ts_uid(p_staff), p_at);
END $$;

CREATE OR REPLACE FUNCTION pg_temp.ts_return(p_sheet BIGINT, p_reason TEXT, p_note TEXT, p_at TIMESTAMPTZ, p_manager TEXT)
RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.ts_as(p_manager);
  UPDATE bbk_travel.price_sheet SET status = 'RETURNED', return_reason = p_reason, return_note = p_note,
         return_by = pg_temp.ts_uid(p_manager), return_at = p_at, updated_at = p_at
   WHERE id = p_sheet;
  INSERT INTO bbk_travel.price_sheet_approval_history (price_sheet_id, action, actor_id, at, note, reason)
  VALUES (p_sheet, 'returned', pg_temp.ts_uid(p_manager), p_at, p_note, p_reason);
END $$;

-- approve-sheet.ts#applyApproval: bảng cũ cùng HĐ×mùa → EXPIRED, tắt service_price cũ, sinh giá mới từ ô giá.
CREATE OR REPLACE FUNCTION pg_temp.ts_approve(p_sheet BIGINT, p_at TIMESTAMPTZ, p_manager TEXT, p_note TEXT DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE s RECORD; eff_from DATE; eff_to DATE; o RECORD; ql BIGINT := pg_temp.ts_uid(p_manager);
BEGIN
  PERFORM pg_temp.ts_as(p_manager);
  SELECT p.*, c.valid_from AS c_from, c.valid_to AS c_to, se.start_date, se.end_date INTO s
    FROM bbk_travel.price_sheet p
    JOIN bbk_travel.price_contract c ON c.id = p.price_contract_id
    JOIN bbk_travel.season se ON se.id = p.season_id
   WHERE p.id = p_sheet;
  eff_from := GREATEST(s.c_from, s.start_date);
  eff_to := LEAST(s.c_to, s.end_date);

  FOR o IN SELECT id FROM bbk_travel.price_sheet
            WHERE price_contract_id = s.price_contract_id AND season_id = s.season_id
              AND status = 'APPROVED' AND id <> p_sheet LOOP
    UPDATE bbk_travel.price_sheet SET status = 'EXPIRED', updated_at = p_at WHERE id = o.id;
    INSERT INTO bbk_travel.price_sheet_approval_history (price_sheet_id, action, actor_id, at)
    VALUES (o.id, 'expired', ql, p_at);
  END LOOP;
  UPDATE bbk_travel.service_price SET is_active = FALSE
   WHERE price_contract_id = s.price_contract_id AND season_id = s.season_id AND is_active;

  INSERT INTO bbk_travel.service_price (price_contract_id, season_id, market_segment_id, room_type_id,
              vehicle_route_id, vehicle_type_id, menu_package_id, ticket_type_id, updated_by,
              unit_price, offer_price, currency_code, pricing_unit, single_supplement,
              foc_paid_quantity, foc_free_quantity, extra_km_price, valid_from, valid_to, conditions,
              is_active, updated_at)
  SELECT s.price_contract_id, s.season_id, c.market_segment_id, c.room_type_id,
         c.vehicle_route_id, c.vehicle_type_id, c.menu_package_id, c.ticket_type_id, ql,
         COALESCE(c.common_price, c.offer_price), c.offer_price, s.currency_code,
         CASE s.service_type WHEN 'hotel' THEN 'ROOM' WHEN 'vehicle' THEN 'PACKAGE' ELSE 'PERSON' END,
         c.single_supplement, c.foc_paid_quantity, c.foc_free_quantity, c.extra_km_price,
         eff_from, eff_to, c.note, TRUE, p_at
    FROM bbk_travel.price_sheet_cell c
   WHERE c.price_sheet_id = p_sheet AND COALESCE(c.common_price, c.offer_price) IS NOT NULL;

  UPDATE bbk_travel.price_sheet SET status = 'APPROVED', approved_by = ql, approved_at = p_at,
         effective_from = eff_from, effective_to = eff_to, approval_note = p_note,
         return_reason = NULL, return_note = NULL, return_by = NULL, return_at = NULL, updated_at = p_at
   WHERE id = p_sheet;
  INSERT INTO bbk_travel.price_sheet_approval_history (price_sheet_id, action, actor_id, at, note,
                                                       effective_from, effective_to)
  VALUES (p_sheet, 'approved', ql, p_at, p_note, eff_from, eff_to);
END $$;

-- Giá vé trực tiếp (attraction-prices.service#save): không phân khúc, VND/khách; có thể gắn HĐ + mùa.
CREATE OR REPLACE FUNCTION pg_temp.ts_direct_ticket(
  p_ticket BIGINT, p_price NUMERIC, p_from DATE, p_to DATE, p_conditions TEXT, p_staff TEXT,
  p_contract BIGINT DEFAULT NULL, p_season BIGINT DEFAULT NULL
) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.ts_as(p_staff);
  INSERT INTO bbk_travel.service_price (ticket_type_id, price_contract_id, season_id, unit_price, currency_code,
                                        pricing_unit, valid_from, valid_to, conditions, updated_by, is_active)
  VALUES (p_ticket, p_contract, p_season, p_price, 'VND', 'PERSON', p_from, p_to, p_conditions,
          pg_temp.ts_uid(p_staff), TRUE);
END $$;

-- Gỡ mọi NCC có mã khớp p_like (vd 'TS-NH-%') và dữ liệu gắn với chúng, kể cả hợp đồng / bảng giá / giá
-- team tạo thêm trên UI, tour_item trỏ tới dịch vụ của chúng. Dừng nếu còn báo giá dùng — gỡ báo giá trước.
CREATE OR REPLACE FUNCTION pg_temp.ts_purge(p_like TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE n INT;
BEGIN
  CREATE TEMP TABLE IF NOT EXISTS ts_p_sup (id BIGINT); TRUNCATE ts_p_sup;
  INSERT INTO ts_p_sup SELECT id FROM bbk_travel.supplier WHERE code LIKE p_like;
  IF NOT EXISTS (SELECT 1 FROM ts_p_sup) THEN RAISE NOTICE 'Không có NCC % — bỏ qua', p_like; RETURN; END IF;

  CREATE TEMP TABLE IF NOT EXISTS ts_p_price (id BIGINT); TRUNCATE ts_p_price;
  INSERT INTO ts_p_price
  SELECT p.id FROM bbk_travel.service_price p
   WHERE p.price_contract_id IN (SELECT id FROM bbk_travel.price_contract WHERE supplier_id IN (SELECT id FROM ts_p_sup))
      OR bbk_travel.service_owner(p.room_type_id, p.vehicle_route_id, p.visa_service_id, p.menu_package_id, p.ticket_type_id)
         IN (SELECT id FROM ts_p_sup);
  CREATE TEMP TABLE IF NOT EXISTS ts_p_titem (id BIGINT); TRUNCATE ts_p_titem;
  INSERT INTO ts_p_titem
  SELECT ti.id FROM bbk_travel.tour_item ti
   WHERE ti.service_price_id IN (SELECT id FROM ts_p_price)
      OR bbk_travel.service_owner(ti.room_type_id, ti.vehicle_route_id, ti.visa_service_id, ti.menu_package_id, ti.ticket_type_id)
         IN (SELECT id FROM ts_p_sup);

  SELECT count(*) INTO n FROM bbk_travel.quotation_item
   WHERE service_price_id IN (SELECT id FROM ts_p_price) OR tour_item_id IN (SELECT id FROM ts_p_titem);
  IF n > 0 THEN
    RAISE EXCEPTION 'Còn % dòng báo giá dùng dịch vụ/giá của %, gỡ báo giá trước (bộ báo giá _down hoặc wipe)', n, p_like;
  END IF;

  DELETE FROM bbk_travel.tour_item WHERE id IN (SELECT id FROM ts_p_titem);
  DELETE FROM bbk_travel.partner_service_restriction
   WHERE restaurant_id IN (SELECT id FROM bbk_travel.restaurant WHERE supplier_id IN (SELECT id FROM ts_p_sup));
  DELETE FROM bbk_travel.pricing_rule_condition
   WHERE rule_id IN (SELECT id FROM bbk_travel.pricing_rule WHERE supplier_id IN (SELECT id FROM ts_p_sup));
  DELETE FROM bbk_travel.pricing_rule WHERE supplier_id IN (SELECT id FROM ts_p_sup);
  DELETE FROM bbk_travel.service_price WHERE id IN (SELECT id FROM ts_p_price);
  UPDATE bbk_travel.price_sheet SET previous_version_id = NULL WHERE supplier_id IN (SELECT id FROM ts_p_sup);
  DELETE FROM bbk_travel.price_sheet WHERE supplier_id IN (SELECT id FROM ts_p_sup);     -- ô giá + lịch sử: CASCADE
  UPDATE bbk_travel.contract_addendum SET superseded_by = NULL
   WHERE price_contract_id IN (SELECT id FROM bbk_travel.price_contract WHERE supplier_id IN (SELECT id FROM ts_p_sup));
  DELETE FROM bbk_travel.contract_addendum
   WHERE price_contract_id IN (SELECT id FROM bbk_travel.price_contract WHERE supplier_id IN (SELECT id FROM ts_p_sup));
  DELETE FROM bbk_travel.price_contract WHERE supplier_id IN (SELECT id FROM ts_p_sup);
  DELETE FROM bbk_travel.room_type WHERE hotel_id IN (SELECT id FROM bbk_travel.hotel WHERE supplier_id IN (SELECT id FROM ts_p_sup));
  DELETE FROM bbk_travel.hotel WHERE supplier_id IN (SELECT id FROM ts_p_sup);
  DELETE FROM bbk_travel.menu_package WHERE restaurant_id IN (SELECT id FROM bbk_travel.restaurant WHERE supplier_id IN (SELECT id FROM ts_p_sup));
  DELETE FROM bbk_travel.restaurant WHERE supplier_id IN (SELECT id FROM ts_p_sup);
  DELETE FROM bbk_travel.ticket_type WHERE attraction_id IN (SELECT id FROM bbk_travel.attraction WHERE supplier_id IN (SELECT id FROM ts_p_sup));
  DELETE FROM bbk_travel.attraction WHERE supplier_id IN (SELECT id FROM ts_p_sup);
  DELETE FROM bbk_travel.vehicle_route WHERE supplier_id IN (SELECT id FROM ts_p_sup);
  DELETE FROM bbk_travel.supplier WHERE id IN (SELECT id FROM ts_p_sup);                  -- liên hệ, khảo sát: CASCADE
  RAISE NOTICE 'Đã gỡ NCC %', p_like;
END $$;
