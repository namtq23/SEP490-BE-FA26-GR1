-- Dữ liệu demo luồng bảng giá: NCC Sen Vàng (SVD) + mùa + hạng phòng + 3 hợp đồng + phụ lục offer.
-- Dừng ở trước bước "Tạo bảng giá": phần wizard → nhập ma trận → gửi duyệt → duyệt để bấm trên UI.
-- Chạy lại được nhiều lần (idempotent). Gỡ bằng 05_seed_svd_down.sql.
-- Giữ public như kết nối mặc định (src/db/database.ts): pool dùng lại phiên này vẫn thấy toán tử vector.
SET search_path = bbk_travel, public;

BEGIN;

-- 1) Mùa còn hiệu lực. Ưu tiên 5/6 vì 2 mùa cũ (LE30_4=2, TET2026=3) chồng ngày ở mức thấp hơn.
INSERT INTO season (code, name, start_date, end_date, season_type, priority, default_surcharge_pct)
VALUES ('DONG2627', 'Đông 2026–2027', '2026-11-01', '2027-02-28', 'PEAK',     5, 0),
       ('HE2027',   'Hè 2027',        '2027-05-01', '2027-08-31', 'SHOULDER', 6, 0)
ON CONFLICT (code) DO UPDATE
   SET name = EXCLUDED.name, start_date = EXCLUDED.start_date, end_date = EXCLUDED.end_date,
       season_type = EXCLUDED.season_type, priority = EXCLUDED.priority, disabled = false;

-- 2) Phân khúc thứ ba → ma trận có 3 nhóm cột. Danh mục quốc gia chỉ có VN/TW/CN.
INSERT INTO market_segment (code, name, countries, markup_min, markup_max, sort_order)
VALUES ('TW', 'Đài Loan', ARRAY['TW']::varchar[], 10, 25, 3)
ON CONFLICT (code) DO UPDATE
   SET name = EXCLUDED.name, countries = EXCLUDED.countries, disabled = false;

-- 3) Nhà cung cấp + khách sạn + hạng phòng + người liên hệ.
INSERT INTO supplier (code, name, chinese_name, service_category, tax_code, address, status, country_id)
VALUES ('KS-005', 'Khách sạn Sen Vàng Đà Nẵng', '金蓮酒店', 'ACCOMMODATION',
        '0401234567', 'Võ Nguyên Giáp, Đà Nẵng', 'ACTIVE', (SELECT id FROM country WHERE code = 'VN'))
ON CONFLICT (code) DO UPDATE
   SET name = EXCLUDED.name, chinese_name = EXCLUDED.chinese_name, tax_code = EXCLUDED.tax_code,
       address = EXCLUDED.address, status = 'ACTIVE', country_id = EXCLUDED.country_id;

DO $$
DECLARE
  v_sup   BIGINT := (SELECT id FROM supplier WHERE code = 'KS-005');
  v_nv    BIGINT := (SELECT id FROM app_user WHERE employee_code = 'NV-LT');
  v_hotel BIGINT;
  v_hd1   BIGINT;
  v_hd3   BIGINT;
BEGIN
  -- Khách sạn: 4★ tiêu chuẩn (star_tier 4_STD → equivalent_tier STANDARD).
  SELECT id INTO v_hotel FROM hotel WHERE supplier_id = v_sup;
  IF v_hotel IS NULL THEN
    INSERT INTO hotel (supplier_id, name, address, star_rating, equivalent_tier)
    VALUES (v_sup, 'Khách sạn Sen Vàng Đà Nẵng', 'Võ Nguyên Giáp, Đà Nẵng', 4, 'STANDARD')
    RETURNING id INTO v_hotel;
  ELSE
    UPDATE hotel SET star_rating = 4, equivalent_tier = 'STANDARD' WHERE id = v_hotel;
  END IF;

  -- Hạng phòng = các hàng của ma trận giá.
  INSERT INTO room_type (hotel_id, name, max_occupancy, bed_type, is_roh)
  SELECT v_hotel, x.name, x.occ, x.bed, false
    FROM (VALUES ('Superior Garden', 2, 'DOUBLE'),
                 ('Deluxe Ocean',    2, 'TWIN')) AS x(name, occ, bed)
   WHERE NOT EXISTS (SELECT 1 FROM room_type rt WHERE rt.hotel_id = v_hotel AND rt.name = x.name);

  INSERT INTO supplier_contact (supplier_id, name, position, phone, email, is_primary)
  SELECT v_sup, 'Trần Thu Hà', 'Trưởng phòng kinh doanh', '0905 123 456', 'sales@senvang.vn', true
   WHERE NOT EXISTS (SELECT 1 FROM supplier_contact WHERE supplier_id = v_sup);

  -- 4) Ba hợp đồng. Hiệu lực tới 31-12-2027 để phủ cả mùa Hè 2027 (duyệt chỉ trong HĐ ∩ mùa).
  INSERT INTO price_contract (supplier_id, recorded_by, contract_number, valid_from, valid_to, kind, negotiating, note)
  VALUES (v_sup, v_nv, 'SVD-2026-01', '2026-11-01', '2027-12-31', 'ANNUAL',    false, 'Đường chính của demo'),
         (v_sup, v_nv, 'SVD-2026-02', '2026-11-01', '2027-12-31', 'ANNUAL',    true,  'Để xem Gửi duyệt bị chặn'),
         (v_sup, v_nv, 'SVD-2026-03', '2026-11-01', '2027-12-31', 'PRINCIPLE', false, 'Để xem bước chọn phụ lục offer')
  ON CONFLICT (supplier_id, contract_number) DO UPDATE
     SET valid_from = EXCLUDED.valid_from, valid_to = EXCLUDED.valid_to,
         kind = EXCLUDED.kind, negotiating = EXCLUDED.negotiating, note = EXCLUDED.note;

  SELECT id INTO v_hd1 FROM price_contract WHERE supplier_id = v_sup AND contract_number = 'SVD-2026-01';
  SELECT id INTO v_hd3 FROM price_contract WHERE supplier_id = v_sup AND contract_number = 'SVD-2026-03';

  -- 5) Phụ lục offer của HĐ nguyên tắc. Chỉ MỘT phụ lục offer hiện hành; đợt sau là version mới.
  INSERT INTO contract_addendum (price_contract_id, addendum_number, valid_from, valid_to, kind, version, note)
  VALUES (v_hd3, 'PL-01', '2026-11-01', '2027-02-28', 'OFFER', 1, 'Đợt chào giá mùa đông 2026–27')
  ON CONFLICT (price_contract_id, addendum_number) DO UPDATE
     SET valid_from = EXCLUDED.valid_from, valid_to = EXCLUDED.valid_to, note = EXCLUDED.note;

  RAISE NOTICE 'SVD: supplier=% hotel=% HĐ01=% HĐ03=%', v_sup, v_hotel, v_hd1, v_hd3;
END $$;

COMMIT;
