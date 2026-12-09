-- Dữ liệu demo bảng giá nhà hàng: NCC Hoa Sen + nhà hàng (có địa chỉ riêng) + 2 suất ăn kèm
-- danh sách món (JSON một cột `menu_package.menu_items`) + HĐ năm + bảng giá đã duyệt mùa Đông.
--
-- Bảng giá nhà hàng KHÔNG chia phân khúc thị trường: mỗi suất ăn chỉ một giá/pax, khác biệt nằm ở
-- chính suất ăn (Set 10 USD vs Set 15 USD). Ô của nó vì thế để `market_segment_id` NULL — nghĩa
-- "áp mọi thị trường" (migration 0017), và FE hiện đúng một cột giá.
--
-- Chạy lại được nhiều lần (idempotent). Gỡ bằng 06_seed_restaurant_down.sql.
-- Giữ public như kết nối mặc định (src/db/database.ts): pool dùng lại phiên này vẫn thấy toán tử vector.
SET search_path = bbk_travel, public;

BEGIN;

-- Mùa Đông 2026–2027 dùng chung với seed SVD; tạo ở đây để file chạy độc lập được.
INSERT INTO season (code, name, start_date, end_date, season_type, priority, default_surcharge_pct)
VALUES ('DONG2627', 'Đông 2026–2027', '2026-11-01', '2027-02-28', 'PEAK', 5, 0)
ON CONFLICT (code) DO UPDATE
   SET name = EXCLUDED.name, start_date = EXCLUDED.start_date, end_date = EXCLUDED.end_date,
       season_type = EXCLUDED.season_type, disabled = false;

INSERT INTO supplier (code, name, chinese_name, service_category, tax_code, address, status, country_id)
VALUES ('NH-002', 'Công ty TNHH Nhà hàng Hoa Sen', '莲花餐厅', 'DINING', '0401234567',
        'Tầng 2, Vĩnh Trung Plaza, 255-257 Hùng Vương, Thanh Khê, Đà Nẵng',
        'ACTIVE', (SELECT id FROM country WHERE code = 'VN'))
ON CONFLICT (code) DO UPDATE
   SET name = EXCLUDED.name, chinese_name = EXCLUDED.chinese_name, tax_code = EXCLUDED.tax_code,
       address = EXCLUDED.address, status = 'ACTIVE', country_id = EXCLUDED.country_id;

DO $$
DECLARE
  v_sup    BIGINT := (SELECT id FROM supplier WHERE code = 'NH-002');
  v_nv     BIGINT := (SELECT id FROM app_user WHERE employee_code = 'NV-NH');
  v_ql     BIGINT := (SELECT id FROM app_user WHERE employee_code = 'QL-NH');
  v_season BIGINT := (SELECT id FROM season   WHERE code = 'DONG2627');
  v_rest   BIGINT;
  v_hd     BIGINT;
  v_sheet  BIGINT;
  v_m10    BIGINT;
  v_m15    BIGINT;
