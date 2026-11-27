-- TESTSET 20 — Bộ 1: Lưu trú (7 khách sạn HƯ CẤU, mã TS-KS-01..07). Tên, giá, MST, liên hệ đều bịa.
-- Cần chạy 10_base.sql trước. Chạy lần 2: bỏ qua. Có một nửa: báo lỗi. Gỡ: 20_accommodation_down.sql.
-- Luồng duyệt mô phỏng đúng src/modules/prices/approve-sheet.ts: duyệt → bảng cũ cùng HĐ×mùa EXPIRED,
-- tắt service_price cũ, sinh service_price mới từ ô giá (pricing_unit ROOM, hiệu lực = HĐ ∩ mùa).
-- PDF đi kèm: db/testset/docs/accommodation/<mã NCC>/ (link documentUrl trỏ tới bản copy ở FE public/testset).
BEGIN;
SET LOCAL search_path = bbk_travel, public;
SELECT pg_advisory_xact_lock(20261127, 20);

CREATE TEMP TABLE ts_room_base (room_type_id BIGINT PRIMARY KEY, base NUMERIC NOT NULL) ON COMMIT DROP;

CREATE FUNCTION pg_temp.ts_uid(p_code TEXT) RETURNS BIGINT LANGUAGE sql AS
$$ SELECT id FROM bbk_travel.app_user WHERE employee_code = p_code $$;

CREATE FUNCTION pg_temp.ts_doc(p_path TEXT) RETURNS TEXT LANGUAGE sql AS
$$ SELECT 'http://localhost:5174/testset/accommodation/' || p_path $$;

CREATE FUNCTION pg_temp.ts_round(p_x NUMERIC, p_cur TEXT) RETURNS NUMERIC LANGUAGE sql AS
$$ SELECT CASE WHEN p_cur = 'VND' THEN round(p_x / 10000) * 10000 ELSE round(p_x) END $$;

CREATE FUNCTION pg_temp.ts_as(p_code TEXT) RETURNS VOID LANGUAGE sql AS
$$ SELECT set_config('app.user_id', pg_temp.ts_uid(p_code)::text, true) $$;

CREATE FUNCTION pg_temp.ts_hotel(
  p_code TEXT, p_company TEXT, p_company_en TEXT, p_company_zh TEXT,
  p_hotel TEXT, p_hotel_en TEXT, p_hotel_zh TEXT, p_area TEXT, p_address TEXT,
  p_stars INT, p_tier TEXT, p_tax TEXT, p_status TEXT,
  p_contact TEXT, p_position TEXT, p_phone TEXT, p_email TEXT
) RETURNS BIGINT LANGUAGE plpgsql AS $$
DECLARE s BIGINT; h BIGINT;
BEGIN
  INSERT INTO bbk_travel.supplier (code, name, name_en, chinese_name, service_category, tax_code, address, status,
                                   country_id, administrative_area_id)
  VALUES (p_code, p_company, p_company_en, p_company_zh, 'ACCOMMODATION', p_tax, p_address, p_status,
          (SELECT id FROM bbk_travel.country WHERE code = 'VN'),
          (SELECT id FROM bbk_travel.administrative_area WHERE code = p_area))
  RETURNING id INTO s;
  INSERT INTO bbk_travel.hotel (supplier_id, name, name_en, name_zh, address, star_rating, equivalent_tier)
  VALUES (s, p_hotel, p_hotel_en, p_hotel_zh, p_address, p_stars, p_tier) RETURNING id INTO h;
  INSERT INTO bbk_travel.supplier_contact (supplier_id, name, position, phone, email, is_primary)
  VALUES (s, p_contact, p_position, p_phone, p_email, TRUE);
  RETURN h;
END $$;

CREATE FUNCTION pg_temp.ts_room(
  p_hotel BIGINT, p_name TEXT, p_en TEXT, p_zh TEXT, p_occ INT, p_bed TEXT, p_base NUMERIC,
  p_roh BOOLEAN DEFAULT FALSE, p_active BOOLEAN DEFAULT TRUE
) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE r BIGINT;
BEGIN
  INSERT INTO bbk_travel.room_type (hotel_id, name, name_en, name_zh, max_occupancy, bed_type, is_roh, is_active)
  VALUES (p_hotel, p_name, p_en, p_zh, p_occ, p_bed, p_roh, p_active) RETURNING id INTO r;
  INSERT INTO ts_room_base VALUES (r, p_base);
