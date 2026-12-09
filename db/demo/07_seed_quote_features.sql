-- DỮ LIỆU DEMO GIẢ (FICTIONAL) để thử các tính năng báo giá mới — tên, giá, địa chỉ không phải dữ liệu thật:
--   * FE #190 lọc khách sạn theo hạng sao + cảnh báo khác hạng (#175);
--   * FE #191 gợi ý khách sạn tương đương: cần ≥ 2 khách sạn CÙNG khu vực, CÙNG hạng, còn hiệu lực;
--   * FE #192/#193 bữa ăn: nhà hàng có suất trưa / tối trong Kho giá để thêm vào báo giá rồi chọn bữa.
-- Hà Nội (HA-NOI) và Quảng Ninh (QUANG-NINH): mỗi nơi 3 khách sạn 4★ + 1 khách sạn 5★ (giá NET gần nhau để
-- gợi ý "Cùng giá / Đắt hơn / Rẻ hơn"), 2 nhà hàng × 2 suất ăn. Giá mùa Đông 2026–2027, áp mọi thị trường
-- (market_segment_id NULL). Chỉ có giá (service_price), không có bảng giá — "Xem ô giá" không áp dụng.
--
-- Không gán ID cố định, không xoá dữ liệu khác. Chạy lại được (idempotent). Gỡ bằng 07_seed_quote_features_down.sql.
-- Namespace: mã NCC DEMO-QF-*.
-- Giữ public như kết nối mặc định (src/db/database.ts): pool dùng lại phiên này vẫn thấy toán tử vector.
SET search_path = bbk_travel, public;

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
  r        RECORD;
  m        RECORD;
  v_sup    BIGINT;
  v_place  BIGINT;
  v_item   BIGINT;
  v_hd     BIGINT;
