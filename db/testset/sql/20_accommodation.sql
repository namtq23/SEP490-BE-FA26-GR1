-- TESTSET 20 — Bộ 1: Lưu trú (7 khách sạn HƯ CẤU, mã TS-KS-01..07). Tên, giá, MST, liên hệ đều bịa.
-- Cần chạy 10_base.sql trước. Chạy lần 2: bỏ qua. Có một nửa: báo lỗi. Gỡ: 20_accommodation_down.sql.
-- Dùng hàm chung trong _helpers.sql (scripts/db-testset.mjs tự nạp trước). Giá khách sạn luôn VND như app.
-- PDF đi kèm: db/testset/docs/accommodation/<mã NCC>/ (link documentUrl trỏ tới bản copy ở FE public/testset).
BEGIN;
SET LOCAL search_path = bbk_travel, public;
SELECT pg_advisory_xact_lock(20261127, 20);

-- Khách sạn: NCC + 1 khách sạn (FE coi NCC lưu trú = 1 khách sạn).
CREATE OR REPLACE FUNCTION pg_temp.ts_hotel(
  p_code TEXT, p_company TEXT, p_company_en TEXT, p_company_zh TEXT,
  p_hotel TEXT, p_hotel_en TEXT, p_hotel_zh TEXT, p_area TEXT, p_address TEXT,
  p_stars INT, p_tier TEXT, p_tax TEXT, p_status TEXT,
  p_contact TEXT, p_position TEXT, p_phone TEXT, p_email TEXT
) RETURNS BIGINT LANGUAGE plpgsql AS $f$
DECLARE s BIGINT; h BIGINT;
BEGIN
  s := pg_temp.ts_supplier(p_code, 'ACCOMMODATION', p_company, p_company_en, p_company_zh, p_area, p_address,
                           p_tax, p_status, p_contact, p_position, p_phone, p_email);
  INSERT INTO bbk_travel.hotel (supplier_id, name, name_en, name_zh, address, star_rating, equivalent_tier)
  VALUES (s, p_hotel, p_hotel_en, p_hotel_zh, p_address, p_stars, p_tier) RETURNING id INTO h;
  RETURN h;
END $f$;

CREATE OR REPLACE FUNCTION pg_temp.ts_room(
  p_hotel BIGINT, p_name TEXT, p_en TEXT, p_zh TEXT, p_occ INT, p_bed TEXT, p_base NUMERIC,
  p_roh BOOLEAN DEFAULT FALSE, p_active BOOLEAN DEFAULT TRUE
) RETURNS VOID LANGUAGE plpgsql AS $f$
DECLARE r BIGINT;
BEGIN
  INSERT INTO bbk_travel.room_type (hotel_id, name, name_en, name_zh, max_occupancy, bed_type, is_roh, is_active)
  VALUES (p_hotel, p_name, p_en, p_zh, p_occ, p_bed, p_roh, p_active) RETURNING id INTO r;
  INSERT INTO ts_item_base (service_type, item_id, base) VALUES ('hotel', r, p_base);
END $f$;

-- Điều kiện dịp Giáng sinh – Năm mới của NCC (khách sạn h) → nối vào điều kiện mọi ô giá (ts_sheet).
CREATE OR REPLACE FUNCTION pg_temp.ts_terms(p_hotel BIGINT, p_terms TEXT) RETURNS VOID LANGUAGE sql AS $f$
  INSERT INTO ts_supplier_terms (supplier_id, terms) SELECT supplier_id, p_terms FROM bbk_travel.hotel WHERE id = p_hotel
  ON CONFLICT (supplier_id) DO UPDATE SET terms = EXCLUDED.terms
$f$;