END $$;

CREATE FUNCTION pg_temp.ts_contract(
  p_supplier TEXT, p_number TEXT, p_kind TEXT, p_from DATE, p_to DATE, p_doc TEXT,
  p_negotiating BOOLEAN DEFAULT FALSE, p_note TEXT DEFAULT NULL
) RETURNS BIGINT LANGUAGE sql AS $$
  INSERT INTO bbk_travel.price_contract (supplier_id, recorded_by, contract_number, valid_from, valid_to,
                                         document_url, kind, negotiating, note)
  VALUES ((SELECT id FROM bbk_travel.supplier WHERE code = p_supplier), pg_temp.ts_uid('NV-LT'),
          p_number, p_from, p_to, pg_temp.ts_doc(p_doc), p_kind, p_negotiating, p_note)
  RETURNING id
$$;

-- Như contracts.service: phụ lục cùng (HĐ, loại) có version = max+1 và supersede bản chưa bị thay thế.
CREATE FUNCTION pg_temp.ts_addendum(
  p_contract BIGINT, p_number TEXT, p_kind TEXT, p_from DATE, p_to DATE, p_doc TEXT, p_note TEXT
) RETURNS BIGINT LANGUAGE plpgsql AS $$
DECLARE r BIGINT; v INT;
BEGIN
  SELECT COALESCE(max(version), 0) + 1 INTO v FROM bbk_travel.contract_addendum
   WHERE price_contract_id = p_contract AND kind = p_kind;
  INSERT INTO bbk_travel.contract_addendum (price_contract_id, addendum_number, valid_from, valid_to,
                                            document_url, kind, note, version)
  VALUES (p_contract, p_number, p_from, p_to, pg_temp.ts_doc(p_doc), p_kind, p_note, v)
  RETURNING id INTO r;
  UPDATE bbk_travel.contract_addendum SET superseded_by = r
   WHERE price_contract_id = p_contract AND kind = p_kind AND id <> r AND superseded_by IS NULL;
  RETURN r;
END $$;

-- Tạo bảng giá DRAFT + ô giá cho mọi hạng phòng đang bán × 3 phân khúc.
-- Giá chung = giá gốc × hệ số mùa; giá offer BBK = giá chung × hệ số phân khúc.
CREATE FUNCTION pg_temp.ts_sheet(
  p_contract BIGINT, p_season TEXT, p_version INT, p_prev BIGINT, p_addendum BIGINT,
  p_factor NUMERIC, p_currency TEXT, p_foc_paid INT, p_foc_free INT, p_doc TEXT, p_at TIMESTAMPTZ
) RETURNS BIGINT LANGUAGE plpgsql AS $$
DECLARE sh BIGINT; sup BIGINT; n INT;
BEGIN
  PERFORM pg_temp.ts_as('NV-LT');
  SELECT supplier_id INTO sup FROM bbk_travel.price_contract WHERE id = p_contract;
  INSERT INTO bbk_travel.price_sheet (supplier_id, price_contract_id, season_id, service_type, currency_code,
                                      version, previous_version_id, status, created_by, created_at, updated_at,
                                      document_url, contract_addendum_id)
  VALUES (sup, p_contract, (SELECT id FROM bbk_travel.season WHERE code = p_season), 'hotel', p_currency,
          p_version, p_prev, 'DRAFT', pg_temp.ts_uid('NV-LT'), p_at, p_at, pg_temp.ts_doc(p_doc), p_addendum)
  RETURNING id INTO sh;

  INSERT INTO bbk_travel.price_sheet_cell (price_sheet_id, market_segment_id, room_type_id, common_price,
                                           offer_price, single_supplement, foc_paid_quantity, foc_free_quantity,
                                           note, updated_at)
  SELECT sh, ms.id, rt.id, c.common, pg_temp.ts_round(c.common * seg.k, p_currency),
         CASE WHEN rt.max_occupancy <= 2 THEN pg_temp.ts_round(c.common * 0.5, p_currency) END,
         p_foc_paid, p_foc_free,
         'Giá/phòng/đêm, đã gồm ăn sáng, phí phục vụ và VAT', p_at
  FROM bbk_travel.room_type rt
  JOIN bbk_travel.hotel h ON h.id = rt.hotel_id AND h.supplier_id = sup
  JOIN ts_room_base b ON b.room_type_id = rt.id
  CROSS JOIN LATERAL (SELECT pg_temp.ts_round(b.base * p_factor, p_currency) AS common) c
  CROSS JOIN (VALUES ('TW', 0.85), ('CN', 0.88), ('HKMO', 0.90)) AS seg(code, k)
  JOIN bbk_travel.market_segment ms ON ms.code = seg.code
  WHERE rt.is_active;
  GET DIAGNOSTICS n = ROW_COUNT;

  INSERT INTO bbk_travel.price_sheet_approval_history (price_sheet_id, action, actor_id, at, cell_count)
  VALUES (sh, CASE WHEN p_version = 1 THEN 'created' ELSE 'new_version' END, pg_temp.ts_uid('NV-LT'), p_at, n);
  RETURN sh;
