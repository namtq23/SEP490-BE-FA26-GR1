-- TESTSET 30 — Bộ 2: Nhà hàng (TS-NH-01..05) + Cảnh điểm (TS-CD-01..05). Dữ liệu HƯ CẤU.
-- Nhân viên NV-NH, người duyệt QL-NH. Cần 10_base.sql + _helpers.sql (scripts/db-testset.mjs tự nạp).
-- Nhà hàng: bảng giá USD/khách, KHÔNG chia phân khúc (một suất = một ô).
-- Cảnh điểm: giá vé VND/khách áp MỌI thị trường, nhập thẳng vào Kho giá (attraction-prices, không qua duyệt):
--   gắn HĐ + mùa (CD-01, 02, 04) hoặc quanh năm không HĐ (CD-03, 05). Bảng giá vé chia phân khúc là mô hình cũ
--   (trước commit ed0e697) — FE không còn tạo, lập báo giá không dùng — nên testset không dựng.
-- Gỡ: 30_dining_attraction_down.sql. PDF: docs/dining/<mã>/, docs/attraction/<mã>/.
BEGIN;
SET LOCAL search_path = bbk_travel, public;
SELECT pg_advisory_xact_lock(20261127, 30);

CREATE OR REPLACE FUNCTION pg_temp.ts_restaurant(
  p_code TEXT, p_company TEXT, p_company_en TEXT, p_company_zh TEXT,
  p_name TEXT, p_name_en TEXT, p_name_zh TEXT, p_cuisine TEXT, p_area TEXT, p_address TEXT, p_tax TEXT,
  p_contact TEXT, p_position TEXT, p_phone TEXT, p_email TEXT
) RETURNS BIGINT LANGUAGE plpgsql AS $f$
DECLARE s BIGINT; r BIGINT;
BEGIN
  s := pg_temp.ts_supplier(p_code, 'DINING', p_company, p_company_en, p_company_zh, p_area, p_address, p_tax,
                           'ACTIVE', p_contact, p_position, p_phone, p_email);
  INSERT INTO bbk_travel.restaurant (supplier_id, name, name_en, name_zh, address, cuisine_type)
  VALUES (s, p_name, p_name_en, p_name_zh, p_address, p_cuisine) RETURNING id INTO r;
  RETURN r;
END $f$;

-- p_items: danh sách món, phân tách bằng '|'.
CREATE OR REPLACE FUNCTION pg_temp.ts_menu(
  p_rest BIGINT, p_name TEXT, p_en TEXT, p_zh TEXT, p_meal TEXT, p_min INT, p_items TEXT, p_base NUMERIC
) RETURNS VOID LANGUAGE plpgsql AS $f$
DECLARE m BIGINT;
BEGIN
  INSERT INTO bbk_travel.menu_package (restaurant_id, name, name_en, name_zh, meal_type, minimum_guests,
                                       menu_content, menu_items)
  VALUES (p_rest, p_name, p_en, p_zh, p_meal, p_min, replace(p_items, '|', ', '),
          jsonb_build_object('items', (SELECT jsonb_agg(jsonb_build_object('name', btrim(x)))
                                         FROM unnest(string_to_array(p_items, '|')) x),
                             'minPax', p_min))
  RETURNING id INTO m;
  INSERT INTO ts_item_base (service_type, item_id, base) VALUES ('restaurant', m, p_base);
END $f$;

CREATE OR REPLACE FUNCTION pg_temp.ts_attraction(
  p_code TEXT, p_company TEXT, p_company_en TEXT, p_company_zh TEXT,
  p_name TEXT, p_name_en TEXT, p_name_zh TEXT, p_area TEXT, p_address TEXT, p_tax TEXT,
  p_contact TEXT, p_position TEXT, p_phone TEXT, p_email TEXT
) RETURNS BIGINT LANGUAGE plpgsql AS $f$
DECLARE s BIGINT; a BIGINT;
BEGIN
  s := pg_temp.ts_supplier(p_code, 'ATTRACTION', p_company, p_company_en, p_company_zh, p_area, p_address, p_tax,
                           'ACTIVE', p_contact, p_position, p_phone, p_email);
  INSERT INTO bbk_travel.attraction (supplier_id, name, name_en, name_zh, address)
  VALUES (s, p_name, p_name_en, p_name_zh, p_address) RETURNING id INTO a;
  RETURN a;