BEGIN
  -- Nhà hàng có địa chỉ RIÊNG, khác địa chỉ pháp lý trên hợp đồng của NCC: suất ăn phục vụ ở đây,
  -- nên điều hành phải thấy cả hai (FE in địa chỉ này ở thẻ NCC và đầu bảng "Suất ăn gồm gì").
  SELECT id INTO v_rest FROM restaurant WHERE supplier_id = v_sup;
  IF v_rest IS NULL THEN
    INSERT INTO restaurant (supplier_id, supplier_category, name, address, cuisine_type, status)
    VALUES (v_sup, 'DINING', 'Nhà hàng Hoa Sen — Chi nhánh Mỹ Khê',
            '148 Võ Nguyên Giáp, Phước Mỹ, Sơn Trà, Đà Nẵng', 'Việt Nam – Trung Hoa', 'ACTIVE')
    RETURNING id INTO v_rest;
  ELSE
    UPDATE restaurant
       SET name = 'Nhà hàng Hoa Sen — Chi nhánh Mỹ Khê',
           address = '148 Võ Nguyên Giáp, Phước Mỹ, Sơn Trà, Đà Nẵng',
           cuisine_type = 'Việt Nam – Trung Hoa', status = 'ACTIVE'
     WHERE id = v_rest;
  END IF;

  INSERT INTO supplier_contact (supplier_id, name, position, phone, email, zalo_wechat, is_primary)
  SELECT v_sup, 'Chị Thu Hà', 'Quản lý kinh doanh', '0905 123 456',
         'thuha@hoasen-restaurant.vn', '0905123456', true
   WHERE NOT EXISTS (SELECT 1 FROM supplier_contact WHERE supplier_id = v_sup);

  -- Suất ăn = hàng của ma trận bảng giá. Món nằm trong `menu_items` (jsonb), KHÔNG phải bảng con
  -- và không phải file riêng; giá/pax không ở đây mà nhập ở ô bảng giá rồi duyệt.
  INSERT INTO menu_package (restaurant_id, name, meal_type, menu_content, minimum_guests, menu_items)
  SELECT v_rest, 'Set 10 USD', 'SET',
         'Suất ăn tiêu chuẩn cho đoàn khách Trung Quốc — 8 món, bàn 10 khách.', 10,
         '{"minPax":10,"maxPax":null,"items":[
            {"name":"Gỏi ngó sen tôm thịt","note":"凉拌莲藕"},
            {"name":"Chả giò rế hải sản","note":"海鲜春卷"},
            {"name":"Gà kho gừng","note":"姜焖鸡"},
            {"name":"Cá basa chiên sốt cà","note":"番茄汁炸鱼"},
            {"name":"Rau muống xào tỏi","note":"蒜炒空心菜"},
            {"name":"Canh chua cá","note":"酸汤鱼"},
            {"name":"Cơm trắng","note":"白饭"},
            {"name":"Trái cây theo mùa","note":"时令水果"}]}'::jsonb
   WHERE NOT EXISTS (SELECT 1 FROM menu_package WHERE restaurant_id = v_rest AND name = 'Set 10 USD');

  INSERT INTO menu_package (restaurant_id, name, meal_type, menu_content, minimum_guests, menu_items)
  SELECT v_rest, 'Set 15 USD', 'SET',
         'Suất ăn nâng cấp — 10 món có hải sản và lẩu, bàn 10 khách.', 10,
         '{"minPax":10,"maxPax":null,"items":[
            {"name":"Khai vị tứ sắc (nem, phồng tôm, salad, chả)","note":"四色拼盘"},
            {"name":"Tôm sú hấp bia","note":"啤酒蒸虾"},
            {"name":"Mực chiên giòn sốt chanh dây","note":"百香果炸鱿鱼"},
            {"name":"Gà nướng mật ong","note":"蜜汁烤鸡"},
            {"name":"Bò xào cần tỏi","note":"蒜苗炒牛肉"},
            {"name":"Cá chẽm hấp Hồng Kông","note":"港式蒸鲈鱼"},
            {"name":"Cải thìa sốt dầu hào","note":"蚝油青菜"},
            {"name":"Lẩu hải sản chua cay","note":"酸辣海鲜火锅"},
            {"name":"Cơm chiên Dương Châu","note":"扬州炒饭"},
            {"name":"Chè hạt sen / trái cây","note":"莲子甜汤 / 水果"}]}'::jsonb
   WHERE NOT EXISTS (SELECT 1 FROM menu_package WHERE restaurant_id = v_rest AND name = 'Set 15 USD');

  SELECT id INTO v_m10 FROM menu_package WHERE restaurant_id = v_rest AND name = 'Set 10 USD';
  SELECT id INTO v_m15 FROM menu_package WHERE restaurant_id = v_rest AND name = 'Set 15 USD';

  INSERT INTO price_contract (supplier_id, recorded_by, contract_number, valid_from, valid_to, kind, negotiating, note)
  VALUES (v_sup, v_nv, 'NH-HOASEN-2026-01', '2026-11-01', '2027-10-31', 'ANNUAL', false,
          'Hợp đồng năm 2026–2027, giá suất ăn theo pax, thanh toán sau 15 ngày.')
  ON CONFLICT (supplier_id, contract_number) DO UPDATE
     SET valid_from = EXCLUDED.valid_from, valid_to = EXCLUDED.valid_to, note = EXCLUDED.note;
  SELECT id INTO v_hd FROM price_contract WHERE supplier_id = v_sup AND contract_number = 'NH-HOASEN-2026-01';

  -- Bảng giá đã duyệt, để mở màn Trình nhập giá là thấy ngay cả giá lẫn danh sách món.
  SELECT id INTO v_sheet FROM price_sheet
   WHERE supplier_id = v_sup AND price_contract_id = v_hd AND season_id = v_season AND version = 1;
  IF v_sheet IS NULL THEN
    INSERT INTO price_sheet (supplier_id, price_contract_id, season_id, service_type, currency_code,
                             version, status, created_by, submitted_by, submitted_at,
                             approved_by, approved_at, effective_from, effective_to, approval_note)
    VALUES (v_sup, v_hd, v_season, 'restaurant', 'USD', 1, 'APPROVED', v_nv, v_nv, CURRENT_TIMESTAMP,
            v_ql, CURRENT_TIMESTAMP, '2026-11-01', '2027-02-28',
            'Duyệt giá suất ăn Hoa Sen mùa Đông 2026–2027.')
    RETURNING id INTO v_sheet;
  END IF;

  -- market_segment_id để NULL: một suất ăn = một ô, một giá/pax.
  INSERT INTO price_sheet_cell (price_sheet_id, market_segment_id, menu_package_id,
                                common_price, offer_price, foc_paid_quantity, foc_free_quantity, note)
  SELECT v_sheet, NULL, x.menu, x.price, x.price, 15, 1, 'FOC 15+1'
    FROM (VALUES (v_m10, 10::numeric), (v_m15, 15::numeric)) AS x(menu, price)
   WHERE NOT EXISTS (SELECT 1 FROM price_sheet_cell c
                      WHERE c.price_sheet_id = v_sheet AND c.menu_package_id = x.menu);

  -- Giá thật sau duyệt: PERSON vì nhà hàng tính theo pax.
  INSERT INTO service_price (price_contract_id, season_id, market_segment_id, menu_package_id,
                             updated_by, unit_price, offer_price, currency_code, pricing_unit,
                             foc_paid_quantity, foc_free_quantity, valid_from, valid_to, is_active)
  SELECT v_hd, v_season, NULL, x.menu, v_ql, x.price, x.price, 'USD', 'PERSON',
         15, 1, '2026-11-01', '2027-02-28', true
    FROM (VALUES (v_m10, 10::numeric), (v_m15, 15::numeric)) AS x(menu, price)
   WHERE NOT EXISTS (SELECT 1 FROM service_price p
                      WHERE p.price_contract_id = v_hd AND p.season_id = v_season
                        AND p.menu_package_id = x.menu);

  RAISE NOTICE 'Hoa Sen: supplier=% restaurant=% HD=% bang gia=% suat an=%/%',
               v_sup, v_rest, v_hd, v_sheet, v_m10, v_m15;
END $$;

COMMIT;