END $$;

CREATE FUNCTION pg_temp.ts_submit(p_sheet BIGINT, p_at TIMESTAMPTZ, p_resubmit BOOLEAN DEFAULT FALSE)
RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.ts_as('NV-LT');
  UPDATE bbk_travel.price_sheet SET status = 'PENDING', submitted_by = pg_temp.ts_uid('NV-LT'),
         submitted_at = p_at, updated_at = p_at
   WHERE id = p_sheet;
  INSERT INTO bbk_travel.price_sheet_approval_history (price_sheet_id, action, actor_id, at)
  VALUES (p_sheet, CASE WHEN p_resubmit THEN 'resubmitted' ELSE 'submitted' END, pg_temp.ts_uid('NV-LT'), p_at);
END $$;

CREATE FUNCTION pg_temp.ts_return(p_sheet BIGINT, p_reason TEXT, p_note TEXT, p_at TIMESTAMPTZ)
RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.ts_as('QL-LT');
  UPDATE bbk_travel.price_sheet SET status = 'RETURNED', return_reason = p_reason, return_note = p_note,
         return_by = pg_temp.ts_uid('QL-LT'), return_at = p_at, updated_at = p_at
   WHERE id = p_sheet;
  INSERT INTO bbk_travel.price_sheet_approval_history (price_sheet_id, action, actor_id, at, note, reason)
  VALUES (p_sheet, 'returned', pg_temp.ts_uid('QL-LT'), p_at, p_note, p_reason);
END $$;

