-- DỮ LIỆU DEMO cho kịch bản demo báo giá tour "Phải lòng Phú Quốc 5 ngày 4 đêm" (đoàn khách Trung Quốc).
-- Tên khách sạn / điểm tham quan lấy theo brochure của đại lý; GIÁ, HỢP ĐỒNG, ĐỊA CHỈ LÀ GIẢ ĐỊNH, không phải
-- giá thật của nhà cung cấp. Phú Quốc thuộc tỉnh An Giang (AN-GIANG) sau sắp xếp 34 tỉnh.
--
--   * Khách sạn 5★ quốc tế: Wyndham Grand (phương án 1) và Sonaga Beach Resort (khách sạn tương đương: cùng khu
--     vực, cùng hạng, đều có giá) — có giá mùa Đông 2026–2027.
--   * Best Western Premier Sonasea: có NCC, hạng phòng, hợp đồng nhưng CỐ Ý KHÔNG CÓ GIÁ — để Nhân viên giá
--     nhập bảng giá trực tiếp trong buổi demo (cảnh 3).
--   * Sun World Hòn Thơm: vé cáp treo + công viên nước (người lớn / trẻ em).
--   * Nhà hàng: buffet Hòn Thơm, món Việt Dương Đông (trưa + tối), bún đặc sản Phú Quốc.
--   * Xe: đón/tiễn sân bay, tham quan Nam đảo, tham quan Dương Đông — xe 29 và 45 chỗ.
-- Giá áp mọi thị trường (market_segment_id NULL), mùa DONG2627 (01/11/2026–28/02/2027) → chọn ngày đi trong
-- khoảng này khi demo. Chỉ có giá (service_price), không có bảng giá.
--
-- Không gán ID cố định, không xoá dữ liệu khác. Chạy lại được (idempotent). Gỡ bằng 08_seed_phu_quoc_down.sql.
-- Namespace: mã NCC DEMO-PQ-*.
SET search_path = bbk_travel;

BEGIN;

INSERT INTO season (code, name, start_date, end_date, season_type, priority, default_surcharge_pct)
VALUES ('DONG2627', 'Đông 2026–2027', '2026-11-01', '2027-02-28', 'PEAK', 5, 0)
ON CONFLICT (code) DO UPDATE
   SET name = EXCLUDED.name, start_date = EXCLUDED.start_date, end_date = EXCLUDED.end_date,
       season_type = EXCLUDED.season_type, disabled = false;

DO $$
DECLARE
  v_user   BIGINT := COALESCE((SELECT id FROM app_user WHERE employee_code = 'NV-LT'),
                              (SELECT id FROM app_user ORDER BY id LIMIT 1));
  v_season BIGINT := (SELECT id FROM season WHERE code = 'DONG2627');
  v_vn     BIGINT := (SELECT id FROM country WHERE code = 'VN');
  v_area   BIGINT := (SELECT id FROM administrative_area WHERE code = 'AN-GIANG');
  r        RECORD;
  m        RECORD;
  v_sup    BIGINT;
  v_place  BIGINT;
  v_item   BIGINT;
  v_vt     BIGINT;
  v_hd     BIGINT;