-- Viết tắt cho Lưu trú: nhân viên NV-LT, người duyệt QL-LT, PDF ở docs/accommodation.
CREATE OR REPLACE FUNCTION pg_temp.d(p TEXT) RETURNS TEXT LANGUAGE sql AS $f$ SELECT pg_temp.ts_doc('accommodation', p) $f$;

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
  IF to_regproc('pg_temp.ts_sheet') IS NULL THEN RAISE EXCEPTION 'Chưa nạp _helpers.sql — chạy qua node scripts/db-testset.mjs'; END IF;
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
  PERFORM pg_temp.ts_terms(h, 'Dịp Giáng sinh – Năm mới: đêm 24/12 và 31/12 bắt buộc Gala dinner, 1.200.000 VND/người lớn, trẻ em 6–11 tuổi 600.000 VND, dưới 6 tuổi miễn phí; thu kèm tiền phòng, không hoàn nếu khách không dự');
  c := pg_temp.ts_contract('TS-KS-01', 'HD-TS-KS-01-2027', 'ANNUAL', '2027-01-01', '2027-12-31',
       pg_temp.d('TS-KS-01/HD-TS-KS-01-2027.pdf'), FALSE, 'Hợp đồng năm 2027, FOC 15+1', 'NV-LT');
  s1 := pg_temp.ts_sheet(c, 'TS-THAP-27', 1, NULL, NULL, 1.00, 15, 1, pg_temp.d('TS-KS-01/BG-TS-KS-01-THAP27-v1.pdf'), '2026-10-05 09:00+07', 'NV-LT');
  PERFORM pg_temp.ts_submit(s1, '2026-10-06 10:00+07', 'NV-LT');
  PERFORM pg_temp.ts_approve(s1, '2026-10-08 15:30+07', 'QL-LT', 'Khớp bảng giá NCC gửi ngày 01/10');
  s2 := pg_temp.ts_sheet(c, 'TS-THAP-27', 2, s1, NULL, 1.05, 15, 1, pg_temp.d('TS-KS-01/BG-TS-KS-01-THAP27-v2.pdf'), '2026-11-20 09:00+07', 'NV-LT');
  PERFORM pg_temp.ts_submit(s2, '2026-11-21 14:00+07', 'NV-LT');                       -- v2 PENDING (tăng 5%)
  s1 := pg_temp.ts_sheet(c, 'TS-HE-27', 1, NULL, NULL, 1.20, 15, 1, pg_temp.d('TS-KS-01/BG-TS-KS-01-HE27-v1.pdf'), '2026-10-05 09:30+07', 'NV-LT');
  PERFORM pg_temp.ts_submit(s1, '2026-10-06 10:05+07', 'NV-LT');
  PERFORM pg_temp.ts_approve(s1, '2026-10-09 09:00+07', 'QL-LT');
  PERFORM pg_temp.ts_sheet(c, 'TS-TET-27', 1, NULL, NULL, 1.35, 15, 1, pg_temp.d('TS-KS-01/BG-TS-KS-01-TET27-v1.pdf'), '2026-11-25 16:00+07', 'NV-LT'); -- DRAFT

  ---------------------------------------------------------------- TS-KS-02 Hội An Lantern (Đà Nẵng, 4★, HĐ mùa hè)
  h := pg_temp.ts_hotel('TS-KS-02', 'Công ty TNHH Lồng Đèn Hội An', 'Hoi An Lantern Co., Ltd', '会安灯笼有限公司',
       'Hội An Lantern Riverside', 'Hoi An Lantern Riverside', '会安灯笼河畔酒店', 'DA-NANG', '15 Nguyễn Phúc Chu, phường Hội An, TP. Đà Nẵng',
       4, 'STANDARD', '0499990002', 'ACTIVE', 'Nguyễn Hoài Nam', 'Sales Manager', '0905 100 002', 'booking@hoianlantern.example.com');
  PERFORM pg_temp.ts_room(h, 'Superior hướng vườn', 'Superior Garden View', '高级园景房', 2, 'Double/Twin', 1150000);
  PERFORM pg_temp.ts_room(h, 'Deluxe hướng sông', 'Deluxe River View', '豪华河景房', 2, 'Double/Twin', 1450000);
  PERFORM pg_temp.ts_room(h, 'Phòng gia đình', 'Family Room', '家庭房', 4, '2 Queen', 2050000);
  c := pg_temp.ts_contract('TS-KS-02', 'HD-TS-KS-02-HE2027', 'SEASONAL', '2027-05-01', '2027-08-31',
       pg_temp.d('TS-KS-02/HD-TS-KS-02-HE2027.pdf'), FALSE, 'Hợp đồng mùa hè 2027, FOC 20+1', 'NV-LT');
  s1 := pg_temp.ts_sheet(c, 'TS-HE-27', 1, NULL, NULL, 1.20, 20, 1, pg_temp.d('TS-KS-02/BG-TS-KS-02-HE27-v1.pdf'), '2026-10-12 09:00+07', 'NV-LT');
  PERFORM pg_temp.ts_submit(s1, '2026-10-12 11:00+07', 'NV-LT');
  PERFORM pg_temp.ts_approve(s1, '2026-10-13 10:00+07', 'QL-LT');

  ---------------------------------------------------------------- TS-KS-03 Hạ Long Pearl Bay (Quảng Ninh, 5★ quốc tế, HĐ nguyên tắc + offer)
  h := pg_temp.ts_hotel('TS-KS-03', 'Công ty CP Khách sạn Ngọc Trai Vịnh', 'Pearl Bay Hotels JSC', '珍珠湾酒店股份公司',
       'Hạ Long Pearl Bay Hotel', 'Ha Long Pearl Bay Hotel', '下龙珍珠湾酒店', 'QUANG-NINH', '9 Hạ Long, phường Bãi Cháy, tỉnh Quảng Ninh',
       5, 'INTERNATIONAL', '5799990003', 'ACTIVE', 'Phạm Quang Huy', 'Director of Sales', '0912 100 003', 'dos@pearlbay.example.com');
  PERFORM pg_temp.ts_room(h, 'Phòng ROH (run of house)', 'Run of House', '随机房型', 2, 'Double/Twin', 2030000, TRUE);
  PERFORM pg_temp.ts_room(h, 'Deluxe hướng vịnh', 'Deluxe Bay View', '豪华海湾景观房', 2, 'Double/Twin', 2730000);
  PERFORM pg_temp.ts_room(h, 'Executive', 'Executive Room', '行政房', 2, 'King', 3770000);
  PERFORM pg_temp.ts_room(h, 'Suite', 'Suite', '套房', 2, 'King', 5980000);
  PERFORM pg_temp.ts_terms(h, 'Dịp Giáng sinh – Năm mới: bắt buộc Gala dinner đêm 24/12 giá 2.500.000 VND/người lớn và đêm 31/12 giá 3.000.000 VND/người lớn; trẻ em 6–11 tuổi tính 50%, dưới 6 tuổi miễn phí');
  c := pg_temp.ts_contract('TS-KS-03', 'HD-TS-KS-03-NT2027', 'PRINCIPLE', '2027-01-01', '2027-12-31',
       pg_temp.d('TS-KS-03/HD-TS-KS-03-NT2027.pdf'), FALSE, 'HĐ nguyên tắc: giá chốt theo từng phụ lục offer', 'NV-LT');
  a := pg_temp.ts_addendum(c, 'PL-TS-KS-03-OFFER-01', 'OFFER', '2027-01-01', '2027-04-30',
       pg_temp.d('TS-KS-03/PL-TS-KS-03-OFFER-01.pdf'), 'Offer thấp điểm 01–04/2027');
  s1 := pg_temp.ts_sheet(c, 'TS-THAP-27', 1, NULL, a, 1.00, 15, 1, pg_temp.d('TS-KS-03/BG-TS-KS-03-THAP27-v1.pdf'), '2026-10-15 09:00+07', 'NV-LT');
  PERFORM pg_temp.ts_submit(s1, '2026-10-15 15:00+07', 'NV-LT');
  PERFORM pg_temp.ts_approve(s1, '2026-10-16 09:30+07', 'QL-LT', 'Theo phụ lục offer 01');
  a := pg_temp.ts_addendum(c, 'PL-TS-KS-03-OFFER-02', 'OFFER', '2027-05-01', '2027-08-31',
       pg_temp.d('TS-KS-03/PL-TS-KS-03-OFFER-02.pdf'), 'Offer cao điểm hè 2027');
  s1 := pg_temp.ts_sheet(c, 'TS-HE-27', 1, NULL, a, 1.20, 15, 1, pg_temp.d('TS-KS-03/BG-TS-KS-03-HE27-v1.pdf'), '2026-11-18 09:00+07', 'NV-LT');
  PERFORM pg_temp.ts_submit(s1, '2026-11-19 10:00+07', 'NV-LT');                       -- PENDING

  ---------------------------------------------------------------- TS-KS-04 Hanoi Old Quarter Lotus (Hà Nội, 3★)
  h := pg_temp.ts_hotel('TS-KS-04', 'Công ty TNHH Sen Phố Cổ', 'Old Quarter Lotus Co., Ltd', '古街莲花有限公司',
       'Hanoi Old Quarter Lotus Hotel', 'Hanoi Old Quarter Lotus Hotel', '河内古街莲花酒店', 'HA-NOI', '27 Hàng Bè, phường Hoàn Kiếm, TP. Hà Nội',
       3, 'STANDARD', '0199990004', 'ACTIVE', 'Lê Thu Trang', 'Nhân viên đặt phòng', '0983 100 004', 'reservation@oqlotus.example.com');
  PERFORM pg_temp.ts_room(h, 'Standard', 'Standard', '标准房', 2, 'Double/Twin', 750000);
  PERFORM pg_temp.ts_room(h, 'Superior', 'Superior', '高级房', 2, 'Double/Twin', 880000);
  PERFORM pg_temp.ts_room(h, 'Deluxe', 'Deluxe', '豪华房', 2, 'Double/Twin', 1050000);
  PERFORM pg_temp.ts_room(h, 'Phòng ba', 'Triple Room', '三人房', 3, '1 Double + 1 Single', 1200000);
  PERFORM pg_temp.ts_terms(h, 'Dịp Giáng sinh – Năm mới: không có Gala dinner hay phụ thu bắt buộc đêm 24/12 và 31/12; giá phòng giữ nguyên theo bảng giá');
  c := pg_temp.ts_contract('TS-KS-04', 'HD-TS-KS-04-2027', 'ANNUAL', '2027-01-01', '2027-12-31',
       pg_temp.d('TS-KS-04/HD-TS-KS-04-2027.pdf'), FALSE, 'Hợp đồng năm 2027, không có FOC', 'NV-LT');
  s1 := pg_temp.ts_sheet(c, 'TS-THAP-27', 1, NULL, NULL, 1.00, NULL, NULL, pg_temp.d('TS-KS-04/BG-TS-KS-04-THAP27-v1.pdf'), '2026-10-02 09:00+07', 'NV-LT');
  PERFORM pg_temp.ts_submit(s1, '2026-10-03 10:00+07', 'NV-LT');
  PERFORM pg_temp.ts_approve(s1, '2026-10-04 16:10+07', 'QL-LT');
  -- Lỗi cố ý: nhập thấp hơn bảng giá NCC 5% (1,15 × 0,95). PDF giữ giá đúng.
  s1 := pg_temp.ts_sheet(c, 'TS-HE-27', 1, NULL, NULL, 1.0925, NULL, NULL, pg_temp.d('TS-KS-04/BG-TS-KS-04-HE27-v1.pdf'), '2026-11-02 09:30+07', 'NV-LT');
  PERFORM pg_temp.ts_submit(s1, '2026-11-03 10:05+07', 'NV-LT');
  PERFORM pg_temp.ts_return(s1, 'wrong_price',
          'Giá Deluxe thấp hơn bảng giá hè NCC gửi (1.210.000đ). Kiểm tra lại toàn bộ cột giá chung.', '2026-11-04 16:00+07', 'QL-LT');

  ---------------------------------------------------------------- TS-KS-05 Nha Trang Coral Resort (Khánh Hòa, 5★ địa phương, HĐ năm + phụ lục ưu đãi)
  h := pg_temp.ts_hotel('TS-KS-05', 'Công ty CP Nghỉ dưỡng San Hô', 'Coral Resorts JSC', '珊瑚度假村股份公司',
       'Nha Trang Coral Resort', 'Nha Trang Coral Resort', '芽庄珊瑚度假村', 'KHANH-HOA', '120 Trần Phú, phường Nha Trang, tỉnh Khánh Hòa',
       5, 'LOCAL', '4299990005', 'ACTIVE', 'Võ Minh Khang', 'Giám đốc kinh doanh', '0935 100 005', 'sales@coralresort.example.com');
  PERFORM pg_temp.ts_room(h, 'Phòng ROH (run of house)', 'Run of House', '随机房型', 2, 'Double/Twin', 1700000, TRUE);
  PERFORM pg_temp.ts_room(h, 'Deluxe hướng biển', 'Deluxe Sea View', '豪华海景房', 2, 'Double/Twin', 2300000);
  PERFORM pg_temp.ts_room(h, 'Premier', 'Premier Room', '尊贵房', 2, 'King', 2900000);
  PERFORM pg_temp.ts_room(h, 'Villa gia đình', 'Family Villa', '家庭别墅', 4, '2 King', 4800000);
  PERFORM pg_temp.ts_room(h, 'Bungalow vườn (ngừng bán)', 'Garden Bungalow', '花园平房', 2, 'King', 2100000, FALSE, FALSE);
  PERFORM pg_temp.ts_terms(h, 'Dịp Giáng sinh – Năm mới: đêm 24/12 bắt buộc Gala dinner 1.800.000 VND/người lớn, đêm 31/12 bắt buộc Gala đón năm mới 2.200.000 VND/người lớn; trẻ em 6–11 tuổi tính 50%, dưới 6 tuổi miễn phí');
  c := pg_temp.ts_contract('TS-KS-05', 'HD-TS-KS-05-2627', 'ANNUAL', '2026-10-01', '2027-09-30',
       pg_temp.d('TS-KS-05/HD-TS-KS-05-2627.pdf'), FALSE, 'Hợp đồng năm 10/2026 – 09/2027, FOC 20+1', 'NV-LT');
  s1 := pg_temp.ts_sheet(c, 'TS-CUOI-26', 1, NULL, NULL, 1.05, 20, 1, pg_temp.d('TS-KS-05/BG-TS-KS-05-CUOI26-v1.pdf'), '2026-09-22 09:00+07', 'NV-LT');
  PERFORM pg_temp.ts_submit(s1, '2026-09-23 09:00+07', 'NV-LT');
  PERFORM pg_temp.ts_approve(s1, '2026-09-25 10:00+07', 'QL-LT');
  s2 := pg_temp.ts_sheet(c, 'TS-CUOI-26', 2, s1, NULL, 1.10, 20, 1, pg_temp.d('TS-KS-05/BG-TS-KS-05-CUOI26-v2.pdf'), '2026-11-05 09:00+07', 'NV-LT');
  PERFORM pg_temp.ts_submit(s2, '2026-11-06 09:00+07', 'NV-LT');
  PERFORM pg_temp.ts_approve(s2, '2026-11-10 11:00+07', 'QL-LT', 'NCC điều chỉnh giá từ 15/11, bản v1 hết hiệu lực'); -- v1 → EXPIRED
  s1 := pg_temp.ts_sheet(c, 'TS-THAP-27', 1, NULL, NULL, 1.00, 20, 1, pg_temp.d('TS-KS-05/BG-TS-KS-05-THAP27-v1.pdf'), '2026-10-20 09:00+07', 'NV-LT');
  PERFORM pg_temp.ts_submit(s1, '2026-10-21 09:00+07', 'NV-LT');
  PERFORM pg_temp.ts_approve(s1, '2026-10-22 09:00+07', 'QL-LT');
  -- Một giá bị ẩn khỏi kho giá (is_active = false): Premier × HKMO mùa thấp điểm.
  UPDATE service_price sp SET is_active = FALSE
   WHERE sp.price_contract_id = c AND sp.is_active
     AND sp.season_id = (SELECT id FROM season WHERE code = 'TS-THAP-27')
     AND sp.market_segment_id = (SELECT id FROM market_segment WHERE code = 'HKMO')
     AND sp.room_type_id = (SELECT id FROM room_type WHERE hotel_id = h AND name = 'Premier');
  a := pg_temp.ts_addendum(c, 'PL-TS-KS-05-UD-HE27', 'PROMOTION', '2027-05-01', '2027-06-30',
       pg_temp.d('TS-KS-05/PL-TS-KS-05-UD-HE27.pdf'), 'Ưu đãi đầu hè: giảm 5% so với giá hợp đồng');
  s1 := pg_temp.ts_sheet(c, 'TS-HE-27', 1, NULL, a, 1.14, 20, 1, pg_temp.d('TS-KS-05/BG-TS-KS-05-HE27-v1.pdf'), '2026-11-24 09:00+07', 'NV-LT');
  PERFORM pg_temp.ts_submit(s1, '2026-11-24 15:00+07', 'NV-LT');                       -- PENDING

  ---------------------------------------------------------------- TS-KS-06 Phú Quốc Sunset Villa (An Giang, 5★ cận chuẩn, đang đàm phán)
  h := pg_temp.ts_hotel('TS-KS-06', 'Công ty TNHH Biệt thự Hoàng Hôn', 'Sunset Villa Co., Ltd', '日落别墅有限公司',
       'Phú Quốc Sunset Villa', 'Phu Quoc Sunset Villa', '富国日落别墅', 'AN-GIANG', 'Bãi Trường, đặc khu Phú Quốc, tỉnh An Giang',
       5, 'NEAR_THRESHOLD', '1799990006', 'ACTIVE', 'Đoàn Bảo Ngọc', 'Sales Executive', '0939 100 006', 'sales@sunsetvilla.example.com');
  PERFORM pg_temp.ts_room(h, 'Deluxe', 'Deluxe', '豪华房', 2, 'King', 3120000);
  PERFORM pg_temp.ts_room(h, 'Pool Villa', 'Pool Villa', '泳池别墅', 2, 'King', 6760000);
  PERFORM pg_temp.ts_room(h, 'Villa gia đình', 'Family Villa', '家庭别墅', 4, '2 King', 8840000);
  c := pg_temp.ts_contract('TS-KS-06', 'HD-TS-KS-06-2027', 'ANNUAL', '2027-01-01', '2027-12-31',
       pg_temp.d('TS-KS-06/HD-TS-KS-06-2027-du-thao.pdf'), TRUE, 'Đang đàm phán giá Pool Villa — chưa ký chính thức', 'NV-LT');
  PERFORM pg_temp.ts_sheet(c, 'TS-THAP-27', 1, NULL, NULL, 1.00, NULL, NULL, pg_temp.d('TS-KS-06/BG-TS-KS-06-THAP27-v1.pdf'), '2026-11-26 10:00+07', 'NV-LT'); -- DRAFT

  ---------------------------------------------------------------- TS-KS-07 Hương Cau Huế (Huế, 3★, NCC ngừng hợp tác)
  h := pg_temp.ts_hotel('TS-KS-07', 'Công ty TNHH Khách sạn Hương Cau', 'Huong Cau Hotel Co., Ltd', '香槟酒店有限公司',
       'Khách sạn Hương Cau Huế', 'Huong Cau Hotel Hue', '顺化香槟酒店', 'HUE', '45 Lê Lợi, phường Thuận Hóa, TP. Huế',
       3, 'STANDARD', '3399990007', 'INACTIVE', 'Hồ Văn Lộc', 'Quản lý', '0914 100 007', 'info@huongcau.example.com');
  PERFORM pg_temp.ts_room(h, 'Standard', 'Standard', '标准房', 2, 'Double/Twin', 650000);
  PERFORM pg_temp.ts_room(h, 'Superior', 'Superior', '高级房', 2, 'Double/Twin', 780000);
  PERFORM pg_temp.ts_room(h, 'Deluxe', 'Deluxe', '豪华房', 2, 'Double/Twin', 920000);
  c := pg_temp.ts_contract('TS-KS-07', 'HD-TS-KS-07-2026', 'ANNUAL', '2026-01-01', '2026-12-31',
       pg_temp.d('TS-KS-07/HD-TS-KS-07-2026.pdf'), FALSE, 'NCC ngừng hợp tác từ 2027, không gia hạn', 'NV-LT');
  s1 := pg_temp.ts_sheet(c, 'TS-CUOI-26', 1, NULL, NULL, 1.00, 20, 1, pg_temp.d('TS-KS-07/BG-TS-KS-07-CUOI26-v1.pdf'), '2026-09-15 09:00+07', 'NV-LT');
  PERFORM pg_temp.ts_submit(s1, '2026-09-15 14:00+07', 'NV-LT');
  PERFORM pg_temp.ts_approve(s1, '2026-09-16 09:00+07', 'QL-LT');
END $$;

COMMIT;