CREATE FUNCTION pg_temp.ts_approve(p_sheet BIGINT, p_at TIMESTAMPTZ, p_note TEXT DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE s RECORD; eff_from DATE; eff_to DATE; o RECORD; ql BIGINT := pg_temp.ts_uid('QL-LT');
BEGIN
  PERFORM pg_temp.ts_as('QL-LT');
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

  INSERT INTO bbk_travel.service_price (price_contract_id, season_id, market_segment_id, room_type_id, updated_by,
                                        unit_price, offer_price, currency_code, pricing_unit, single_supplement,
                                        foc_paid_quantity, foc_free_quantity, valid_from, valid_to, conditions,
                                        is_active, updated_at)
  SELECT s.price_contract_id, s.season_id, c.market_segment_id, c.room_type_id, ql,
         COALESCE(c.common_price, c.offer_price), c.offer_price, s.currency_code, 'ROOM', c.single_supplement,
         c.foc_paid_quantity, c.foc_free_quantity, eff_from, eff_to, c.note, TRUE, p_at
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

DO $$
DECLARE
  n INT; h BIGINT; c BIGINT; a BIGINT; s1 BIGINT; s2 BIGINT;
BEGIN
  SELECT count(*) INTO n FROM supplier WHERE code LIKE 'TS-KS-%';
  IF n = 7 THEN RAISE NOTICE 'Bộ 1 Lưu trú (TS-KS-*) đã có — bỏ qua'; RETURN; END IF;
  IF n > 0 THEN RAISE EXCEPTION 'TS-KS-* đang có % / 7 NCC (dở dang) — chạy 20_accommodation_down.sql trước', n; END IF;
  IF (SELECT count(*) FROM season WHERE code LIKE 'TS-%') < 5 OR (SELECT count(*) FROM market_segment WHERE code IN ('TW','CN','HKMO')) < 3 THEN
    RAISE EXCEPTION 'Thiếu mùa/phân khúc của testset — chạy 10_base.sql trước';
  END IF;
  IF pg_temp.ts_uid('NV-LT') IS NULL OR pg_temp.ts_uid('QL-LT') IS NULL THEN
    RAISE EXCEPTION 'Thiếu tài khoản dev NV-LT / QL-LT — chạy db/seed trước';
  END IF;
  PERFORM pg_temp.ts_as('NV-LT');

  ---------------------------------------------------------------- TS-KS-01 Biển Ngọc (Đà Nẵng, 4★, HĐ năm)
  h := pg_temp.ts_hotel('TS-KS-01', 'Công ty CP Du lịch Biển Ngọc', 'Bien Ngoc Tourism JSC', '碧玉旅游股份公司',
       'Khách sạn Biển Ngọc', 'Bien Ngoc Hotel', '碧玉酒店', 'DA-NANG', '88 Võ Nguyên Giáp, phường Mỹ An, TP. Đà Nẵng',
       4, 'STANDARD', '0499990001', 'ACTIVE', 'Trần Thị Mỹ Duyên', 'Trưởng phòng kinh doanh', '0905 100 001', 'sales@biengoc.example.com');
  PERFORM pg_temp.ts_room(h, 'Superior', 'Superior', '高级房', 2, 'Double/Twin', 1250000);
  PERFORM pg_temp.ts_room(h, 'Deluxe hướng biển', 'Deluxe Ocean View', '豪华海景房', 2, 'Double/Twin', 1550000);
  PERFORM pg_temp.ts_room(h, 'Junior Suite', 'Junior Suite', '小套房', 2, 'King', 2450000);
  PERFORM pg_temp.ts_room(h, 'Phòng gia đình', 'Family Room', '家庭房', 4, '2 Queen', 2150000);
  c := pg_temp.ts_contract('TS-KS-01', 'HD-TS-KS-01-2027', 'ANNUAL', '2027-01-01', '2027-12-31',
       'TS-KS-01/HD-TS-KS-01-2027.pdf', FALSE, 'Hợp đồng năm 2027, FOC 15+1');
  s1 := pg_temp.ts_sheet(c, 'TS-THAP-27', 1, NULL, NULL, 1.00, 'VND', 15, 1, 'TS-KS-01/BG-TS-KS-01-THAP27-v1.pdf', '2026-10-05 09:00+07');
  PERFORM pg_temp.ts_submit(s1, '2026-10-06 10:00+07');
  PERFORM pg_temp.ts_approve(s1, '2026-10-08 15:30+07', 'Khớp bảng giá NCC gửi ngày 01/10');
  s2 := pg_temp.ts_sheet(c, 'TS-THAP-27', 2, s1, NULL, 1.05, 'VND', 15, 1, 'TS-KS-01/BG-TS-KS-01-THAP27-v2.pdf', '2026-11-20 09:00+07');
  PERFORM pg_temp.ts_submit(s2, '2026-11-21 14:00+07');                       -- v2 PENDING (tăng 5%)
  s1 := pg_temp.ts_sheet(c, 'TS-HE-27', 1, NULL, NULL, 1.20, 'VND', 15, 1, 'TS-KS-01/BG-TS-KS-01-HE27-v1.pdf', '2026-10-05 09:30+07');
  PERFORM pg_temp.ts_submit(s1, '2026-10-06 10:05+07');
  PERFORM pg_temp.ts_approve(s1, '2026-10-09 09:00+07');
  PERFORM pg_temp.ts_sheet(c, 'TS-TET-27', 1, NULL, NULL, 1.35, 'VND', 15, 1, 'TS-KS-01/BG-TS-KS-01-TET27-v1.pdf', '2026-11-25 16:00+07'); -- DRAFT

  ---------------------------------------------------------------- TS-KS-02 Hội An Lantern (Đà Nẵng, 4★, HĐ mùa hè)
  h := pg_temp.ts_hotel('TS-KS-02', 'Công ty TNHH Lồng Đèn Hội An', 'Hoi An Lantern Co., Ltd', '会安灯笼有限公司',
       'Hội An Lantern Riverside', 'Hoi An Lantern Riverside', '会安灯笼河畔酒店', 'DA-NANG', '15 Nguyễn Phúc Chu, phường Hội An, TP. Đà Nẵng',
       4, 'STANDARD', '0499990002', 'ACTIVE', 'Nguyễn Hoài Nam', 'Sales Manager', '0905 100 002', 'booking@hoianlantern.example.com');
  PERFORM pg_temp.ts_room(h, 'Superior hướng vườn', 'Superior Garden View', '高级园景房', 2, 'Double/Twin', 1150000);
  PERFORM pg_temp.ts_room(h, 'Deluxe hướng sông', 'Deluxe River View', '豪华河景房', 2, 'Double/Twin', 1450000);
  PERFORM pg_temp.ts_room(h, 'Phòng gia đình', 'Family Room', '家庭房', 4, '2 Queen', 2050000);
  c := pg_temp.ts_contract('TS-KS-02', 'HD-TS-KS-02-HE2027', 'SEASONAL', '2027-05-01', '2027-08-31',
       'TS-KS-02/HD-TS-KS-02-HE2027.pdf', FALSE, 'Hợp đồng mùa hè 2027, FOC 20+1');
  s1 := pg_temp.ts_sheet(c, 'TS-HE-27', 1, NULL, NULL, 1.20, 'VND', 20, 1, 'TS-KS-02/BG-TS-KS-02-HE27-v1.pdf', '2026-10-12 09:00+07');
  PERFORM pg_temp.ts_submit(s1, '2026-10-12 11:00+07');
  PERFORM pg_temp.ts_approve(s1, '2026-10-13 10:00+07');

  ---------------------------------------------------------------- TS-KS-03 Hạ Long Pearl Bay (Quảng Ninh, 5★ quốc tế, HĐ nguyên tắc + offer, USD)
  h := pg_temp.ts_hotel('TS-KS-03', 'Công ty CP Khách sạn Ngọc Trai Vịnh', 'Pearl Bay Hotels JSC', '珍珠湾酒店股份公司',
       'Hạ Long Pearl Bay Hotel', 'Ha Long Pearl Bay Hotel', '下龙珍珠湾酒店', 'QUANG-NINH', '9 Hạ Long, phường Bãi Cháy, tỉnh Quảng Ninh',
       5, 'INTERNATIONAL', '5799990003', 'ACTIVE', 'Phạm Quang Huy', 'Director of Sales', '0912 100 003', 'dos@pearlbay.example.com');
  PERFORM pg_temp.ts_room(h, 'Phòng ROH (run of house)', 'Run of House', '随机房型', 2, 'Double/Twin', 78, TRUE);
  PERFORM pg_temp.ts_room(h, 'Deluxe hướng vịnh', 'Deluxe Bay View', '豪华海湾景观房', 2, 'Double/Twin', 105);
  PERFORM pg_temp.ts_room(h, 'Executive', 'Executive Room', '行政房', 2, 'King', 145);
  PERFORM pg_temp.ts_room(h, 'Suite', 'Suite', '套房', 2, 'King', 230);
  c := pg_temp.ts_contract('TS-KS-03', 'HD-TS-KS-03-NT2027', 'PRINCIPLE', '2027-01-01', '2027-12-31',
       'TS-KS-03/HD-TS-KS-03-NT2027.pdf', FALSE, 'HĐ nguyên tắc: giá chốt theo từng phụ lục offer');
  a := pg_temp.ts_addendum(c, 'PL-TS-KS-03-OFFER-01', 'OFFER', '2027-01-01', '2027-04-30',
       'TS-KS-03/PL-TS-KS-03-OFFER-01.pdf', 'Offer thấp điểm 01–04/2027');
  s1 := pg_temp.ts_sheet(c, 'TS-THAP-27', 1, NULL, a, 1.00, 'USD', 15, 1, 'TS-KS-03/BG-TS-KS-03-THAP27-v1.pdf', '2026-10-15 09:00+07');
  PERFORM pg_temp.ts_submit(s1, '2026-10-15 15:00+07');
  PERFORM pg_temp.ts_approve(s1, '2026-10-16 09:30+07', 'Theo phụ lục offer 01');
  a := pg_temp.ts_addendum(c, 'PL-TS-KS-03-OFFER-02', 'OFFER', '2027-05-01', '2027-08-31',
       'TS-KS-03/PL-TS-KS-03-OFFER-02.pdf', 'Offer cao điểm hè 2027');
  s1 := pg_temp.ts_sheet(c, 'TS-HE-27', 1, NULL, a, 1.20, 'USD', 15, 1, 'TS-KS-03/BG-TS-KS-03-HE27-v1.pdf', '2026-11-18 09:00+07');
  PERFORM pg_temp.ts_submit(s1, '2026-11-19 10:00+07');                       -- PENDING

  ---------------------------------------------------------------- TS-KS-04 Hanoi Old Quarter Lotus (Hà Nội, 3★)
  h := pg_temp.ts_hotel('TS-KS-04', 'Công ty TNHH Sen Phố Cổ', 'Old Quarter Lotus Co., Ltd', '古街莲花有限公司',
       'Hanoi Old Quarter Lotus Hotel', 'Hanoi Old Quarter Lotus Hotel', '河内古街莲花酒店', 'HA-NOI', '27 Hàng Bè, phường Hoàn Kiếm, TP. Hà Nội',
       3, 'STANDARD', '0199990004', 'ACTIVE', 'Lê Thu Trang', 'Nhân viên đặt phòng', '0983 100 004', 'reservation@oqlotus.example.com');
  PERFORM pg_temp.ts_room(h, 'Standard', 'Standard', '标准房', 2, 'Double/Twin', 750000);
  PERFORM pg_temp.ts_room(h, 'Superior', 'Superior', '高级房', 2, 'Double/Twin', 880000);
  PERFORM pg_temp.ts_room(h, 'Deluxe', 'Deluxe', '豪华房', 2, 'Double/Twin', 1050000);
  PERFORM pg_temp.ts_room(h, 'Phòng ba', 'Triple Room', '三人房', 3, '1 Double + 1 Single', 1200000);
  c := pg_temp.ts_contract('TS-KS-04', 'HD-TS-KS-04-2027', 'ANNUAL', '2027-01-01', '2027-12-31',
       'TS-KS-04/HD-TS-KS-04-2027.pdf', FALSE, 'Hợp đồng năm 2027, không có FOC');
  s1 := pg_temp.ts_sheet(c, 'TS-THAP-27', 1, NULL, NULL, 0.95, 'VND', NULL, NULL, 'TS-KS-04/BG-TS-KS-04-THAP27-v1.pdf', '2026-11-02 09:00+07');
  PERFORM pg_temp.ts_submit(s1, '2026-11-03 10:00+07');
  PERFORM pg_temp.ts_return(s1, 'wrong_price',
          'Giá Deluxe thấp hơn trang 2 hợp đồng (1.050.000đ). Kiểm tra lại toàn bộ cột giá chung.', '2026-11-04 16:00+07');
  s1 := pg_temp.ts_sheet(c, 'TS-HE-27', 1, NULL, NULL, 1.15, 'VND', NULL, NULL, 'TS-KS-04/BG-TS-KS-04-HE27-v1.pdf', '2026-11-02 09:30+07');
  PERFORM pg_temp.ts_submit(s1, '2026-11-03 10:05+07');
  PERFORM pg_temp.ts_approve(s1, '2026-11-04 16:10+07');

  ---------------------------------------------------------------- TS-KS-05 Nha Trang Coral Resort (Khánh Hòa, 5★ địa phương, HĐ năm + phụ lục ưu đãi)
  h := pg_temp.ts_hotel('TS-KS-05', 'Công ty CP Nghỉ dưỡng San Hô', 'Coral Resorts JSC', '珊瑚度假村股份公司',
       'Nha Trang Coral Resort', 'Nha Trang Coral Resort', '芽庄珊瑚度假村', 'KHANH-HOA', '120 Trần Phú, phường Nha Trang, tỉnh Khánh Hòa',
       5, 'LOCAL', '4299990005', 'ACTIVE', 'Võ Minh Khang', 'Giám đốc kinh doanh', '0935 100 005', 'sales@coralresort.example.com');
  PERFORM pg_temp.ts_room(h, 'Phòng ROH (run of house)', 'Run of House', '随机房型', 2, 'Double/Twin', 1700000, TRUE);
  PERFORM pg_temp.ts_room(h, 'Deluxe hướng biển', 'Deluxe Sea View', '豪华海景房', 2, 'Double/Twin', 2300000);
  PERFORM pg_temp.ts_room(h, 'Premier', 'Premier Room', '尊贵房', 2, 'King', 2900000);
  PERFORM pg_temp.ts_room(h, 'Villa gia đình', 'Family Villa', '家庭别墅', 4, '2 King', 4800000);
  PERFORM pg_temp.ts_room(h, 'Bungalow vườn (ngừng bán)', 'Garden Bungalow', '花园平房', 2, 'King', 2100000, FALSE, FALSE);
  c := pg_temp.ts_contract('TS-KS-05', 'HD-TS-KS-05-2627', 'ANNUAL', '2026-10-01', '2027-09-30',
       'TS-KS-05/HD-TS-KS-05-2627.pdf', FALSE, 'Hợp đồng năm 10/2026 – 09/2027, FOC 20+1');
  s1 := pg_temp.ts_sheet(c, 'TS-CUOI-26', 1, NULL, NULL, 1.05, 'VND', 20, 1, 'TS-KS-05/BG-TS-KS-05-CUOI26-v1.pdf', '2026-09-22 09:00+07');
  PERFORM pg_temp.ts_submit(s1, '2026-09-23 09:00+07');
  PERFORM pg_temp.ts_approve(s1, '2026-09-25 10:00+07');
  s2 := pg_temp.ts_sheet(c, 'TS-CUOI-26', 2, s1, NULL, 1.10, 'VND', 20, 1, 'TS-KS-05/BG-TS-KS-05-CUOI26-v2.pdf', '2026-11-05 09:00+07');
  PERFORM pg_temp.ts_submit(s2, '2026-11-06 09:00+07');
  PERFORM pg_temp.ts_approve(s2, '2026-11-10 11:00+07', 'NCC điều chỉnh giá từ 15/11, bản v1 hết hiệu lực'); -- v1 → EXPIRED
  s1 := pg_temp.ts_sheet(c, 'TS-THAP-27', 1, NULL, NULL, 1.00, 'VND', 20, 1, 'TS-KS-05/BG-TS-KS-05-THAP27-v1.pdf', '2026-10-20 09:00+07');
  PERFORM pg_temp.ts_submit(s1, '2026-10-21 09:00+07');
  PERFORM pg_temp.ts_approve(s1, '2026-10-22 09:00+07');
  -- Một giá bị ẩn khỏi kho giá (is_active = false): Premier × HKMO mùa thấp điểm.
  UPDATE service_price sp SET is_active = FALSE
   WHERE sp.price_contract_id = c AND sp.is_active
     AND sp.season_id = (SELECT id FROM season WHERE code = 'TS-THAP-27')
     AND sp.market_segment_id = (SELECT id FROM market_segment WHERE code = 'HKMO')
     AND sp.room_type_id = (SELECT id FROM room_type WHERE hotel_id = h AND name = 'Premier');
  a := pg_temp.ts_addendum(c, 'PL-TS-KS-05-UD-HE27', 'PROMOTION', '2027-05-01', '2027-06-30',
       'TS-KS-05/PL-TS-KS-05-UD-HE27.pdf', 'Ưu đãi đầu hè: giảm 5% so với giá hợp đồng');
  s1 := pg_temp.ts_sheet(c, 'TS-HE-27', 1, NULL, a, 1.14, 'VND', 20, 1, 'TS-KS-05/BG-TS-KS-05-HE27-v1.pdf', '2026-11-24 09:00+07');
  PERFORM pg_temp.ts_submit(s1, '2026-11-24 15:00+07');                       -- PENDING

  ---------------------------------------------------------------- TS-KS-06 Phú Quốc Sunset Villa (An Giang, 5★ cận chuẩn, đang đàm phán, USD)
  h := pg_temp.ts_hotel('TS-KS-06', 'Công ty TNHH Biệt thự Hoàng Hôn', 'Sunset Villa Co., Ltd', '日落别墅有限公司',
       'Phú Quốc Sunset Villa', 'Phu Quoc Sunset Villa', '富国日落别墅', 'AN-GIANG', 'Bãi Trường, đặc khu Phú Quốc, tỉnh An Giang',
       5, 'NEAR_THRESHOLD', '1799990006', 'ACTIVE', 'Đoàn Bảo Ngọc', 'Sales Executive', '0939 100 006', 'sales@sunsetvilla.example.com');
  PERFORM pg_temp.ts_room(h, 'Deluxe', 'Deluxe', '豪华房', 2, 'King', 120);
  PERFORM pg_temp.ts_room(h, 'Pool Villa', 'Pool Villa', '泳池别墅', 2, 'King', 260);
  PERFORM pg_temp.ts_room(h, 'Villa gia đình', 'Family Villa', '家庭别墅', 4, '2 King', 340);
  c := pg_temp.ts_contract('TS-KS-06', 'HD-TS-KS-06-2027', 'ANNUAL', '2027-01-01', '2027-12-31',
       'TS-KS-06/HD-TS-KS-06-2027-du-thao.pdf', TRUE, 'Đang đàm phán giá Pool Villa — chưa ký chính thức');
  PERFORM pg_temp.ts_sheet(c, 'TS-THAP-27', 1, NULL, NULL, 1.00, 'USD', NULL, NULL, 'TS-KS-06/BG-TS-KS-06-THAP27-v1.pdf', '2026-11-26 10:00+07'); -- DRAFT

  ---------------------------------------------------------------- TS-KS-07 Hương Cau Huế (Huế, 3★, NCC ngừng hợp tác)
  h := pg_temp.ts_hotel('TS-KS-07', 'Công ty TNHH Khách sạn Hương Cau', 'Huong Cau Hotel Co., Ltd', '香槟酒店有限公司',
       'Khách sạn Hương Cau Huế', 'Huong Cau Hotel Hue', '顺化香槟酒店', 'HUE', '45 Lê Lợi, phường Thuận Hóa, TP. Huế',
       3, 'STANDARD', '3399990007', 'INACTIVE', 'Hồ Văn Lộc', 'Quản lý', '0914 100 007', 'info@huongcau.example.com');
  PERFORM pg_temp.ts_room(h, 'Standard', 'Standard', '标准房', 2, 'Double/Twin', 650000);
  PERFORM pg_temp.ts_room(h, 'Superior', 'Superior', '高级房', 2, 'Double/Twin', 780000);
  PERFORM pg_temp.ts_room(h, 'Deluxe', 'Deluxe', '豪华房', 2, 'Double/Twin', 920000);
  c := pg_temp.ts_contract('TS-KS-07', 'HD-TS-KS-07-2026', 'ANNUAL', '2026-01-01', '2026-12-31',
       'TS-KS-07/HD-TS-KS-07-2026.pdf', FALSE, 'NCC ngừng hợp tác từ 2027, không gia hạn');
  s1 := pg_temp.ts_sheet(c, 'TS-CUOI-26', 1, NULL, NULL, 1.00, 'VND', 20, 1, 'TS-KS-07/BG-TS-KS-07-CUOI26-v1.pdf', '2026-09-15 09:00+07');
  PERFORM pg_temp.ts_submit(s1, '2026-09-15 14:00+07');
  PERFORM pg_temp.ts_approve(s1, '2026-09-16 09:00+07');
END $$;

COMMIT;