END $f$;

CREATE OR REPLACE FUNCTION pg_temp.ts_ticket(
  p_attr BIGINT, p_name TEXT, p_en TEXT, p_zh TEXT, p_cat TEXT, p_cond TEXT, p_base NUMERIC,
  p_active BOOLEAN DEFAULT TRUE
) RETURNS BIGINT LANGUAGE plpgsql AS $f$
DECLARE t BIGINT;
BEGIN
  INSERT INTO bbk_travel.ticket_type (attraction_id, name, name_en, name_zh, visitor_category, eligibility_conditions, is_active)
  VALUES (p_attr, p_name, p_en, p_zh, p_cat, p_cond, p_active) RETURNING id INTO t;
  INSERT INTO ts_item_base (service_type, item_id, base) VALUES ('attraction', t, p_base);
  RETURN t;
END $f$;

CREATE OR REPLACE FUNCTION pg_temp.dn(p TEXT) RETURNS TEXT LANGUAGE sql AS $f$ SELECT pg_temp.ts_doc('dining', p) $f$;
CREATE OR REPLACE FUNCTION pg_temp.da(p TEXT) RETURNS TEXT LANGUAGE sql AS $f$ SELECT pg_temp.ts_doc('attraction', p) $f$;

-- Giá vé theo HĐ + mùa cho mọi loại vé đang bán của NCC: hiệu lực = đúng ngày của mùa (attraction-price-context).
CREATE OR REPLACE FUNCTION pg_temp.ts_contract_tickets(p_contract BIGINT, p_season TEXT, p_factor NUMERIC, p_staff TEXT)
RETURNS VOID LANGUAGE plpgsql AS $f$
DECLARE r RECORD; se RECORD;
BEGIN
  SELECT id, code, name, start_date, end_date INTO se FROM bbk_travel.season WHERE code = p_season;
  FOR r IN SELECT t.id, b.base FROM bbk_travel.ticket_type t
             JOIN bbk_travel.attraction a ON a.id = t.attraction_id
             JOIN bbk_travel.price_contract c ON c.supplier_id = a.supplier_id AND c.id = p_contract
             JOIN ts_item_base b ON b.service_type = 'attraction' AND b.item_id = t.id
            WHERE t.is_active ORDER BY t.id LOOP
    PERFORM pg_temp.ts_direct_ticket(r.id, pg_temp.ts_round(r.base * p_factor, 1000), se.start_date, se.end_date,
            'Giá đại lý ' || se.name || ', áp dụng mọi thị trường', p_staff, p_contract, se.id);
  END LOOP;
END $f$;

