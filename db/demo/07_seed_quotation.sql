-- Dữ liệu demo luồng BÁO GIÁ (namespace DEMO-BG-*).
-- Dựng đủ chuỗi: NCC → hợp đồng → giá dịch vụ → tour + lịch trình → báo giá
-- (đủ trạng thái DRAFT / SENT / UNDER_REVIEW / CONFIRMED / CANCELLED, có phương án A-B) → dự toán.
-- Mỗi lần đổi trạng thái đều kèm lý do nên quotation_status_history có sẵn dữ liệu để xem.
-- Dữ liệu hư cấu, chỉ dùng để trình diễn. Chạy lại an toàn; gỡ bằng 07_seed_quotation_down.sql.
--   docker compose exec -T db psql -U bbk -d bbk_travel -v ON_ERROR_STOP=1 < db/demo/07_seed_quotation.sql
BEGIN;
SET LOCAL search_path = bbk_travel, public;
SELECT pg_advisory_xact_lock(20261119, 7);

DO $seed$
DECLARE
  vn BIGINT; seller BIGINT; seg BIGINT; season_id BIGINT; partner BIGINT;
  sup_ks1 BIGINT; sup_ks2 BIGINT; sup_xe BIGINT; sup_nh BIGINT; sup_dl BIGINT; sup_vs BIGINT;
  ks1 BIGINT; ks2 BIGINT; rt1 BIGINT; rt2 BIGINT;
  vtype BIGINT; route_dn BIGINT; route_hue BIGINT;
  nhahang BIGINT; set_trua BIGINT; set_toi BIGINT;
  dl_bana BIGINT; dl_hoian BIGINT; ve_bana BIGINT; ve_hoian BIGINT;
  vtype_visa BIGINT; dv_visa BIGINT;
  hd_ks1 BIGINT; hd_ks2 BIGINT;
  g_rt1 BIGINT; g_rt2 BIGINT; g_xe_dn BIGINT; g_xe_hue BIGINT;
  g_trua BIGINT; g_toi BIGINT; g_bana BIGINT; g_hoian BIGINT; g_visa BIGINT;
  req1 BIGINT; req2 BIGINT; req3 BIGINT; tour1 BIGINT; tour2 BIGINT; tour3 BIGINT;
  f1 BIGINT; f2 BIGINT; f3 BIGINT;
  d1 BIGINT; d2 BIGINT; d3 BIGINT; d4 BIGINT; e1 BIGINT; e2 BIGINT; e3 BIGINT;
  ti_visa BIGINT; ti_xe BIGINT; ti_toi1 BIGINT; ti_bana BIGINT; ti_trua2 BIGINT; ti_toi2 BIGINT;
  ti_hoian BIGINT; ti_trua3 BIGINT; ti_toi3 BIGINT;
  ti_a1 BIGINT; ti_a2 BIGINT; ti_a3 BIGINT; ti_b1 BIGINT; ti_b2 BIGINT; ti_b3 BIGINT;
  u_xe BIGINT; u_ks1 BIGINT; u_ks2 BIGINT; u_ve BIGINT; u_an BIGINT;
  q1 BIGINT; q1v2 BIGINT; q2 BIGINT; q3 BIGINT; q4 BIGINT; q5 BIGINT;
  opt_a BIGINT; opt_b BIGINT; qi BIGINT;
  chung BIGINT[]; dong_a BIGINT[]; dong_b BIGINT[];
  fx NUMERIC := 26300;                      -- VND cho 1 USD
  rate NUMERIC := 1.0 / 26300;              -- hệ số quy đổi VND → USD
  ngay_bd DATE := DATE '2026-12-15';        -- tour 1: 15–18/12/2026
  ngay_bd2 DATE := DATE '2027-01-10';       -- tour 2: 10–12/01/2027
