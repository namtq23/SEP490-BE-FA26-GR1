-- Up Migration
-- Khu vực của NCC = quốc gia (bảng country, mã ISO 3166-1 alpha-2, vd VN).
-- Nullable: NCC cũ chưa có khu vực vẫn hợp lệ; API bắt buộc khi tạo mới.
ALTER TABLE bbk_travel.supplier
  ADD COLUMN IF NOT EXISTS country_id BIGINT REFERENCES bbk_travel.country (id);
CREATE INDEX IF NOT EXISTS idx_supplier_country ON bbk_travel.supplier (country_id);

-- Khu vực mặc định để tạo NCC ngay sau khi dựng DB (admin thêm nước khác ở màn Quản trị › Khu vực).
INSERT INTO bbk_travel.country (code, name) VALUES ('VN', 'Việt Nam')
ON CONFLICT (code) DO NOTHING;

-- Down Migration
DROP INDEX IF EXISTS bbk_travel.idx_supplier_country;
ALTER TABLE bbk_travel.supplier DROP COLUMN IF EXISTS country_id;