BEGIN
  IF v_area IS NULL THEN
    RAISE EXCEPTION 'Thiếu khu vực AN-GIANG (migration 0018_supplier_area chưa chạy?)';
  END IF;

  -- Khách sạn: mã, tên, tên EN, địa chỉ, có giá không, NET/phòng/đêm (USD), phụ thu phòng đơn.
  FOR r IN
    SELECT * FROM (VALUES
      ('DEMO-PQ-KS-01', 'Wyndham Grand Phú Quốc',         'Wyndham Grand Phu Quoc',                   'Bãi Dài, Phú Quốc, An Giang',  true,  118, 98),
      ('DEMO-PQ-KS-02', 'Sonaga Beach Resort & Villas',   'Sonaga Beach Resort & Villas Phu Quoc',    'Bãi Ông Lang, Phú Quốc, An Giang', true, 112, 92),
      ('DEMO-PQ-KS-03', 'Best Western Premier Sonasea',   'Best Western Premier Sonasea Phu Quoc',    'Bãi Trường, Phú Quốc, An Giang', false, NULL, NULL)
    ) AS t(code, name, name_en, address, priced, net, single)
  LOOP
    INSERT INTO supplier (code, name, name_en, service_category, status, country_id, administrative_area_id, address)
    VALUES (r.code, r.name, r.name_en, 'ACCOMMODATION', 'ACTIVE', v_vn, v_area, r.address)
    ON CONFLICT (code) DO UPDATE
       SET name = EXCLUDED.name, name_en = EXCLUDED.name_en, status = 'ACTIVE',
           administrative_area_id = EXCLUDED.administrative_area_id, address = EXCLUDED.address;
    SELECT id INTO v_sup FROM supplier WHERE code = r.code;

    SELECT id INTO v_place FROM hotel WHERE supplier_id = v_sup;
    IF v_place IS NULL THEN
      INSERT INTO hotel (supplier_id, supplier_category, name, name_en, star_rating, equivalent_tier, address)
      VALUES (v_sup, 'ACCOMMODATION', r.name, r.name_en, 5, 'INTERNATIONAL', r.address)
      RETURNING id INTO v_place;
    ELSE
      UPDATE hotel SET name = r.name, name_en = r.name_en, star_rating = 5, equivalent_tier = 'INTERNATIONAL',
                       address = r.address
       WHERE id = v_place;
    END IF;

    SELECT id INTO v_item FROM room_type WHERE hotel_id = v_place AND name = 'Deluxe';
    IF v_item IS NULL THEN
      INSERT INTO room_type (hotel_id, name, name_en, max_occupancy, bed_type, is_active)
      VALUES (v_place, 'Deluxe', 'Deluxe', 2, 'Twin', true)
      RETURNING id INTO v_item;
    END IF;

    INSERT INTO price_contract (supplier_id, recorded_by, contract_number, valid_from, valid_to, kind, negotiating, note)
    VALUES (v_sup, v_user, r.code || '-2026', '2026-11-01', '2027-10-31', 'ANNUAL', false,
            'Hợp đồng demo, giá giả định.')
    ON CONFLICT (supplier_id, contract_number) DO NOTHING;
    SELECT id INTO v_hd FROM price_contract WHERE supplier_id = v_sup AND contract_number = r.code || '-2026';

    IF r.priced THEN
      INSERT INTO service_price (price_contract_id, season_id, market_segment_id, room_type_id, updated_by,
                                 unit_price, offer_price, currency_code, pricing_unit, single_supplement,
                                 foc_paid_quantity, foc_free_quantity, valid_from, valid_to, is_active, conditions)
      SELECT v_hd, v_season, NULL, v_item, v_user, r.net, r.net, 'USD', 'ROOM', r.single,
             15, 1, '2026-11-01', '2027-02-28', true, 'Giá/phòng/đêm, 2 khách/phòng, gồm ăn sáng (demo).'
       WHERE NOT EXISTS (SELECT 1 FROM service_price p WHERE p.price_contract_id = v_hd AND p.room_type_id = v_item);
    END IF;
  END LOOP;

  -- Sun World Hòn Thơm: vé cáp treo + công viên nước (VND/khách).
  INSERT INTO supplier (code, name, name_en, service_category, status, country_id, administrative_area_id, address)
  VALUES ('DEMO-PQ-CD-01', 'Sun World Hòn Thơm', 'Sun World Hon Thom', 'ATTRACTION', 'ACTIVE', v_vn, v_area,
          'Bãi Đất Đỏ, An Thới, Phú Quốc, An Giang')
  ON CONFLICT (code) DO UPDATE
     SET name = EXCLUDED.name, name_en = EXCLUDED.name_en, status = 'ACTIVE',
         administrative_area_id = EXCLUDED.administrative_area_id;
  SELECT id INTO v_sup FROM supplier WHERE code = 'DEMO-PQ-CD-01';

  SELECT id INTO v_place FROM attraction WHERE supplier_id = v_sup AND name = 'Công viên Hòn Thơm';
  IF v_place IS NULL THEN
    INSERT INTO attraction (supplier_id, supplier_category, name, name_en, address, status)
    VALUES (v_sup, 'ATTRACTION', 'Công viên Hòn Thơm', 'Hon Thom Nature Park', 'Hòn Thơm, Phú Quốc', 'ACTIVE')
    RETURNING id INTO v_place;
  END IF;

  INSERT INTO price_contract (supplier_id, recorded_by, contract_number, valid_from, valid_to, kind, negotiating, note)
  VALUES (v_sup, v_user, 'DEMO-PQ-CD-01-2026', '2026-11-01', '2027-10-31', 'ANNUAL', false, 'Hợp đồng demo, giá giả định.')
  ON CONFLICT (supplier_id, contract_number) DO NOTHING;
  SELECT id INTO v_hd FROM price_contract WHERE supplier_id = v_sup AND contract_number = 'DEMO-PQ-CD-01-2026';

  FOR m IN SELECT * FROM (VALUES
      ('Vé cáp treo + công viên nước – người lớn', 'Cable car + water park – adult', 'ADULT', 650000),
      ('Vé cáp treo + công viên nước – trẻ em',    'Cable car + water park – child', 'CHILD', 480000)
    ) AS x(name, name_en, category, price)
  LOOP
    SELECT id INTO v_item FROM ticket_type WHERE attraction_id = v_place AND name = m.name;
    IF v_item IS NULL THEN
      INSERT INTO ticket_type (attraction_id, name, name_en, visitor_category, eligibility_conditions, is_active)
      VALUES (v_place, m.name, m.name_en, m.category,
              CASE m.category WHEN 'CHILD' THEN 'Cao 1m–1m4 (demo).' ELSE NULL END, true)
      RETURNING id INTO v_item;
    END IF;
    INSERT INTO service_price (price_contract_id, season_id, market_segment_id, ticket_type_id, updated_by,
                               unit_price, offer_price, currency_code, pricing_unit, valid_from, valid_to, is_active,
                               conditions)
    SELECT v_hd, v_season, NULL, v_item, v_user, m.price, m.price, 'VND', 'PERSON', '2026-11-01', '2027-02-28', true,
           'Giá đoàn, gồm cáp treo khứ hồi và vé công viên nước (demo).'
     WHERE NOT EXISTS (SELECT 1 FROM service_price p WHERE p.price_contract_id = v_hd AND p.ticket_type_id = v_item);
  END LOOP;

  -- Nhà hàng: mã, tên, địa chỉ, ẩm thực, rồi các suất (tên, loại bữa, nội dung, giá VND/khách).
  FOR r IN
    SELECT * FROM (VALUES
      ('DEMO-PQ-NH-01', 'Nhà hàng Buffet Hòn Thơm',      'Hòn Thơm, Phú Quốc, An Giang',     'Buffet Á – Âu'),
      ('DEMO-PQ-NH-02', 'Nhà hàng Món Việt Dương Đông',  'Dương Đông, Phú Quốc, An Giang',   'Việt Nam – hải sản'),
      ('DEMO-PQ-NH-03', 'Quán Bún Đặc Sản Phú Quốc',     'Dương Đông, Phú Quốc, An Giang',   'Bún đặc sản địa phương')
    ) AS t(code, name, address, cuisine)
  LOOP
    INSERT INTO supplier (code, name, service_category, status, country_id, administrative_area_id, address)
    VALUES (r.code, r.name, 'DINING', 'ACTIVE', v_vn, v_area, r.address)
    ON CONFLICT (code) DO UPDATE
       SET name = EXCLUDED.name, status = 'ACTIVE', administrative_area_id = EXCLUDED.administrative_area_id,
           address = EXCLUDED.address;
    SELECT id INTO v_sup FROM supplier WHERE code = r.code;

    SELECT id INTO v_place FROM restaurant WHERE supplier_id = v_sup;
    IF v_place IS NULL THEN
      INSERT INTO restaurant (supplier_id, supplier_category, name, address, cuisine_type, status)
      VALUES (v_sup, 'DINING', r.name, r.address, r.cuisine, 'ACTIVE')
      RETURNING id INTO v_place;
    END IF;

    INSERT INTO price_contract (supplier_id, recorded_by, contract_number, valid_from, valid_to, kind, negotiating, note)
    VALUES (v_sup, v_user, r.code || '-2026', '2026-11-01', '2027-10-31', 'ANNUAL', false, 'Hợp đồng demo, giá giả định.')
    ON CONFLICT (supplier_id, contract_number) DO NOTHING;
    SELECT id INTO v_hd FROM price_contract WHERE supplier_id = v_sup AND contract_number = r.code || '-2026';

    FOR m IN
      SELECT * FROM (VALUES
        ('DEMO-PQ-NH-01', 'Buffet trưa Hòn Thơm', 'BUFFET', 'Buffet Á – Âu trong khu công viên, gồm nước suối.', 420000),
        ('DEMO-PQ-NH-02', 'Set trưa món Việt',    'SET',    'Bàn 10 khách: 6 món mặn, canh, rau, cơm, tráng miệng.', 250000),
        ('DEMO-PQ-NH-02', 'Set tối hải sản',      'SET',    'Bàn 10 khách: hải sản Phú Quốc, lẩu, cơm, tráng miệng.', 380000),
        ('DEMO-PQ-NH-03', 'Set tối bún đặc sản',  'SET',    'Bún quậy / bún kèn Phú Quốc kèm món ăn kèm.', 180000)
      ) AS x(sup_code, menu, meal_type, content, price)
      WHERE x.sup_code = r.code
    LOOP
      SELECT id INTO v_item FROM menu_package WHERE restaurant_id = v_place AND name = m.menu;
      IF v_item IS NULL THEN
        INSERT INTO menu_package (restaurant_id, name, meal_type, menu_content, minimum_guests)
        VALUES (v_place, m.menu, m.meal_type, m.content || ' (demo)', 10)
        RETURNING id INTO v_item;
      END IF;
      INSERT INTO service_price (price_contract_id, season_id, market_segment_id, menu_package_id, updated_by,
                                 unit_price, offer_price, currency_code, pricing_unit,
                                 foc_paid_quantity, foc_free_quantity, valid_from, valid_to, is_active)
      SELECT v_hd, v_season, NULL, v_item, v_user, m.price, m.price, 'VND', 'PERSON',
             15, 1, '2026-11-01', '2027-02-28', true
       WHERE NOT EXISTS (SELECT 1 FROM service_price p WHERE p.price_contract_id = v_hd AND p.menu_package_id = v_item);
    END LOOP;
  END LOOP;

  -- Xe: tuyến × loại xe (VND/chuyến), giá theo gói như các NCC xe khác.
  INSERT INTO supplier (code, name, service_category, status, country_id, administrative_area_id, address)
  VALUES ('DEMO-PQ-XE-01', 'Vận chuyển Đảo Ngọc', 'TRANSPORT', 'ACTIVE', v_vn, v_area, 'Dương Đông, Phú Quốc, An Giang')
  ON CONFLICT (code) DO UPDATE
     SET name = EXCLUDED.name, status = 'ACTIVE', administrative_area_id = EXCLUDED.administrative_area_id;
  SELECT id INTO v_sup FROM supplier WHERE code = 'DEMO-PQ-XE-01';

  INSERT INTO price_contract (supplier_id, recorded_by, contract_number, valid_from, valid_to, kind, negotiating, note)
  VALUES (v_sup, v_user, 'DEMO-PQ-XE-01-2026', '2026-11-01', '2027-10-31', 'ANNUAL', false, 'Hợp đồng demo, giá giả định.')
  ON CONFLICT (supplier_id, contract_number) DO NOTHING;
  SELECT id INTO v_hd FROM price_contract WHERE supplier_id = v_sup AND contract_number = 'DEMO-PQ-XE-01-2026';

  FOR r IN
    SELECT * FROM (VALUES
      ('Đón/tiễn sân bay Phú Quốc',                          'Sân bay Phú Quốc', 'Khách sạn trên đảo', 30, 1.5, 1600000, 2200000),
      ('Tham quan Nam đảo (Hòn Thơm, Sunset Town)',          'Khách sạn',        'An Thới',            60, 10,  2800000, 3600000),
      ('Tham quan Dương Đông (Dinh Cậu, chùa Hộ Quốc, chợ đêm)', 'Khách sạn',    'Dương Đông',         70, 10,  2900000, 3800000)
    ) AS t(name, origin, destination, km, hours, p29, p45)
  LOOP
    SELECT id INTO v_place FROM vehicle_route WHERE supplier_id = v_sup AND name = r.name;
    IF v_place IS NULL THEN
      INSERT INTO vehicle_route (supplier_id, supplier_category, name, origin, destination, distance_km, standard_hours, is_active)
      VALUES (v_sup, 'TRANSPORT', r.name, r.origin, r.destination, r.km, r.hours, true)
      RETURNING id INTO v_place;
    END IF;
    FOR m IN SELECT * FROM (VALUES (29, r.p29, 18000), (45, r.p45, 22000)) AS x(seats, price, extra) LOOP
      v_vt := (SELECT id FROM vehicle_type WHERE seat_capacity = m.seats ORDER BY id LIMIT 1);
      IF v_vt IS NULL THEN
        RAISE EXCEPTION 'Thiếu loại xe % chỗ (migration 0040_seed_vehicle_types chưa chạy?)', m.seats;
      END IF;
      INSERT INTO service_price (price_contract_id, season_id, market_segment_id, vehicle_route_id, vehicle_type_id,
                                 updated_by, unit_price, offer_price, currency_code, pricing_unit, extra_km_price,
                                 valid_from, valid_to, is_active, conditions)
      SELECT v_hd, v_season, NULL, v_place, v_vt, v_user, m.price, m.price, 'VND', 'PACKAGE', m.extra,
             '2026-11-01', '2027-02-28', true, 'Giá/chuyến, gồm xăng dầu, lương lái xe; chưa gồm VAT (demo).'
       WHERE NOT EXISTS (SELECT 1 FROM service_price p
                          WHERE p.price_contract_id = v_hd AND p.vehicle_route_id = v_place AND p.vehicle_type_id = v_vt);
    END LOOP;
  END LOOP;

  RAISE NOTICE 'Demo Phú Quốc: % NCC DEMO-PQ-*, % dòng giá',
    (SELECT count(*) FROM supplier WHERE code LIKE 'DEMO-PQ-%'),
    (SELECT count(*) FROM service_price p JOIN price_contract c ON c.id = p.price_contract_id
                                          JOIN supplier s ON s.id = c.supplier_id WHERE s.code LIKE 'DEMO-PQ-%');
END $$;

COMMIT;