BEGIN
  IF EXISTS (SELECT 1 FROM quotation WHERE quotation_number LIKE 'DEMO-BG-%') THEN
    RAISE NOTICE 'Dữ liệu demo báo giá (DEMO-BG-*) đã có; bỏ qua.';
    RETURN;
  END IF;

  SELECT id INTO vn FROM country WHERE code = 'VN';
  SELECT id INTO seller FROM app_user WHERE employee_code = 'SALE-01';
  IF seller IS NULL THEN SELECT id INTO seller FROM app_user WHERE status = 'ACTIVE' ORDER BY id LIMIT 1; END IF;
  PERFORM set_config('app.user_id', seller::TEXT, true);

  -- 1) Phân khúc + mùa (dùng lại nếu đã có).
  INSERT INTO market_segment(code, name, description, countries, markup_min, markup_max, sort_order)
  VALUES ('TW', 'Đài Loan', 'Khách đoàn thị trường Đài Loan', ARRAY['TW']::VARCHAR[], 10, 25, 3)
  ON CONFLICT (code) DO UPDATE SET disabled = false;
  SELECT id INTO seg FROM market_segment WHERE code = 'TW';

  INSERT INTO season(code, name, start_date, end_date, season_type, priority)
  VALUES ('DONG2627', 'Đông 2026–2027', '2026-11-01', '2027-02-28', 'PEAK', 5)
  ON CONFLICT (code) DO UPDATE SET disabled = false;
  SELECT id INTO season_id FROM season WHERE code = 'DONG2627';

  -- 2) Đối tác gửi yêu cầu.
  INSERT INTO partner_agent(code, name, country, contact_name, email, phone)
  VALUES ('DEMO-BG-AGENT', 'Formosa Holidays', 'TW', 'Chen Wei', 'chenwei@formosa.example', '+886 2 1234 5678')
  RETURNING id INTO partner;

  -- 3) Nhà cung cấp theo từng nhóm dịch vụ.
  INSERT INTO supplier(code, name, chinese_name, service_category, tax_code, address, status, country_id) VALUES
    ('DEMO-BG-KS1', 'Khách sạn Biển Ngọc Đà Nẵng', '碧玉酒店', 'ACCOMMODATION', '0401111111', 'Võ Nguyên Giáp, Đà Nẵng', 'ACTIVE', vn),
    ('DEMO-BG-KS2', 'Khách sạn Hoàng Sa Resort',   '黃沙度假村', 'ACCOMMODATION', '0402222222', 'Trường Sa, Đà Nẵng',     'ACTIVE', vn),
    ('DEMO-BG-XE',  'Vận tải Hải Vân',              NULL,       'TRANSPORT',     '0403333333', 'Điện Biên Phủ, Đà Nẵng', 'ACTIVE', vn),
    ('DEMO-BG-NH',  'Nhà hàng Phước Mỹ',            NULL,       'DINING',        '0404444444', 'Sơn Trà, Đà Nẵng',       'ACTIVE', vn),
    ('DEMO-BG-DL',  'Dịch vụ vé Miền Trung',        NULL,       'ATTRACTION',    '0405555555', 'Hải Châu, Đà Nẵng',      'ACTIVE', vn),
    ('DEMO-BG-VS',  'Visa Toàn Cầu',                NULL,       'VISA',          '0406666666', 'Hải Châu, Đà Nẵng',      'ACTIVE', vn);
  SELECT id INTO sup_ks1 FROM supplier WHERE code = 'DEMO-BG-KS1';
  SELECT id INTO sup_ks2 FROM supplier WHERE code = 'DEMO-BG-KS2';
  SELECT id INTO sup_xe  FROM supplier WHERE code = 'DEMO-BG-XE';
  SELECT id INTO sup_nh  FROM supplier WHERE code = 'DEMO-BG-NH';
  SELECT id INTO sup_dl  FROM supplier WHERE code = 'DEMO-BG-DL';
  SELECT id INTO sup_vs  FROM supplier WHERE code = 'DEMO-BG-VS';

  INSERT INTO supplier_contact(supplier_id, name, position, phone, email, is_primary) VALUES
    (sup_ks1, 'Lê Thu Hà',   'Trưởng phòng kinh doanh', '0905 111 222', 'sales@bienngoc.example',  true),
    (sup_ks2, 'Phan Quốc An', 'Giám đốc kinh doanh',    '0905 333 444', 'sales@hoangsa.example',   true),
    (sup_xe,  'Ngô Văn Tình', 'Điều hành',              '0905 555 666', 'dieuhanh@haivan.example', true),
    (sup_nh,  'Đỗ Mỹ Linh',   'Quản lý',                '0905 777 888', 'booking@phuocmy.example', true),
    (sup_dl,  'Trịnh Bảo',    'Phụ trách vé',           '0905 999 000', 've@mientrung.example',    true),
    (sup_vs,  'Hồ Thanh Tú',  'Chuyên viên hồ sơ',      '0906 111 333', 'hoso@visatc.example',     true);

  -- 4) Dịch vụ của từng nhà cung cấp.
  INSERT INTO hotel(supplier_id, name, address, star_rating, equivalent_tier)
  VALUES (sup_ks1, 'Khách sạn Biển Ngọc Đà Nẵng', 'Võ Nguyên Giáp, Đà Nẵng', 4, 'STANDARD') RETURNING id INTO ks1;
  INSERT INTO hotel(supplier_id, name, address, star_rating, equivalent_tier)
  VALUES (sup_ks2, 'Khách sạn Hoàng Sa Resort', 'Trường Sa, Đà Nẵng', 5, 'INTERNATIONAL') RETURNING id INTO ks2;
  INSERT INTO room_type(hotel_id, name, max_occupancy, bed_type) VALUES (ks1, 'Deluxe Twin hướng phố', 2, 'TWIN') RETURNING id INTO rt1;
  INSERT INTO room_type(hotel_id, name, max_occupancy, bed_type) VALUES (ks2, 'Premium Twin hướng biển', 2, 'TWIN') RETURNING id INTO rt2;

  INSERT INTO vehicle_type(name, seat_capacity) VALUES ('Xe 29 chỗ (DEMO-BG)', 29) RETURNING id INTO vtype;
  INSERT INTO vehicle_route(supplier_id, name, origin, destination, distance_km, standard_hours)
  VALUES (sup_xe, 'Trọn gói 4 ngày Đà Nẵng – Bà Nà – Hội An', 'Đà Nẵng', 'Hội An', 320, 28) RETURNING id INTO route_dn;
  INSERT INTO vehicle_route(supplier_id, name, origin, destination, distance_km, standard_hours)
  VALUES (sup_xe, 'Trọn gói 3 ngày Đà Nẵng – Huế', 'Đà Nẵng', 'Huế', 210, 20) RETURNING id INTO route_hue;

  INSERT INTO restaurant(supplier_id, name, address, cuisine_type)
  VALUES (sup_nh, 'Nhà hàng Phước Mỹ – Mỹ Khê', '120 Võ Nguyên Giáp, Sơn Trà, Đà Nẵng', 'Việt Nam – Trung Hoa') RETURNING id INTO nhahang;
  INSERT INTO menu_package(restaurant_id, name, meal_type, menu_content, minimum_guests)
  VALUES (nhahang, 'Set trưa 6 món', 'LUNCH', 'Súp, 4 món mặn, canh, cơm, tráng miệng. Chưa gồm đồ uống.', 10) RETURNING id INTO set_trua;
  INSERT INTO menu_package(restaurant_id, name, meal_type, menu_content, minimum_guests)
  VALUES (nhahang, 'Set tối hải sản 8 món', 'DINNER', 'Khai vị, 6 món hải sản, lẩu, tráng miệng. Chưa gồm đồ uống.', 10) RETURNING id INTO set_toi;

  INSERT INTO attraction(supplier_id, name, address) VALUES (sup_dl, 'Khu du lịch Bà Nà Hills', 'Hoà Vang, Đà Nẵng') RETURNING id INTO dl_bana;
  INSERT INTO attraction(supplier_id, name, address) VALUES (sup_dl, 'Phố cổ Hội An', 'Hội An, Quảng Nam') RETURNING id INTO dl_hoian;
  INSERT INTO ticket_type(attraction_id, name, visitor_category, eligibility_conditions)
  VALUES (dl_bana, 'Vé cáp treo + vào cổng (người lớn)', 'ADULT', 'Áp dụng khách đoàn từ 15 người') RETURNING id INTO ve_bana;
  INSERT INTO ticket_type(attraction_id, name, visitor_category, eligibility_conditions)
  VALUES (dl_hoian, 'Vé tham quan phố cổ (người lớn)', 'ADULT', 'Vé vào 5 điểm tham quan') RETURNING id INTO ve_hoian;

  INSERT INTO visa_type(code, name, description) VALUES ('DEMO-BG-EVISA', 'Visa điện tử Việt Nam', 'Dữ liệu minh hoạ') RETURNING id INTO vtype_visa;
  INSERT INTO visa_service(supplier_id, visa_type_id, name, country, service_level, service_location, processing_days, airport_code)
  VALUES (sup_vs, vtype_visa, 'Làm visa điện tử nhập cảnh Đà Nẵng', 'TW', 'STANDARD', 'Sân bay Đà Nẵng', 3, 'DAD') RETURNING id INTO dv_visa;

  -- 5) Hợp đồng giá khách sạn + bảng giá dịch vụ.
  INSERT INTO price_contract(supplier_id, recorded_by, contract_number, valid_from, valid_to, kind, note)
  VALUES (sup_ks1, seller, 'DEMO-BG-HD-KS1', '2026-11-01', '2027-10-31', 'ANNUAL', 'Hợp đồng năm khách đoàn') RETURNING id INTO hd_ks1;
  INSERT INTO price_contract(supplier_id, recorded_by, contract_number, valid_from, valid_to, kind, note)
  VALUES (sup_ks2, seller, 'DEMO-BG-HD-KS2', '2026-11-01', '2027-10-31', 'ANNUAL', 'Hợp đồng năm khách đoàn') RETURNING id INTO hd_ks2;

  INSERT INTO service_price(price_contract_id, season_id, market_segment_id, room_type_id, updated_by,
    unit_price, offer_price, currency_code, pricing_unit, single_supplement, valid_from, valid_to, conditions)
  VALUES (hd_ks1, season_id, seg, rt1, seller, 85, 75, 'USD', 'ROOM', 35, '2026-11-01', '2027-02-28',
          'Giá phòng/đêm, gồm ăn sáng và thuế phí') RETURNING id INTO g_rt1;
  INSERT INTO service_price(price_contract_id, season_id, market_segment_id, room_type_id, updated_by,
    unit_price, offer_price, currency_code, pricing_unit, single_supplement, valid_from, valid_to, conditions)
  VALUES (hd_ks2, season_id, seg, rt2, seller, 135, 120, 'USD', 'ROOM', 60, '2026-11-01', '2027-02-28',
          'Giá phòng/đêm, gồm ăn sáng và thuế phí') RETURNING id INTO g_rt2;

  INSERT INTO service_price(vehicle_route_id, vehicle_type_id, updated_by, unit_price, currency_code, pricing_unit,
    extra_km_price, valid_from, valid_to, conditions)
  VALUES (route_dn, vtype, seller, 520, 'USD', 'PACKAGE', 0.6, '2026-01-01', '2027-12-31',
          'Trọn gói cả hành trình 4 ngày; không nhân theo ngày') RETURNING id INTO g_xe_dn;
  INSERT INTO service_price(vehicle_route_id, vehicle_type_id, updated_by, unit_price, currency_code, pricing_unit,
    extra_km_price, valid_from, valid_to, conditions)
  VALUES (route_hue, vtype, seller, 390, 'USD', 'PACKAGE', 0.6, '2026-01-01', '2027-12-31',
          'Trọn gói cả hành trình 3 ngày') RETURNING id INTO g_xe_hue;

  INSERT INTO service_price(menu_package_id, updated_by, unit_price, currency_code, pricing_unit,
    foc_paid_quantity, foc_free_quantity, valid_from, valid_to, conditions)
  VALUES (set_trua, seller, 10, 'USD', 'PERSON', 20, 1, '2026-01-01', '2027-12-31', 'Đoàn 20 suất tặng 1') RETURNING id INTO g_trua;
  INSERT INTO service_price(menu_package_id, updated_by, unit_price, currency_code, pricing_unit,
    foc_paid_quantity, foc_free_quantity, valid_from, valid_to, conditions)
  VALUES (set_toi, seller, 14, 'USD', 'PERSON', 20, 1, '2026-01-01', '2027-12-31', 'Đoàn 20 suất tặng 1') RETURNING id INTO g_toi;

  INSERT INTO service_price(ticket_type_id, updated_by, unit_price, currency_code, pricing_unit,
    foc_paid_quantity, foc_free_quantity, valid_from, valid_to, conditions)
  VALUES (ve_bana, seller, 38, 'USD', 'PERSON', 20, 1, '2026-01-01', '2027-12-31', 'Giá đoàn, 20 vé tặng 1') RETURNING id INTO g_bana;
  INSERT INTO service_price(ticket_type_id, updated_by, unit_price, currency_code, pricing_unit,
    foc_paid_quantity, foc_free_quantity, valid_from, valid_to, conditions)
  VALUES (ve_hoian, seller, 5, 'USD', 'PERSON', 20, 1, '2026-01-01', '2027-12-31', 'Giá đoàn, 20 vé tặng 1') RETURNING id INTO g_hoian;

  INSERT INTO service_price(visa_service_id, updated_by, unit_price, currency_code, pricing_unit, valid_from, valid_to, conditions)
  VALUES (dv_visa, seller, 600000, 'VND', 'PERSON', '2026-01-01', '2027-12-31',
          'Thu theo đầu người, không miễn cho khách FOC') RETURNING id INTO g_visa;

  -- 6) Tỷ giá công ty (tham số, có lịch sử thay đổi).
  PERFORM set_config('app.change_reason', 'Tỷ giá công bố tháng 11/2026 (dữ liệu demo)', true);
  INSERT INTO reference(code, value) VALUES ('DEMO-BG-FX-VND-PER-USD', fx) ON CONFLICT (code) DO NOTHING;

  -- 7) Yêu cầu + tour 1: Đà Nẵng 4 ngày 3 đêm.
  INSERT INTO tour_request(partner_agent_id, request_code, start_date, adult_count, child_count, requirements)
  VALUES (partner, 'DEMO-BG-TR001', ngay_bd, 20, 0,
          'Đoàn 20 khách trả tiền + 1 trưởng đoàn FOC. 4 ngày 3 đêm. Cần 2 phương án khách sạn 4★ và 5★.')
  RETURNING id INTO req1;
  INSERT INTO tour(tour_request_id, created_by, code, name, duration_days, status, description)
  VALUES (req1, seller, 'DEMO-BG-T001', 'Đà Nẵng – Bà Nà – Hội An 4 ngày 3 đêm', 4, 'ACTIVE',
          'Chương trình tiêu chuẩn cho khách đoàn Đài Loan mùa đông.')
  RETURNING id INTO tour1;

  INSERT INTO tour_day(tour_id, day_number, title, description) VALUES
    (tour1, 1, 'Đón sân bay Đà Nẵng', 'Làm thủ tục visa, đón đoàn, ăn tối, nhận phòng.'),
    (tour1, 2, 'Bà Nà Hills',        'Cáp treo, Cầu Vàng, Làng Pháp. Ăn trưa và tối tại nhà hàng.'),
    (tour1, 3, 'Phố cổ Hội An',      'Tham quan phố cổ, chùa Cầu. Ăn trưa và tối tại nhà hàng.'),
    (tour1, 4, 'Tiễn sân bay',       'Trả phòng, mua sắm, tiễn đoàn ra sân bay.');
  SELECT id INTO d1 FROM tour_day WHERE tour_id = tour1 AND day_number = 1;
  SELECT id INTO d2 FROM tour_day WHERE tour_id = tour1 AND day_number = 2;
  SELECT id INTO d3 FROM tour_day WHERE tour_id = tour1 AND day_number = 3;
  SELECT id INTO d4 FROM tour_day WHERE tour_id = tour1 AND day_number = 4;

  INSERT INTO tour_item(tour_day_id, item_order, service_category, visa_service_id, service_price_id, description, quantity, unit)
  VALUES (d1, 1, 'VISA', dv_visa, g_visa, 'Visa nhập cảnh cho 21 khách', 21, 'PERSON') RETURNING id INTO ti_visa;
  INSERT INTO tour_item(tour_day_id, item_order, service_category, vehicle_route_id, vehicle_type_id, service_price_id, description, quantity, unit)
  VALUES (d1, 2, 'TRANSPORT', route_dn, vtype, g_xe_dn, 'Xe 29 chỗ trọn gói 4 ngày', 1, 'PACKAGE') RETURNING id INTO ti_xe;
  INSERT INTO tour_item(tour_day_id, item_order, service_category, menu_package_id, service_price_id, description, quantity, unit)
  VALUES (d1, 3, 'DINING', set_toi, g_toi, 'Ăn tối ngày 1', 21, 'PERSON') RETURNING id INTO ti_toi1;
  INSERT INTO tour_item(tour_day_id, item_order, service_category, room_type_id, service_price_id, description, quantity, unit)
  VALUES (d1, 4, 'ACCOMMODATION', rt1, g_rt1, 'Phương án A – Biển Ngọc 4★: 10 phòng, đêm 1', 10, 'ROOM') RETURNING id INTO ti_a1;
  INSERT INTO tour_item(tour_day_id, item_order, service_category, room_type_id, service_price_id, description, quantity, unit)
  VALUES (d1, 5, 'ACCOMMODATION', rt2, g_rt2, 'Phương án B – Hoàng Sa 5★: 10 phòng, đêm 1', 10, 'ROOM') RETURNING id INTO ti_b1;

  INSERT INTO tour_item(tour_day_id, item_order, service_category, ticket_type_id, service_price_id, description, quantity, unit)
  VALUES (d2, 1, 'ATTRACTION', ve_bana, g_bana, 'Vé Bà Nà Hills cho 21 khách', 21, 'PERSON') RETURNING id INTO ti_bana;
  INSERT INTO tour_item(tour_day_id, item_order, service_category, menu_package_id, service_price_id, description, quantity, unit)
  VALUES (d2, 2, 'DINING', set_trua, g_trua, 'Ăn trưa ngày 2', 21, 'PERSON') RETURNING id INTO ti_trua2;
  INSERT INTO tour_item(tour_day_id, item_order, service_category, menu_package_id, service_price_id, description, quantity, unit)
  VALUES (d2, 3, 'DINING', set_toi, g_toi, 'Ăn tối ngày 2', 21, 'PERSON') RETURNING id INTO ti_toi2;
  INSERT INTO tour_item(tour_day_id, item_order, service_category, room_type_id, service_price_id, description, quantity, unit)
  VALUES (d2, 4, 'ACCOMMODATION', rt1, g_rt1, 'Phương án A – Biển Ngọc 4★: 10 phòng, đêm 2', 10, 'ROOM') RETURNING id INTO ti_a2;
  INSERT INTO tour_item(tour_day_id, item_order, service_category, room_type_id, service_price_id, description, quantity, unit)
  VALUES (d2, 5, 'ACCOMMODATION', rt2, g_rt2, 'Phương án B – Hoàng Sa 5★: 10 phòng, đêm 2', 10, 'ROOM') RETURNING id INTO ti_b2;

  INSERT INTO tour_item(tour_day_id, item_order, service_category, ticket_type_id, service_price_id, description, quantity, unit)
  VALUES (d3, 1, 'ATTRACTION', ve_hoian, g_hoian, 'Vé phố cổ Hội An cho 21 khách', 21, 'PERSON') RETURNING id INTO ti_hoian;
  INSERT INTO tour_item(tour_day_id, item_order, service_category, menu_package_id, service_price_id, description, quantity, unit)
  VALUES (d3, 2, 'DINING', set_trua, g_trua, 'Ăn trưa ngày 3', 21, 'PERSON') RETURNING id INTO ti_trua3;
  INSERT INTO tour_item(tour_day_id, item_order, service_category, menu_package_id, service_price_id, description, quantity, unit)
  VALUES (d3, 3, 'DINING', set_toi, g_toi, 'Ăn tối ngày 3', 21, 'PERSON') RETURNING id INTO ti_toi3;
  INSERT INTO tour_item(tour_day_id, item_order, service_category, room_type_id, service_price_id, description, quantity, unit)
  VALUES (d3, 4, 'ACCOMMODATION', rt1, g_rt1, 'Phương án A – Biển Ngọc 4★: 10 phòng, đêm 3', 10, 'ROOM') RETURNING id INTO ti_a3;
  INSERT INTO tour_item(tour_day_id, item_order, service_category, room_type_id, service_price_id, description, quantity, unit)
  VALUES (d3, 5, 'ACCOMMODATION', rt2, g_rt2, 'Phương án B – Hoàng Sa 5★: 10 phòng, đêm 3', 10, 'ROOM') RETURNING id INTO ti_b3;

  INSERT INTO tour_item(tour_day_id, item_order, description)
  VALUES (d4, 1, 'Tiễn sân bay – đã nằm trong gói xe 4 ngày');

  -- 8) Báo giá 1 (đã gửi khách, hai phương án, có dự toán).
  INSERT INTO quotation(tour_id, partner_agent_id, market_segment_id, created_by, quotation_number,
    start_date, end_date, paying_guest_count, foc_guest_count, currency_code, exchange_rate_base_currency,
    exchange_rate, markup_percent, valid_until, single_room_supplement, status)
  VALUES (tour1, partner, seg, seller, 'DEMO-BG-Q001', ngay_bd, ngay_bd + 3, 20, 1, 'USD', 'VND',
          fx, 22, '2026-12-05', 35, 'DRAFT')
  RETURNING id INTO q1;

  INSERT INTO quotation_option(quotation_id, code, name, is_selected)
  VALUES (q1, 'A', 'Phương án A – khách sạn 4★ Biển Ngọc', true) RETURNING id INTO opt_a;
  INSERT INTO quotation_option(quotation_id, code, name, is_selected)
  VALUES (q1, 'B', 'Phương án B – khách sạn 5★ Hoàng Sa', false) RETURNING id INTO opt_b;

  -- Dòng dùng chung cho cả hai phương án.
  INSERT INTO quotation_item(quotation_id, tour_item_id, service_price_id, item_order, name, description,
    quantity, unit, supplier_foc_quantity, cost_quantity, sale_quantity,
    source_unit_price, source_currency_code, conversion_rate, cost_unit_price, unit_price, currency_code)
  VALUES (q1, ti_visa, g_visa, 1, 'Visa nhập cảnh', 'NCC thu đủ 21 người; công ty chịu phí cho khách FOC',
          21, 'PERSON', 0, 21, 20, 600000, 'VND', rate, 22.81, 28, 'USD') RETURNING id INTO qi;
  chung := ARRAY[qi];
  u_xe := qi;

  INSERT INTO quotation_item(quotation_id, tour_item_id, service_price_id, item_order, name, description,
    quantity, unit, cost_quantity, sale_quantity,
    source_unit_price, source_currency_code, conversion_rate, cost_unit_price, unit_price, currency_code)
  VALUES (q1, ti_xe, g_xe_dn, 2, 'Xe 29 chỗ trọn gói 4 ngày', 'Một gói cho cả hành trình, không nhân theo ngày',
          1, 'PACKAGE', 1, 1, 520, 'USD', 1, 520, 640, 'USD') RETURNING id INTO qi;
  chung := chung || qi;

  INSERT INTO quotation_item(quotation_id, tour_item_id, service_price_id, item_order, name, description,
    quantity, unit, supplier_foc_quantity, cost_quantity, sale_quantity,
    source_unit_price, source_currency_code, conversion_rate, cost_unit_price, unit_price, currency_code)
  VALUES (q1, ti_toi1, g_toi, 3, 'Ăn tối ngày 1', 'Set hải sản 8 món; NCC tặng 1 suất trên 20 suất',
          21, 'PERSON', 1, 20, 20, 14, 'USD', 1, 14, 17, 'USD') RETURNING id INTO qi;
  chung := chung || qi;

  INSERT INTO quotation_item(quotation_id, tour_item_id, service_price_id, item_order, name, description,
    quantity, unit, supplier_foc_quantity, cost_quantity, sale_quantity,
    source_unit_price, source_currency_code, conversion_rate, cost_unit_price, unit_price, currency_code)
  VALUES (q1, ti_bana, g_bana, 6, 'Vé Bà Nà Hills', 'Cáp treo + vào cổng; NCC tặng 1 vé trên 20 vé',
          21, 'PERSON', 1, 20, 20, 38, 'USD', 1, 38, 46, 'USD') RETURNING id INTO qi;
  chung := chung || qi;

  INSERT INTO quotation_item(quotation_id, tour_item_id, service_price_id, item_order, name,
    quantity, unit, supplier_foc_quantity, cost_quantity, sale_quantity,
    source_unit_price, source_currency_code, conversion_rate, cost_unit_price, unit_price, currency_code)
  VALUES (q1, ti_trua2, g_trua, 7, 'Ăn trưa ngày 2', 21, 'PERSON', 1, 20, 20, 10, 'USD', 1, 10, 12.5, 'USD') RETURNING id INTO qi;
  chung := chung || qi;
  INSERT INTO quotation_item(quotation_id, tour_item_id, service_price_id, item_order, name,
    quantity, unit, supplier_foc_quantity, cost_quantity, sale_quantity,
    source_unit_price, source_currency_code, conversion_rate, cost_unit_price, unit_price, currency_code)
  VALUES (q1, ti_toi2, g_toi, 8, 'Ăn tối ngày 2', 21, 'PERSON', 1, 20, 20, 14, 'USD', 1, 14, 17, 'USD') RETURNING id INTO qi;
  chung := chung || qi;
  INSERT INTO quotation_item(quotation_id, tour_item_id, service_price_id, item_order, name,
    quantity, unit, supplier_foc_quantity, cost_quantity, sale_quantity,
    source_unit_price, source_currency_code, conversion_rate, cost_unit_price, unit_price, currency_code)
  VALUES (q1, ti_hoian, g_hoian, 11, 'Vé phố cổ Hội An', 21, 'PERSON', 1, 20, 20, 5, 'USD', 1, 5, 6.5, 'USD') RETURNING id INTO qi;
  chung := chung || qi;
  INSERT INTO quotation_item(quotation_id, tour_item_id, service_price_id, item_order, name,
    quantity, unit, supplier_foc_quantity, cost_quantity, sale_quantity,
    source_unit_price, source_currency_code, conversion_rate, cost_unit_price, unit_price, currency_code)
  VALUES (q1, ti_trua3, g_trua, 12, 'Ăn trưa ngày 3', 21, 'PERSON', 1, 20, 20, 10, 'USD', 1, 10, 12.5, 'USD') RETURNING id INTO qi;
  chung := chung || qi;
  INSERT INTO quotation_item(quotation_id, tour_item_id, service_price_id, item_order, name,
    quantity, unit, supplier_foc_quantity, cost_quantity, sale_quantity,
    source_unit_price, source_currency_code, conversion_rate, cost_unit_price, unit_price, currency_code)
  VALUES (q1, ti_toi3, g_toi, 13, 'Ăn tối ngày 3', 21, 'PERSON', 1, 20, 20, 14, 'USD', 1, 14, 17, 'USD') RETURNING id INTO qi;
  chung := chung || qi;

  -- Dòng riêng phương án A (4★) và B (5★).
  INSERT INTO quotation_item(quotation_id, tour_item_id, service_price_id, item_order, name,
    quantity, unit, cost_quantity, sale_quantity,
    source_unit_price, source_currency_code, conversion_rate, cost_unit_price, unit_price, currency_code)
  VALUES (q1, ti_a1, g_rt1, 4, 'Khách sạn 4★ Biển Ngọc – đêm 1', 10, 'ROOM', 10, 10, 75, 'USD', 1, 75, 92, 'USD') RETURNING id INTO qi;
  dong_a := ARRAY[qi];
  INSERT INTO quotation_item(quotation_id, tour_item_id, service_price_id, item_order, name,
    quantity, unit, cost_quantity, sale_quantity,
    source_unit_price, source_currency_code, conversion_rate, cost_unit_price, unit_price, currency_code)
  VALUES (q1, ti_a2, g_rt1, 9, 'Khách sạn 4★ Biển Ngọc – đêm 2', 10, 'ROOM', 10, 10, 75, 'USD', 1, 75, 92, 'USD') RETURNING id INTO qi;
  dong_a := dong_a || qi;
  INSERT INTO quotation_item(quotation_id, tour_item_id, service_price_id, item_order, name,
    quantity, unit, cost_quantity, sale_quantity,
    source_unit_price, source_currency_code, conversion_rate, cost_unit_price, unit_price, currency_code)
  VALUES (q1, ti_a3, g_rt1, 14, 'Khách sạn 4★ Biển Ngọc – đêm 3', 10, 'ROOM', 10, 10, 75, 'USD', 1, 75, 92, 'USD') RETURNING id INTO qi;
  dong_a := dong_a || qi;

  INSERT INTO quotation_item(quotation_id, tour_item_id, service_price_id, item_order, name,
    quantity, unit, cost_quantity, sale_quantity,
    source_unit_price, source_currency_code, conversion_rate, cost_unit_price, unit_price, currency_code)
  VALUES (q1, ti_b1, g_rt2, 5, 'Khách sạn 5★ Hoàng Sa – đêm 1', 10, 'ROOM', 10, 10, 120, 'USD', 1, 120, 148, 'USD') RETURNING id INTO qi;
  dong_b := ARRAY[qi];
  INSERT INTO quotation_item(quotation_id, tour_item_id, service_price_id, item_order, name,
    quantity, unit, cost_quantity, sale_quantity,
    source_unit_price, source_currency_code, conversion_rate, cost_unit_price, unit_price, currency_code)
  VALUES (q1, ti_b2, g_rt2, 10, 'Khách sạn 5★ Hoàng Sa – đêm 2', 10, 'ROOM', 10, 10, 120, 'USD', 1, 120, 148, 'USD') RETURNING id INTO qi;
  dong_b := dong_b || qi;
  INSERT INTO quotation_item(quotation_id, tour_item_id, service_price_id, item_order, name,
    quantity, unit, cost_quantity, sale_quantity,
    source_unit_price, source_currency_code, conversion_rate, cost_unit_price, unit_price, currency_code)
  VALUES (q1, ti_b3, g_rt2, 15, 'Khách sạn 5★ Hoàng Sa – đêm 3', 10, 'ROOM', 10, 10, 120, 'USD', 1, 120, 148, 'USD') RETURNING id INTO qi;
  dong_b := dong_b || qi;

  INSERT INTO quotation_option_item SELECT opt_a, unnest(chung || dong_a);
  INSERT INTO quotation_option_item SELECT opt_b, unnest(chung || dong_b);

  -- Ghi nhận tỷ giá đã áp cho dòng visa (dòng duy nhất phải quy đổi).
  INSERT INTO pricing_rule_application(quotation_id, quotation_item_id, reference_history_id, value_snapshot, unit, amount_before, amount_after)
  SELECT q1, u_xe, rh.id, fx, 'VND_PER_USD', 600000, 22.81
  FROM reference_history rh JOIN reference r ON r.id = rh.reference_id
  WHERE r.code = 'DEMO-BG-FX-VND-PER-USD' AND rh.effective_to IS NULL;

  INSERT INTO quotation_pax_tier(quotation_id, min_paying_guests, max_paying_guests) VALUES
    (q1, 15, 19), (q1, 20, 24), (q1, 25, 29);

  INSERT INTO quotation_term(quotation_id, term_type, content, language_code, item_order) VALUES
    (q1, 'INCLUSION',   'Xe trọn gói 4 ngày, 3 đêm khách sạn (2 khách/phòng), các bữa ăn theo chương trình, vé tham quan, visa nhập cảnh, hướng dẫn viên tiếng Hoa.', 'vi', 1),
    (q1, 'EXCLUSION',   'Vé máy bay quốc tế, đồ uống, chi tiêu cá nhân, tip lái xe và hướng dẫn viên, bảo hiểm du lịch.', 'vi', 2),
    (q1, 'FOC',         '20 khách trả tiền kèm 1 trưởng đoàn miễn phí. Mức miễn phí của từng nhà cung cấp ghi trên từng dòng dịch vụ.', 'vi', 3),
    (q1, 'SINGLE_ROOM', 'Phụ thu phòng đơn 35 USD/đêm đối với phương án A, 60 USD/đêm đối với phương án B.', 'vi', 4),
    (q1, 'PAYMENT',     'Đặt cọc 50% khi xác nhận, thanh toán phần còn lại trước ngày khởi hành 7 ngày.', 'vi', 5),
    (q1, 'VALIDITY',    'Báo giá có hiệu lực đến 05/12/2026; giá có thể thay đổi nếu tỷ giá biến động quá 3%.', 'vi', 6);

  PERFORM send_quotation(q1, 'Gửi bản chào giá lần đầu kèm hai phương án A/B theo yêu cầu của Formosa Holidays.');
  PERFORM generate_cost_estimate(q1, 'DEMO-BG-CE001');

  -- 9) Phiên bản 2 của cùng số báo giá: bản nháp để demo sửa giá (giá bán +5%).
  INSERT INTO quotation(tour_id, partner_agent_id, market_segment_id, created_by, quotation_number, version_number,
    start_date, end_date, paying_guest_count, foc_guest_count, currency_code, exchange_rate_base_currency,
    exchange_rate, markup_percent, valid_until, single_room_supplement)
  VALUES (tour1, partner, seg, seller, 'DEMO-BG-Q001', 2, ngay_bd, ngay_bd + 3, 20, 1, 'USD', 'VND',
          fx, 25, '2026-12-05', 35)
  RETURNING id INTO q1v2;
  INSERT INTO quotation_item(quotation_id, tour_item_id, service_price_id, item_order, name, description,
    quantity, unit, supplier_foc_quantity, cost_quantity, sale_quantity,
    source_unit_price, source_currency_code, conversion_rate, cost_unit_price, unit_price, currency_code)
  SELECT q1v2, tour_item_id, service_price_id, item_order, name, description,
    quantity, unit, supplier_foc_quantity, cost_quantity, sale_quantity,
    source_unit_price, source_currency_code, conversion_rate, cost_unit_price, ROUND(unit_price * 1.05, 2), currency_code
  FROM v_active_quotation_items WHERE quotation_id = q1;
  INSERT INTO quotation_term(quotation_id, term_type, content, language_code, item_order)
  SELECT q1v2, term_type, content, language_code, item_order FROM quotation_term WHERE quotation_id = q1;

  -- 10) Tour 2: Đà Nẵng – Huế 3 ngày, dùng cho các báo giá trạng thái khác.
  INSERT INTO tour_request(partner_agent_id, request_code, start_date, adult_count, child_count, requirements)
  VALUES (partner, 'DEMO-BG-TR002', ngay_bd2, 16, 0, 'Đoàn 16 khách, 3 ngày 2 đêm, khách sạn 4★.')
  RETURNING id INTO req2;
  INSERT INTO tour(tour_request_id, created_by, code, name, duration_days, status, description)
  VALUES (req2, seller, 'DEMO-BG-T002', 'Đà Nẵng – Huế 3 ngày 2 đêm', 3, 'ACTIVE', 'Chương trình rút gọn.')
  RETURNING id INTO tour2;
  INSERT INTO tour_day(tour_id, day_number, title, description) VALUES
    (tour2, 1, 'Đón đoàn tại Đà Nẵng', 'Đón sân bay, ăn tối, nhận phòng.'),
    (tour2, 2, 'Huế',                  'Đại Nội, chùa Thiên Mụ, ăn trưa.'),
    (tour2, 3, 'Tiễn đoàn',            'Trả phòng, tiễn sân bay.');
  SELECT id INTO e1 FROM tour_day WHERE tour_id = tour2 AND day_number = 1;
  SELECT id INTO e2 FROM tour_day WHERE tour_id = tour2 AND day_number = 2;
  SELECT id INTO e3 FROM tour_day WHERE tour_id = tour2 AND day_number = 3;

  INSERT INTO tour_item(tour_day_id, item_order, service_category, vehicle_route_id, vehicle_type_id, service_price_id, description, quantity, unit)
  VALUES (e1, 1, 'TRANSPORT', route_hue, vtype, g_xe_hue, 'Xe 29 chỗ trọn gói 3 ngày', 1, 'PACKAGE') RETURNING id INTO u_xe;
  INSERT INTO tour_item(tour_day_id, item_order, service_category, menu_package_id, service_price_id, description, quantity, unit)
  VALUES (e1, 2, 'DINING', set_toi, g_toi, 'Ăn tối ngày 1', 16, 'PERSON') RETURNING id INTO u_an;
  INSERT INTO tour_item(tour_day_id, item_order, service_category, room_type_id, service_price_id, description, quantity, unit)
  VALUES (e1, 3, 'ACCOMMODATION', rt1, g_rt1, 'Biển Ngọc 4★: 8 phòng, đêm 1', 8, 'ROOM') RETURNING id INTO u_ks1;
  INSERT INTO tour_item(tour_day_id, item_order, service_category, ticket_type_id, service_price_id, description, quantity, unit)
  VALUES (e2, 1, 'ATTRACTION', ve_hoian, g_hoian, 'Vé tham quan cho 16 khách', 16, 'PERSON') RETURNING id INTO u_ve;
  INSERT INTO tour_item(tour_day_id, item_order, service_category, room_type_id, service_price_id, description, quantity, unit)
  VALUES (e2, 2, 'ACCOMMODATION', rt1, g_rt1, 'Biển Ngọc 4★: 8 phòng, đêm 2', 8, 'ROOM') RETURNING id INTO u_ks2;
  INSERT INTO tour_item(tour_day_id, item_order, description) VALUES (e3, 1, 'Tiễn sân bay – đã nằm trong gói xe');

  -- 11) Báo giá 2: đã xác nhận (có dự toán) — dùng demo vòng đời trọn vẹn.
  INSERT INTO quotation(tour_id, partner_agent_id, market_segment_id, created_by, quotation_number,
    start_date, end_date, paying_guest_count, foc_guest_count, currency_code, exchange_rate_base_currency,
    exchange_rate, markup_percent, valid_until, single_room_supplement)
  VALUES (tour2, partner, seg, seller, 'DEMO-BG-Q002', ngay_bd2, ngay_bd2 + 2, 16, 0, 'USD', 'VND',
          fx, 20, '2026-12-20', 35)
  RETURNING id INTO q2;
  INSERT INTO quotation_item(quotation_id, tour_item_id, service_price_id, item_order, name,
    quantity, unit, cost_quantity, sale_quantity,
    source_unit_price, source_currency_code, conversion_rate, cost_unit_price, unit_price, currency_code) VALUES
    (q2, u_xe,  g_xe_hue, 1, 'Xe 29 chỗ trọn gói 3 ngày',          1,  'PACKAGE', 1,  1,  390, 'USD', 1, 390, 470, 'USD'),
    (q2, u_an,  g_toi,    2, 'Ăn tối ngày 1',                      16, 'PERSON',  16, 16, 14,  'USD', 1, 14,  17,  'USD'),
    (q2, u_ks1, g_rt1,    3, 'Khách sạn 4★ Biển Ngọc – đêm 1',     8,  'ROOM',    8,  8,  75,  'USD', 1, 75,  90,  'USD'),
    (q2, u_ve,  g_hoian,  4, 'Vé tham quan',                       16, 'PERSON',  16, 16, 5,   'USD', 1, 5,   6.5, 'USD'),
    (q2, u_ks2, g_rt1,    5, 'Khách sạn 4★ Biển Ngọc – đêm 2',     8,  'ROOM',    8,  8,  75,  'USD', 1, 75,  90,  'USD');
  INSERT INTO quotation_term(quotation_id, term_type, content, language_code, item_order) VALUES
    (q2, 'INCLUSION', 'Xe trọn gói, 2 đêm khách sạn 4★, 1 bữa tối, vé tham quan, hướng dẫn viên.', 'vi', 1),
    (q2, 'EXCLUSION', 'Vé máy bay, đồ uống, chi tiêu cá nhân.', 'vi', 2);
  PERFORM send_quotation(q2, 'Gửi bản chào giá cho đoàn 16 khách khởi hành 10/01/2027.');
  PERFORM review_quotation(q2, 'Đối tác đã nhận, đang trình khách đoàn duyệt ngân sách.');
  PERFORM confirm_quotation(q2, 'Đối tác đồng ý toàn bộ dịch vụ và đã chuyển cọc 50%.');
  PERFORM generate_cost_estimate(q2, 'DEMO-BG-CE002');

  -- 12) Báo giá 3: bản nháp còn thiếu dịch vụ — dùng demo thao tác thêm/sửa dòng.
  INSERT INTO quotation(tour_id, partner_agent_id, market_segment_id, created_by, quotation_number,
    start_date, end_date, paying_guest_count, foc_guest_count, currency_code, exchange_rate_base_currency,
    exchange_rate, markup_percent, valid_until)
  VALUES (tour2, partner, seg, seller, 'DEMO-BG-Q003', ngay_bd2, ngay_bd2 + 2, 16, 1, 'USD', 'VND',
          fx, 18, '2026-12-25')
  RETURNING id INTO q3;
  INSERT INTO quotation_item(quotation_id, tour_item_id, service_price_id, item_order, name, description,
    quantity, unit, cost_quantity, sale_quantity,
    source_unit_price, source_currency_code, conversion_rate, cost_unit_price, unit_price, currency_code)
  VALUES (q3, u_xe, g_xe_hue, 1, 'Xe 29 chỗ trọn gói 3 ngày', 'Mới nhập xe; còn thiếu khách sạn và ăn uống',
          1, 'PACKAGE', 1, 1, 390, 'USD', 1, 390, 460, 'USD');

  -- 13) Báo giá 4: đã gửi rồi huỷ — dùng demo bộ lọc trạng thái.
  INSERT INTO quotation(tour_id, partner_agent_id, market_segment_id, created_by, quotation_number,
    start_date, end_date, paying_guest_count, foc_guest_count, currency_code, exchange_rate_base_currency,
    exchange_rate, markup_percent, valid_until)
  VALUES (tour2, partner, seg, seller, 'DEMO-BG-Q004', ngay_bd2, ngay_bd2 + 2, 16, 0, 'USD', 'VND',
          fx, 30, '2026-12-01')
  RETURNING id INTO q4;
  INSERT INTO quotation_item(quotation_id, tour_item_id, service_price_id, item_order, name,
    quantity, unit, cost_quantity, sale_quantity,
    source_unit_price, source_currency_code, conversion_rate, cost_unit_price, unit_price, currency_code) VALUES
    (q4, u_xe,  g_xe_hue, 1, 'Xe 29 chỗ trọn gói 3 ngày',       1, 'PACKAGE', 1, 1, 390, 'USD', 1, 390, 510, 'USD'),
    (q4, u_ks1, g_rt1,    2, 'Khách sạn 4★ Biển Ngọc – đêm 1',  8, 'ROOM',    8, 8, 75,  'USD', 1, 75,  98,  'USD'),
    (q4, u_ks2, g_rt1,    3, 'Khách sạn 4★ Biển Ngọc – đêm 2',  8, 'ROOM',    8, 8, 75,  'USD', 1, 75,  98,  'USD');
  PERFORM send_quotation(q4, 'Gửi bản chào giá mức markup 30% theo bảng giá muộn.');
  PERFORM cancel_quotation(q4, 'Khách chốt với đơn vị khác do giá cao hơn 15%.');

  -- 14) Báo giá 5: đã gửi và đang ở trạng thái “Đang xem xét” — dùng demo trạng thái mới
  -- cùng lý do trạng thái và dòng thời gian lịch sử (quotation_status_history).
  INSERT INTO quotation(tour_id, partner_agent_id, market_segment_id, created_by, quotation_number,
    start_date, end_date, paying_guest_count, foc_guest_count, currency_code, exchange_rate_base_currency,
    exchange_rate, markup_percent, valid_until)
  VALUES (tour2, partner, seg, seller, 'DEMO-BG-Q005', ngay_bd2, ngay_bd2 + 2, 16, 1, 'USD', 'VND',
          fx, 20, '2026-12-20')
  RETURNING id INTO q5;
  INSERT INTO quotation_item(quotation_id, tour_item_id, service_price_id, item_order, name,
    quantity, unit, cost_quantity, sale_quantity,
    source_unit_price, source_currency_code, conversion_rate, cost_unit_price, unit_price, currency_code) VALUES
    (q5, u_xe,  g_xe_hue, 1, 'Xe 29 chỗ trọn gói 3 ngày',       1, 'PACKAGE', 1, 1, 390, 'USD', 1, 390, 468, 'USD'),
    (q5, u_ks1, g_rt1,    2, 'Khách sạn 4★ Biển Ngọc – đêm 1',  8, 'ROOM',    8, 8, 75,  'USD', 1, 75,  90,  'USD'),
    (q5, u_ks2, g_rt1,    3, 'Khách sạn 4★ Biển Ngọc – đêm 2',  8, 'ROOM',    8, 8, 75,  'USD', 1, 75,  90,  'USD'),
    (q5, u_an,  g_toi,    4, 'Bữa tối đặc sản',                  17, 'PERSON', 17, 17, 14,  'USD', 1, 14,  17,  'USD'),
    (q5, u_ve,  g_hoian,  5, 'Vé tham quan phố cổ',                 17, 'PERSON', 17, 17, 5,   'USD', 1, 5,   6,   'USD');
  INSERT INTO quotation_term(quotation_id, term_type, content, language_code, item_order) VALUES
    (q5, 'INCLUSION', 'Xe trọn gói, 2 đêm khách sạn 4★, 1 bữa tối, vé tham quan.', 'vi', 1),
    (q5, 'EXCLUSION', 'Vé máy bay, bảo hiểm, chi tiêu cá nhân.', 'vi', 2);
  PERFORM send_quotation(q5, 'Gửi bản chào giá cho đoàn incentive 16 khách + 1 FOC.');
  PERFORM review_quotation(q5, 'Đối tác đang so sánh với 2 nhà cung cấp khác, hạn trả lời 25/11/2026.');

  -- 15) Tour mẫu DEMO-BG-T003: CỐ TÍNH không gắn báo giá nào, để luôn hiện trong danh sách
  -- “Tour mẫu” (toursRepository loại mọi tour đã có báo giá) — dùng để tự tay tạo báo giá trên UI.
  -- Mọi dòng đều đã gắn service_price_id nên /tours/:id/price-preview sẽ thấy đủ giá.
  INSERT INTO tour_request(partner_agent_id, request_code, start_date, adult_count, child_count, requirements)
  VALUES (partner, 'DEMO-BG-TR003', ngay_bd2, 16, 0, 'Đoàn 16 khách, 3 ngày 2 đêm — chưa báo giá.')
  RETURNING id INTO req3;
  INSERT INTO tour(tour_request_id, created_by, code, name, duration_days, status, description)
  VALUES (req3, seller, 'DEMO-BG-T003', 'Đà Nẵng – Huế 3 ngày 2 đêm (tour mẫu chưa báo giá)', 3, 'ACTIVE',
          'Tour mẫu dùng để demo tự tạo báo giá. Đừng gắn báo giá vào seed này.')
  RETURNING id INTO tour3;
  INSERT INTO tour_day(tour_id, day_number, title, description) VALUES
    (tour3, 1, 'Đón đoàn tại Đà Nẵng', 'Đón sân bay, ăn tối, nhận phòng.'),
    (tour3, 2, 'Huế',                  'Đại Nội, chùa Thiên Mụ, tham quan phố cổ.'),
    (tour3, 3, 'Tiễn đoàn',            'Trả phòng, tiễn sân bay.');
  SELECT id INTO f1 FROM tour_day WHERE tour_id = tour3 AND day_number = 1;
  SELECT id INTO f2 FROM tour_day WHERE tour_id = tour3 AND day_number = 2;
  SELECT id INTO f3 FROM tour_day WHERE tour_id = tour3 AND day_number = 3;
  INSERT INTO tour_item(tour_day_id, item_order, service_category, vehicle_route_id, vehicle_type_id, service_price_id, description, quantity, unit)
  VALUES (f1, 1, 'TRANSPORT', route_hue, vtype, g_xe_hue, 'Xe 29 chỗ trọn gói 3 ngày', 1, 'PACKAGE');
  INSERT INTO tour_item(tour_day_id, item_order, service_category, menu_package_id, service_price_id, description, quantity, unit)
  VALUES (f1, 2, 'DINING', set_toi, g_toi, 'Ăn tối ngày 1', 16, 'PERSON');
  INSERT INTO tour_item(tour_day_id, item_order, service_category, room_type_id, service_price_id, description, quantity, unit)
  VALUES (f1, 3, 'ACCOMMODATION', rt1, g_rt1, 'Biển Ngọc 4★: 8 phòng, đêm 1', 8, 'ROOM');
  INSERT INTO tour_item(tour_day_id, item_order, service_category, ticket_type_id, service_price_id, description, quantity, unit)
  VALUES (f2, 1, 'ATTRACTION', ve_hoian, g_hoian, 'Vé tham quan cho 16 khách', 16, 'PERSON');
  INSERT INTO tour_item(tour_day_id, item_order, service_category, room_type_id, service_price_id, description, quantity, unit)
  VALUES (f2, 2, 'ACCOMMODATION', rt1, g_rt1, 'Biển Ngọc 4★: 8 phòng, đêm 2', 8, 'ROOM');
  -- Ngày 3 cố tình không có dòng dịch vụ: POST /tours/:id/quotations từ chối tour có dòng
  -- thiếu service_category ('Cần phân loại tất cả dịch vụ của tour'), mà tiễn sân bay đã nằm trong gói xe.

  RAISE NOTICE 'Đã tạo dữ liệu demo báo giá: Q001 (SENT, 2 phương án + dự toán, có bản nháp v2), Q002 (SENT → UNDER_REVIEW → CONFIRMED + dự toán), Q003 (DRAFT), Q004 (CANCELLED), Q005 (UNDER_REVIEW). Mọi lần đổi trạng thái đều kèm lý do trong quotation_status_history. Tour mẫu DEMO-BG-T003 chưa gắn báo giá để tự tạo trên UI.';
