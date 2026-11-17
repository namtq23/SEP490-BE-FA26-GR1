-- Up Migration
-- Khu vực (tỉnh/thành) của nhà cung cấp, để seller lọc KS / nhà hàng / cảnh điểm theo khu vực khi
-- ghép tour và lập báo giá. Tour không gắn location; khu vực chỉ là thuộc tính của NCC.
-- Nullable: NCC cũ chưa có khu vực vẫn hợp lệ, chỉ không hiện khi lọc theo khu vực.
SET LOCAL search_path = bbk_travel, public;

ALTER TABLE bbk_travel.supplier
  ADD COLUMN IF NOT EXISTS administrative_area_id BIGINT;

-- Khu vực phải thuộc đúng quốc gia của NCC (khoá ngoại phức hợp như bảng address).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'supplier_area_country_fkey') THEN
    ALTER TABLE bbk_travel.supplier
      ADD CONSTRAINT supplier_area_country_fkey
      FOREIGN KEY (administrative_area_id, country_id)
      REFERENCES bbk_travel.administrative_area (id, country_id);
  END IF;
  -- MATCH SIMPLE bỏ qua khoá ngoại khi country_id NULL → bắt buộc có quốc gia nếu đã chọn khu vực.
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'supplier_area_needs_country') THEN
    ALTER TABLE bbk_travel.supplier
      ADD CONSTRAINT supplier_area_needs_country
      CHECK (administrative_area_id IS NULL OR country_id IS NOT NULL);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_supplier_area ON bbk_travel.supplier (administrative_area_id);

-- 34 tỉnh/thành Việt Nam sau sắp xếp đơn vị hành chính 2025 (6 thành phố + 28 tỉnh).
-- Mã sinh từ tên giống màn Quản trị › Khu vực (bỏ dấu, chữ hoa, gạch ngang). Bỏ qua dòng đã có
-- cùng mã hoặc cùng tên (không phân biệt hoa thường) để không trùng khu vực admin đã tự thêm.
INSERT INTO bbk_travel.administrative_area (country_id, code, name, area_type)
SELECT c.id, v.code, v.name, v.area_type
FROM bbk_travel.country c
CROSS JOIN (VALUES
  ('HA-NOI', 'Hà Nội', 'CITY'),
  ('HUE', 'Huế', 'CITY'),
  ('HAI-PHONG', 'Hải Phòng', 'CITY'),
  ('DA-NANG', 'Đà Nẵng', 'CITY'),
  ('HO-CHI-MINH', 'TP. Hồ Chí Minh', 'CITY'),
  ('CAN-THO', 'Cần Thơ', 'CITY'),
  ('TUYEN-QUANG', 'Tuyên Quang', 'PROVINCE'),
  ('CAO-BANG', 'Cao Bằng', 'PROVINCE'),
  ('LAI-CHAU', 'Lai Châu', 'PROVINCE'),
  ('LAO-CAI', 'Lào Cai', 'PROVINCE'),
  ('THAI-NGUYEN', 'Thái Nguyên', 'PROVINCE'),
  ('DIEN-BIEN', 'Điện Biên', 'PROVINCE'),
  ('LANG-SON', 'Lạng Sơn', 'PROVINCE'),
  ('SON-LA', 'Sơn La', 'PROVINCE'),
  ('PHU-THO', 'Phú Thọ', 'PROVINCE'),
  ('BAC-NINH', 'Bắc Ninh', 'PROVINCE'),
  ('QUANG-NINH', 'Quảng Ninh', 'PROVINCE'),
  ('HUNG-YEN', 'Hưng Yên', 'PROVINCE'),
  ('NINH-BINH', 'Ninh Bình', 'PROVINCE'),
  ('THANH-HOA', 'Thanh Hóa', 'PROVINCE'),
  ('NGHE-AN', 'Nghệ An', 'PROVINCE'),
  ('HA-TINH', 'Hà Tĩnh', 'PROVINCE'),
  ('QUANG-TRI', 'Quảng Trị', 'PROVINCE'),
  ('QUANG-NGAI', 'Quảng Ngãi', 'PROVINCE'),
  ('GIA-LAI', 'Gia Lai', 'PROVINCE'),
  ('KHANH-HOA', 'Khánh Hòa', 'PROVINCE'),
  ('LAM-DONG', 'Lâm Đồng', 'PROVINCE'),
  ('DAK-LAK', 'Đắk Lắk', 'PROVINCE'),
  ('DONG-NAI', 'Đồng Nai', 'PROVINCE'),
  ('TAY-NINH', 'Tây Ninh', 'PROVINCE'),
  ('VINH-LONG', 'Vĩnh Long', 'PROVINCE'),
  ('DONG-THAP', 'Đồng Tháp', 'PROVINCE'),
  ('CA-MAU', 'Cà Mau', 'PROVINCE'),
  ('AN-GIANG', 'An Giang', 'PROVINCE')
) AS v (code, name, area_type)
WHERE c.code = 'VN'
  AND NOT EXISTS (
    SELECT 1 FROM bbk_travel.administrative_area a
    WHERE a.country_id = c.id AND (a.code = v.code OR lower(a.name) = lower(v.name))
  );

-- Down Migration
-- Giữ lại các tỉnh/thành đã seed (có thể đang được miễn visa / địa chỉ dùng); chỉ bỏ liên kết NCC.
DROP INDEX IF EXISTS bbk_travel.idx_supplier_area;
ALTER TABLE bbk_travel.supplier DROP CONSTRAINT IF EXISTS supplier_area_needs_country;
ALTER TABLE bbk_travel.supplier DROP CONSTRAINT IF EXISTS supplier_area_country_fkey;
ALTER TABLE bbk_travel.supplier DROP COLUMN IF EXISTS administrative_area_id;