DO $$
DECLARE n INT; r BIGINT; a BIGINT; c BIGINT; s1 BIGINT; s2 BIGINT; t BIGINT;
BEGIN
  SELECT count(*) INTO n FROM supplier WHERE code LIKE 'TS-NH-%' OR code LIKE 'TS-CD-%';
  IF n = 10 THEN RAISE NOTICE 'Bộ 2 Nhà hàng + Cảnh điểm (TS-NH-*, TS-CD-*) đã có — bỏ qua'; RETURN; END IF;
  IF n > 0 THEN RAISE EXCEPTION 'TS-NH/TS-CD đang có % / 10 NCC (dở dang) — chạy 30_dining_attraction_down.sql trước', n; END IF;
  IF to_regproc('pg_temp.ts_sheet') IS NULL THEN RAISE EXCEPTION 'Chưa nạp _helpers.sql — chạy qua node scripts/db-testset.mjs'; END IF;
  IF (SELECT count(*) FROM season WHERE code LIKE 'TS-%') < 5 THEN RAISE EXCEPTION 'Thiếu mùa testset — chạy 10_base.sql trước'; END IF;
  IF pg_temp.ts_uid('NV-NH') IS NULL OR pg_temp.ts_uid('QL-NH') IS NULL THEN RAISE EXCEPTION 'Thiếu tài khoản dev NV-NH / QL-NH'; END IF;
  PERFORM pg_temp.ts_as('NV-NH');

  -- ============================================================== NHÀ HÀNG (USD/khách)
  ---------------------------------------------------------------- TS-NH-01 Hải sản Mây Biển (Đà Nẵng)
  r := pg_temp.ts_restaurant('TS-NH-01', 'Công ty TNHH Ẩm thực Mây Biển', 'May Bien Cuisine Co., Ltd', '云海餐饮有限公司',
       'Nhà hàng Hải sản Mây Biển', 'May Bien Seafood Restaurant', '云海海鲜餐厅', 'Hải sản', 'DA-NANG',
       '210 Võ Nguyên Giáp, phường Sơn Trà, TP. Đà Nẵng', '0499991001',
       'Ngô Thị Hạnh', 'Quản lý nhà hàng', '0905 200 001', 'booking@maybien.example.com');
  PERFORM pg_temp.ts_menu(r, 'Set A trưa', 'Set Menu A (Lunch)', '午餐A套餐', 'LUNCH', 10,
          'Gỏi cá trích|Mực xào sa tế|Cá thu sốt cà|Canh chua|Rau muống xào tỏi|Cơm trắng|Trái cây', 12);
  PERFORM pg_temp.ts_menu(r, 'Set B tối', 'Set Menu B (Dinner)', '晚餐B套餐', 'DINNER', 10,
          'Tôm hấp bia|Ghẹ rang muối|Cá mú hấp xì dầu|Lẩu hải sản|Rau xào thập cẩm|Cơm trắng|Chè', 15);
  PERFORM pg_temp.ts_menu(r, 'Set hải sản cao cấp', 'Premium Seafood Set', '高级海鲜套餐', 'SET', 8,
          'Tôm hùm nướng phô mai|Bào ngư sốt dầu hào|Ốc hương rang muối|Cháo hải sản|Trái cây', 28);
  c := pg_temp.ts_contract('TS-NH-01', 'HD-TS-NH-01-2027', 'ANNUAL', '2027-01-01', '2027-12-31',
       pg_temp.dn('TS-NH-01/HD-TS-NH-01-2027.pdf'), FALSE, 'Hợp đồng năm 2027, FOC 20+1', 'NV-NH');
  s1 := pg_temp.ts_sheet(c, 'TS-THAP-27', 1, NULL, NULL, 1.00, 20, 1, pg_temp.dn('TS-NH-01/BG-TS-NH-01-THAP27-v1.pdf'), '2026-10-07 09:00+07', 'NV-NH');
  PERFORM pg_temp.ts_submit(s1, '2026-10-07 15:00+07', 'NV-NH');
  PERFORM pg_temp.ts_approve(s1, '2026-10-09 10:00+07', 'QL-NH');
  s1 := pg_temp.ts_sheet(c, 'TS-HE-27', 1, NULL, NULL, 1.10, 20, 1, pg_temp.dn('TS-NH-01/BG-TS-NH-01-HE27-v1.pdf'), '2026-11-20 09:00+07', 'NV-NH');
  PERFORM pg_temp.ts_submit(s1, '2026-11-21 09:00+07', 'NV-NH');                       -- PENDING

  ---------------------------------------------------------------- TS-NH-02 Phố Hội (Đà Nẵng – Hội An, HĐ mùa hè)
  r := pg_temp.ts_restaurant('TS-NH-02', 'Hộ kinh doanh Nhà hàng Phố Hội', 'Pho Hoi Restaurant', '会安古镇餐厅',
       'Nhà hàng Phố Hội', 'Pho Hoi Restaurant', '会安古镇餐厅', 'Món Việt – đặc sản Hội An', 'DA-NANG',
       '62 Bạch Đằng, phường Hội An, TP. Đà Nẵng', '0499991002',
       'Trương Văn Lâm', 'Chủ nhà hàng', '0905 200 002', 'phohoi@example.com');
  PERFORM pg_temp.ts_menu(r, 'Set đặc sản Hội An', 'Hoi An Specialty Set', '会安特色套餐', 'LUNCH', 10,
          'Cao lầu|Mì Quảng|Hoành thánh chiên|Bánh bao bánh vạc|Gỏi xoài tôm|Chè bắp', 11);
  PERFORM pg_temp.ts_menu(r, 'Set tối bên sông', 'Riverside Dinner Set', '河畔晚餐套餐', 'DINNER', 10,
          'Cơm gà Hội An|Cá nướng lá chuối|Bánh xèo|Canh chua cá lóc|Rau sống|Trái cây', 13);
  c := pg_temp.ts_contract('TS-NH-02', 'HD-TS-NH-02-HE2027', 'SEASONAL', '2027-05-01', '2027-08-31',
       pg_temp.dn('TS-NH-02/HD-TS-NH-02-HE2027.pdf'), FALSE, 'Hợp đồng mùa hè 2027, không FOC', 'NV-NH');
  s1 := pg_temp.ts_sheet(c, 'TS-HE-27', 1, NULL, NULL, 1.00, NULL, NULL, pg_temp.dn('TS-NH-02/BG-TS-NH-02-HE27-v1.pdf'), '2026-10-14 09:00+07', 'NV-NH');
  PERFORM pg_temp.ts_submit(s1, '2026-10-14 16:00+07', 'NV-NH');
  PERFORM pg_temp.ts_approve(s1, '2026-10-15 09:00+07', 'QL-NH');

  ---------------------------------------------------------------- TS-NH-03 Kim Long (Hà Nội, món Hoa)
  r := pg_temp.ts_restaurant('TS-NH-03', 'Công ty CP Ẩm thực Kim Long', 'Kim Long Dining JSC', '金龙餐饮股份公司',
       'Nhà hàng Kim Long', 'Kim Long Restaurant', '金龙酒家', 'Món Hoa – Quảng Đông', 'HA-NOI',
       '18 Lý Thường Kiệt, phường Cửa Nam, TP. Hà Nội', '0199991003',
       'Lương Gia Huy', 'Trưởng bộ phận đặt bàn', '0983 200 003', 'datban@kimlong.example.com');
  PERFORM pg_temp.ts_menu(r, 'Set Quảng Đông 8 món', 'Cantonese 8-course Set', '粤式八道菜套餐', 'SET', 10,
          'Vịt quay Bắc Kinh|Gà luộc lá chanh|Cá hấp Hồng Kông|Đậu phụ Tứ Xuyên|Cải làn xào|Súp bắp cua|Cơm chiên Dương Châu|Chè mè đen', 16);
  PERFORM pg_temp.ts_menu(r, 'Set trưa phố cổ', 'Old Quarter Lunch Set', '古街午餐套餐', 'LUNCH', 10,
          'Phở cuốn|Nem rán|Bún chả|Chả cá Lã Vọng|Rau xào|Cơm trắng|Trái cây', 10);
  PERFORM pg_temp.ts_menu(r, 'Set chay', 'Vegetarian Set', '素食套餐', 'SET', 6,
          'Nem chay|Đậu hũ sốt nấm|Canh rau củ|Rau xào thập cẩm|Cơm trắng|Trái cây', 9);
  c := pg_temp.ts_contract('TS-NH-03', 'HD-TS-NH-03-2027', 'ANNUAL', '2027-01-01', '2027-12-31',
       pg_temp.dn('TS-NH-03/HD-TS-NH-03-2027.pdf'), FALSE, 'Hợp đồng năm 2027, FOC 15+1', 'NV-NH');
  s1 := pg_temp.ts_sheet(c, 'TS-THAP-27', 1, NULL, NULL, 1.00, 15, 1, pg_temp.dn('TS-NH-03/BG-TS-NH-03-THAP27-v1.pdf'), '2026-10-03 09:00+07', 'NV-NH');
  PERFORM pg_temp.ts_submit(s1, '2026-10-03 14:05+07', 'NV-NH');
  PERFORM pg_temp.ts_approve(s1, '2026-10-05 10:10+07', 'QL-NH');
  s1 := pg_temp.ts_sheet(c, 'TS-HE-27', 1, NULL, NULL, 1.05, 15, 1, pg_temp.dn('TS-NH-03/BG-TS-NH-03-HE27-v1.pdf'), '2026-11-03 09:30+07', 'NV-NH');
  PERFORM pg_temp.ts_submit(s1, '2026-11-03 14:00+07', 'NV-NH');
  PERFORM pg_temp.ts_return(s1, 'other',
          'NCC vừa báo sẽ gửi bảng giá hè mới trong tuần — chờ bản mới, cập nhật rồi gửi lại.', '2026-11-05 10:00+07', 'QL-NH');

  ---------------------------------------------------------------- TS-NH-04 Buffet Vịnh Ngọc (Quảng Ninh, v1 → v2)
  r := pg_temp.ts_restaurant('TS-NH-04', 'Công ty TNHH Dịch vụ Vịnh Ngọc', 'Vinh Ngoc Services Co., Ltd', '玉湾服务有限公司',
       'Buffet Vịnh Ngọc', 'Vinh Ngoc Buffet', '玉湾自助餐厅', 'Buffet hải sản', 'QUANG-NINH',
       '35 Hạ Long, phường Bãi Cháy, tỉnh Quảng Ninh', '5799991004',
       'Đinh Thu Phương', 'Sales Executive', '0912 200 004', 'sales@vinhngoc.example.com');
  PERFORM pg_temp.ts_menu(r, 'Buffet trưa hải sản', 'Seafood Lunch Buffet', '海鲜午餐自助', 'LUNCH', 15,
          'Hơn 60 món: hải sản nướng, sushi, lẩu, món Việt, món Âu, tráng miệng', 18);
  PERFORM pg_temp.ts_menu(r, 'Buffet tối cao cấp', 'Premium Dinner Buffet', '高级晚餐自助', 'DINNER', 15,
          'Hơn 80 món: tôm hùm, cua hoàng đế, bò Úc, sashimi, món Việt, tráng miệng', 26);
  c := pg_temp.ts_contract('TS-NH-04', 'HD-TS-NH-04-2027', 'ANNUAL', '2027-01-01', '2027-12-31',
       pg_temp.dn('TS-NH-04/HD-TS-NH-04-2027.pdf'), FALSE, 'Hợp đồng năm 2027, FOC 10+1 theo chính sách đoàn (không ghi trong bảng giá)', 'NV-NH');
  s1 := pg_temp.ts_sheet(c, 'TS-THAP-27', 1, NULL, NULL, 1.00, NULL, NULL, pg_temp.dn('TS-NH-04/BG-TS-NH-04-THAP27-v1.pdf'), '2026-10-10 09:00+07', 'NV-NH');
  PERFORM pg_temp.ts_submit(s1, '2026-10-10 14:00+07', 'NV-NH');
  PERFORM pg_temp.ts_approve(s1, '2026-10-11 09:00+07', 'QL-NH');
  s2 := pg_temp.ts_sheet(c, 'TS-THAP-27', 2, s1, NULL, 0.95, NULL, NULL, pg_temp.dn('TS-NH-04/BG-TS-NH-04-THAP27-v2.pdf'), '2026-11-12 09:00+07', 'NV-NH');
  PERFORM pg_temp.ts_submit(s2, '2026-11-12 11:00+07', 'NV-NH');
  PERFORM pg_temp.ts_approve(s2, '2026-11-13 09:00+07', 'QL-NH', 'NCC giảm 5% cho mùa thấp điểm, thay bản v1');
  PERFORM pg_temp.ts_sheet(c, 'TS-HE-27', 1, NULL, NULL, 1.15, NULL, NULL, pg_temp.dn('TS-NH-04/BG-TS-NH-04-HE27-v1.pdf'), '2026-11-26 09:00+07', 'NV-NH'); -- DRAFT

  ---------------------------------------------------------------- TS-NH-05 Chay Tịnh Tâm (Khánh Hòa, HĐ 10/2026–09/2027)
  r := pg_temp.ts_restaurant('TS-NH-05', 'Hộ kinh doanh Nhà hàng chay Tịnh Tâm', 'Tinh Tam Vegetarian', '静心素食餐厅',
       'Nhà hàng chay Tịnh Tâm', 'Tinh Tam Vegetarian Restaurant', '静心素食餐厅', 'Chay', 'KHANH-HOA',
       '9 Lê Thánh Tôn, phường Nha Trang, tỉnh Khánh Hòa', '4299991005',
       'Phan Thị Diệu', 'Quản lý', '0935 200 005', 'tinhtam@example.com');
  PERFORM pg_temp.ts_menu(r, 'Set chay trưa', 'Vegetarian Lunch Set', '素食午餐套餐', 'LUNCH', 8,
          'Gỏi cuốn chay|Đậu hũ non sốt nấm|Canh rong biển|Rau củ xào|Cơm gạo lứt|Trái cây', 9);
  PERFORM pg_temp.ts_menu(r, 'Set chay tối', 'Vegetarian Dinner Set', '素食晚餐套餐', 'DINNER', 8,
          'Lẩu nấm|Chả giò chay|Cà tím nướng mỡ hành|Rau luộc chấm kho quẹt chay|Cơm trắng|Chè', 11);
  c := pg_temp.ts_contract('TS-NH-05', 'HD-TS-NH-05-2627', 'ANNUAL', '2026-10-01', '2027-09-30',
       pg_temp.dn('TS-NH-05/HD-TS-NH-05-2627.pdf'), FALSE, 'Hợp đồng năm 10/2026 – 09/2027, FOC 15+1', 'NV-NH');
  s1 := pg_temp.ts_sheet(c, 'TS-CUOI-26', 1, NULL, NULL, 1.00, 15, 1, pg_temp.dn('TS-NH-05/BG-TS-NH-05-CUOI26-v1.pdf'), '2026-09-24 09:00+07', 'NV-NH');
  PERFORM pg_temp.ts_submit(s1, '2026-09-24 15:00+07', 'NV-NH');
  PERFORM pg_temp.ts_approve(s1, '2026-09-25 09:00+07', 'QL-NH');
  s1 := pg_temp.ts_sheet(c, 'TS-THAP-27', 1, NULL, NULL, 1.00, 15, 1, pg_temp.dn('TS-NH-05/BG-TS-NH-05-THAP27-v1.pdf'), '2026-10-21 09:00+07', 'NV-NH');
  PERFORM pg_temp.ts_submit(s1, '2026-10-21 15:00+07', 'NV-NH');
  PERFORM pg_temp.ts_approve(s1, '2026-10-22 10:00+07', 'QL-NH');

  -- ============================================================== CẢNH ĐIỂM (VND/khách)
  ---------------------------------------------------------------- TS-CD-01 Cáp treo Đỉnh Mây (Đà Nẵng) — giá vé theo HĐ + mùa
  a := pg_temp.ts_attraction('TS-CD-01', 'Công ty CP Du lịch Đỉnh Mây', 'Dinh May Tourism JSC', '云顶旅游股份公司',
       'Khu du lịch Đỉnh Mây', 'Dinh May Cable Car & Resort', '云顶缆车度假区', 'DA-NANG',
       'Xã Bà Nà, TP. Đà Nẵng', '0499992001', 'Mai Quốc Bảo', 'Trưởng phòng đại lý', '0905 300 001', 'agent@dinhmay.example.com');
  PERFORM pg_temp.ts_ticket(a, 'Vé người lớn', 'Adult', '成人票', 'ADULT', 'Cao từ 1,4 m trở lên', 850000);
  PERFORM pg_temp.ts_ticket(a, 'Vé trẻ em', 'Child', '儿童票', 'CHILD', 'Cao từ 1 m đến dưới 1,4 m; dưới 1 m miễn phí', 700000);
  PERFORM pg_temp.ts_ticket(a, 'Vé người cao tuổi', 'Senior', '长者票', 'SENIOR', 'Từ 60 tuổi, xuất trình giấy tờ', 600000);
  c := pg_temp.ts_contract('TS-CD-01', 'HD-TS-CD-01-2027', 'ANNUAL', '2027-01-01', '2027-12-31',
       pg_temp.da('TS-CD-01/HD-TS-CD-01-2027.pdf'), FALSE, 'Hợp đồng đại lý năm 2027, FOC 20+1', 'NV-NH');
  PERFORM pg_temp.ts_contract_tickets(c, 'TS-THAP-27', 1.00, 'NV-NH');
  PERFORM pg_temp.ts_contract_tickets(c, 'TS-HE-27', 1.10, 'NV-NH');

  ---------------------------------------------------------------- TS-CD-02 Du thuyền Vịnh Ngọc (Quảng Ninh)
  a := pg_temp.ts_attraction('TS-CD-02', 'Công ty TNHH Du thuyền Ngọc Vịnh', 'Pearl Bay Cruises Co., Ltd', '玉湾游轮有限公司',
       'Du thuyền Vịnh Ngọc – tuyến hang Sửng Sốt', 'Pearl Bay Day Cruise', '玉湾一日游轮', 'QUANG-NINH',
       'Cảng tàu khách quốc tế, phường Bãi Cháy, tỉnh Quảng Ninh', '5799992002', 'Vũ Thanh Tâm', 'Sales Manager', '0912 300 002', 'cruise@ngocvinh.example.com');
  PERFORM pg_temp.ts_ticket(a, 'Du thuyền ngày – người lớn', 'Day cruise – Adult', '一日游轮 成人', 'ADULT', 'Gồm vé thắng cảnh, bữa trưa trên tàu', 650000);
  PERFORM pg_temp.ts_ticket(a, 'Du thuyền ngày – trẻ em', 'Day cruise – Child', '一日游轮 儿童', 'CHILD', '5–11 tuổi; dưới 5 tuổi miễn phí', 450000);
  c := pg_temp.ts_contract('TS-CD-02', 'HD-TS-CD-02-2027', 'ANNUAL', '2027-01-01', '2027-12-31',
       pg_temp.da('TS-CD-02/HD-TS-CD-02-2027.pdf'), FALSE, 'Hợp đồng năm 2027, FOC 15+1', 'NV-NH');
  PERFORM pg_temp.ts_contract_tickets(c, 'TS-THAP-27', 1.00, 'NV-NH');
  PERFORM pg_temp.ts_contract_tickets(c, 'TS-HE-27', 1.15, 'NV-NH');

  ---------------------------------------------------------------- TS-CD-03 Show Ký Ức Phố Cổ (Hà Nội) — giá trực tiếp, không HĐ
  a := pg_temp.ts_attraction('TS-CD-03', 'Công ty CP Nghệ thuật Ký Ức', 'Ky Uc Arts JSC', '记忆艺术股份公司',
       'Show Ký Ức Phố Cổ', 'Old Quarter Memories Show', '古街记忆演出', 'HA-NOI',
       '5 Đinh Tiên Hoàng, phường Hoàn Kiếm, TP. Hà Nội', '0199992003', 'Tạ Minh Châu', 'Bán vé đoàn', '0983 300 003', 've@kyuc.example.com');
  t := pg_temp.ts_ticket(a, 'Ghế tiêu chuẩn', 'Standard seat', '标准座', 'ADULT', NULL, 600000);
  PERFORM pg_temp.ts_direct_ticket(t, 600000, '2027-01-01', '2027-12-31', 'Giá công bố, áp dụng mọi thị trường', 'NV-NH');
  t := pg_temp.ts_ticket(a, 'Ghế VIP', 'VIP seat', '贵宾座', 'ADULT', 'Hàng ghế A–C, kèm nước', 1200000);
  PERFORM pg_temp.ts_direct_ticket(t, 1200000, '2027-01-01', '2027-12-31', 'Giá công bố, áp dụng mọi thị trường', 'NV-NH');
  t := pg_temp.ts_ticket(a, 'Vé trẻ em', 'Child', '儿童票', 'CHILD', 'Dưới 12 tuổi, ngồi ghế tiêu chuẩn', 400000);
  PERFORM pg_temp.ts_direct_ticket(t, 400000, '2027-01-01', '2027-12-31', 'Giá công bố, áp dụng mọi thị trường', 'NV-NH');

  ---------------------------------------------------------------- TS-CD-04 Đảo San Hô Xanh (Khánh Hòa) — HĐ 10/2026–09/2027
  a := pg_temp.ts_attraction('TS-CD-04', 'Công ty TNHH Du lịch biển San Hô Xanh', 'Blue Coral Marine Tours Co., Ltd', '蓝珊瑚海洋旅游有限公司',
       'Tour đảo San Hô Xanh', 'Blue Coral Island Tour', '蓝珊瑚海岛游', 'KHANH-HOA',
       'Cảng Cầu Đá, phường Nha Trang, tỉnh Khánh Hòa', '4299992004', 'Lê Hải Đăng', 'Điều hành tour', '0935 300 004', 'tour@sanhoxanh.example.com');
  PERFORM pg_temp.ts_ticket(a, 'Tour 3 đảo – người lớn', '3-island tour – Adult', '三岛游 成人', 'ADULT', 'Gồm tàu, phí tham quan, bữa trưa', 750000);
  PERFORM pg_temp.ts_ticket(a, 'Tour 3 đảo – trẻ em', '3-island tour – Child', '三岛游 儿童', 'CHILD', '4–11 tuổi', 550000);
  c := pg_temp.ts_contract('TS-CD-04', 'HD-TS-CD-04-2627', 'ANNUAL', '2026-10-01', '2027-09-30',
       pg_temp.da('TS-CD-04/HD-TS-CD-04-2627.pdf'), FALSE, 'Hợp đồng năm 10/2026 – 09/2027', 'NV-NH');
  PERFORM pg_temp.ts_contract_tickets(c, 'TS-CUOI-26', 1.00, 'NV-NH');
  PERFORM pg_temp.ts_contract_tickets(c, 'TS-THAP-27', 1.00, 'NV-NH');

  ---------------------------------------------------------------- TS-CD-05 Bảo tàng Gốm Cổ (Đà Nẵng) — giá trực tiếp, có vé ngừng bán
  a := pg_temp.ts_attraction('TS-CD-05', 'Bảo tàng tư nhân Gốm Cổ Miền Trung', 'Central Ancient Ceramics Museum', '中部古陶瓷博物馆',
       'Bảo tàng Gốm Cổ', 'Ancient Ceramics Museum', '古陶瓷博物馆', 'DA-NANG',
       '74 Bạch Đằng, phường Hải Châu, TP. Đà Nẵng', '0499992005', 'Hồ Thị Ngân', 'Lễ tân', '0905 300 005', 'info@gomco.example.com');
  t := pg_temp.ts_ticket(a, 'Vé người lớn', 'Adult', '成人票', 'ADULT', NULL, 120000);
  PERFORM pg_temp.ts_direct_ticket(t, 100000, '2026-01-01', '2026-12-31', 'Giá công bố 2026', 'NV-NH');
  PERFORM pg_temp.ts_direct_ticket(t, 120000, '2027-01-01', '2027-12-31', 'Giá công bố 2027', 'NV-NH');
  t := pg_temp.ts_ticket(a, 'Vé học sinh', 'Student', '学生票', 'CHILD', 'Học sinh, sinh viên có thẻ', 60000);
  PERFORM pg_temp.ts_direct_ticket(t, 50000, '2026-01-01', '2026-12-31', 'Giá công bố 2026', 'NV-NH');
  PERFORM pg_temp.ts_direct_ticket(t, 60000, '2027-01-01', '2027-12-31', 'Giá công bố 2027', 'NV-NH');
  PERFORM pg_temp.ts_ticket(a, 'Vé kèm thuyết minh tiếng Trung (ngừng bán)', 'Chinese-guided ticket', '中文讲解票', 'ADULT',
          'Ngừng bán từ 2027', 200000, FALSE);

END $$;

COMMIT;