BEGIN
  -- Khách sạn: mã, khu vực, tên, tên EN, số sao, hạng tương đương, NET/phòng/đêm, phụ thu phòng đơn.
  FOR r IN
    SELECT * FROM (VALUES
      ('DEMO-QF-KS-HN1', 'HA-NOI',     'Khách sạn Demo Hồ Gươm',      'Demo Hoan Kiem Hotel',  4, 'STANDARD',      62, 40),
      ('DEMO-QF-KS-HN2', 'HA-NOI',     'Khách sạn Demo Phố Cổ',       'Demo Old Quarter Hotel',4, 'STANDARD',      65, 42),
      ('DEMO-QF-KS-HN3', 'HA-NOI',     'Khách sạn Demo Tây Hồ',       'Demo West Lake Hotel',  4, 'STANDARD',      71, 45),
      ('DEMO-QF-KS-HN4', 'HA-NOI',     'Khách sạn Demo Grand Hà Nội', 'Demo Grand Hanoi',      5, 'INTERNATIONAL', 120, 80),
      ('DEMO-QF-KS-QN1', 'QUANG-NINH', 'Khách sạn Demo Bãi Cháy',     'Demo Bai Chay Hotel',   4, 'STANDARD',      55, 35),
      ('DEMO-QF-KS-QN2', 'QUANG-NINH', 'Khách sạn Demo Vịnh Xanh',    'Demo Blue Bay Hotel',   4, 'STANDARD',      58, 36),
      ('DEMO-QF-KS-QN3', 'QUANG-NINH', 'Khách sạn Demo Tuần Châu',    'Demo Tuan Chau Hotel',  4, 'STANDARD',      64, 40),
      ('DEMO-QF-KS-QN4', 'QUANG-NINH', 'Khách sạn Demo Hạ Long Bay',  'Demo Ha Long Bay Resort',5, 'INTERNATIONAL', 110, 70)
    ) AS t(code, area, name, name_en, stars, tier, net, single)
  LOOP
    INSERT INTO supplier (code, name, name_en, service_category, status, country_id, administrative_area_id, address)
    VALUES (r.code, 'Công ty Demo ' || r.name, r.name_en, 'ACCOMMODATION', 'ACTIVE', v_vn,
            (SELECT id FROM administrative_area WHERE code = r.area), 'Địa chỉ demo, ' || r.area)
    ON CONFLICT (code) DO UPDATE
       SET name = EXCLUDED.name, name_en = EXCLUDED.name_en, status = 'ACTIVE',
           administrative_area_id = EXCLUDED.administrative_area_id;
    SELECT id INTO v_sup FROM supplier WHERE code = r.code;

    SELECT id INTO v_place FROM hotel WHERE supplier_id = v_sup;
    IF v_place IS NULL THEN
      INSERT INTO hotel (supplier_id, supplier_category, name, name_en, star_rating, equivalent_tier, address)
      VALUES (v_sup, 'ACCOMMODATION', r.name, r.name_en, r.stars, r.tier, 'Địa chỉ demo, ' || r.area)
      RETURNING id INTO v_place;
    ELSE
      UPDATE hotel SET name = r.name, name_en = r.name_en, star_rating = r.stars, equivalent_tier = r.tier
       WHERE id = v_place;
    END IF;

    SELECT id INTO v_item FROM room_type WHERE hotel_id = v_place AND name = 'Deluxe';
    IF v_item IS NULL THEN
      INSERT INTO room_type (hotel_id, name, name_en, max_occupancy, bed_type, is_active)
      VALUES (v_place, 'Deluxe', 'Deluxe', 2, 'Twin', true)
      RETURNING id INTO v_item;
    END IF;

    INSERT INTO price_contract (supplier_id, recorded_by, contract_number, valid_from, valid_to, kind, negotiating, note)
    VALUES (v_sup, v_user, r.code || '-2026', '2026-11-01', '2027-10-31', 'ANNUAL', false, 'Hợp đồng demo (giả).')
    ON CONFLICT (supplier_id, contract_number) DO NOTHING;
    SELECT id INTO v_hd FROM price_contract WHERE supplier_id = v_sup AND contract_number = r.code || '-2026';

    INSERT INTO service_price (price_contract_id, season_id, market_segment_id, room_type_id, updated_by,
                               unit_price, offer_price, currency_code, pricing_unit, single_supplement,
                               foc_paid_quantity, foc_free_quantity, valid_from, valid_to, is_active)
    SELECT v_hd, v_season, NULL, v_item, v_user, r.net, r.net, 'USD', 'ROOM', r.single,
           15, 1, '2026-11-01', '2027-02-28', true
     WHERE NOT EXISTS (SELECT 1 FROM service_price p WHERE p.price_contract_id = v_hd AND p.room_type_id = v_item);
  END LOOP;

  -- Nhà hàng: mỗi nhà hàng một suất trưa và một suất tối (giá/khách).
  FOR r IN
    SELECT * FROM (VALUES
      ('DEMO-QF-NH-HN1', 'HA-NOI',     'Nhà hàng Demo Sen Hồ Tây',   'Việt Nam',             9, 14),
      ('DEMO-QF-NH-HN2', 'HA-NOI',     'Nhà hàng Demo Phố Hàng',     'Việt Nam – Trung Hoa', 10, 15),
      ('DEMO-QF-NH-QN1', 'QUANG-NINH', 'Nhà hàng Demo Hải Sản Vịnh', 'Hải sản',              12, 18),
      ('DEMO-QF-NH-QN2', 'QUANG-NINH', 'Nhà hàng Demo Làng Chài',    'Hải sản – Việt Nam',   11, 16)
    ) AS t(code, area, name, cuisine, lunch, dinner)
  LOOP
    INSERT INTO supplier (code, name, service_category, status, country_id, administrative_area_id, address)
    VALUES (r.code, 'Công ty Demo ' || r.name, 'DINING', 'ACTIVE', v_vn,
            (SELECT id FROM administrative_area WHERE code = r.area), 'Địa chỉ demo, ' || r.area)
    ON CONFLICT (code) DO UPDATE
       SET name = EXCLUDED.name, status = 'ACTIVE', administrative_area_id = EXCLUDED.administrative_area_id;
    SELECT id INTO v_sup FROM supplier WHERE code = r.code;

    SELECT id INTO v_place FROM restaurant WHERE supplier_id = v_sup;
    IF v_place IS NULL THEN
      INSERT INTO restaurant (supplier_id, supplier_category, name, address, cuisine_type, status)
      VALUES (v_sup, 'DINING', r.name, 'Địa chỉ demo, ' || r.area, r.cuisine, 'ACTIVE')
      RETURNING id INTO v_place;
    END IF;

    INSERT INTO price_contract (supplier_id, recorded_by, contract_number, valid_from, valid_to, kind, negotiating, note)
    VALUES (v_sup, v_user, r.code || '-2026', '2026-11-01', '2027-10-31', 'ANNUAL', false, 'Hợp đồng demo (giả).')
    ON CONFLICT (supplier_id, contract_number) DO NOTHING;
    SELECT id INTO v_hd FROM price_contract WHERE supplier_id = v_sup AND contract_number = r.code || '-2026';

    FOR m IN SELECT * FROM (VALUES ('Set trưa', r.lunch), ('Set tối', r.dinner)) AS x(menu, price) LOOP
      SELECT id INTO v_item FROM menu_package WHERE restaurant_id = v_place AND name = m.menu;
      IF v_item IS NULL THEN
        INSERT INTO menu_package (restaurant_id, name, meal_type, menu_content, minimum_guests)
        VALUES (v_place, m.menu, 'SET', 'Suất ăn demo (giả), bàn 10 khách.', 10)
        RETURNING id INTO v_item;
      END IF;
      INSERT INTO service_price (price_contract_id, season_id, market_segment_id, menu_package_id, updated_by,
                                 unit_price, offer_price, currency_code, pricing_unit,
                                 foc_paid_quantity, foc_free_quantity, valid_from, valid_to, is_active)
      SELECT v_hd, v_season, NULL, v_item, v_user, m.price, m.price, 'USD', 'PERSON',
             15, 1, '2026-11-01', '2027-02-28', true
       WHERE NOT EXISTS (SELECT 1 FROM service_price p WHERE p.price_contract_id = v_hd AND p.menu_package_id = v_item);
    END LOOP;
  END LOOP;

  RAISE NOTICE 'Demo QF: % NCC DEMO-QF-*', (SELECT count(*) FROM supplier WHERE code LIKE 'DEMO-QF-%');
END $$;

COMMIT;