END
$seed$;

COMMIT;

SELECT '--- Báo giá demo ---' AS phan;
SELECT quotation_number, version_number, status, paying_guest_count AS khach,
       total_cost_amount AS gia_von, total_amount AS gia_ban, price_per_person AS tren_khach, currency_code
FROM bbk_travel.quotation WHERE quotation_number LIKE 'DEMO-BG-%'
ORDER BY quotation_number, version_number;

SELECT '--- Phương án của Q001 ---' AS phan;
SELECT code, name, is_selected, total_cost_amount, total_amount, price_per_person
FROM bbk_travel.v_quotation_option_totals
WHERE quotation_id = (SELECT id FROM bbk_travel.quotation WHERE quotation_number = 'DEMO-BG-Q001' AND version_number = 1)
ORDER BY code;

SELECT '--- Dự toán ---' AS phan;
SELECT estimate_number, currency_code, estimated_receipts AS doanh_thu, estimated_cost AS chi_phi, estimated_difference AS lai
FROM bbk_travel.v_cost_estimate_summary WHERE estimate_number LIKE 'DEMO-BG-%' ORDER BY estimate_number;

SELECT '--- Lịch sử trạng thái báo giá ---' AS phan;
SELECT q.quotation_number, q.version_number, h.from_status, h.to_status, h.reason,
       concat_ws(' ', u.last_name, u.middle_name, u.first_name) AS nguoi_doi, h.changed_at
FROM bbk_travel.quotation_status_history h
JOIN bbk_travel.quotation q ON q.id = h.quotation_id
LEFT JOIN bbk_travel.app_user u ON u.id = h.changed_by
WHERE q.quotation_number LIKE 'DEMO-BG-%'
ORDER BY q.quotation_number, q.version_number, h.changed_at, h.id;

SELECT '--- Tour mẫu còn trống (tự tạo báo giá được) ---' AS phan;
SELECT t.code, t.name, t.duration_days, t.status,
       (SELECT count(*) FROM bbk_travel.tour_item ti
          JOIN bbk_travel.tour_day td ON td.id = ti.tour_day_id WHERE td.tour_id = t.id) AS so_dong
FROM bbk_travel.tour t
WHERE t.code LIKE 'DEMO-BG-%'
  AND NOT EXISTS (SELECT 1 FROM bbk_travel.quotation q WHERE q.tour_id = t.id)
ORDER BY t.code;
