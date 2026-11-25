-- Up Migration
-- Tuỳ chọn cho cả báo giá: lợi ích FOC NCC (NCC tặng BBK, vd "15 trả tặng 1") chuyển thành giảm giá
-- bán cho khách. FALSE (mặc định, giữ hành vi cũ): FOC NCC chỉ giảm vốn, BBK giữ phần tặng làm lãi.
-- TRUE: engine đặt sale_quantity = quantity − supplier_foc_quantity cho dòng dịch vụ.
-- Khác FOC đoàn (foc_guest_count: BBK tặng khách).
SET LOCAL search_path = bbk_travel, public;

ALTER TABLE bbk_travel.quotation
  ADD COLUMN IF NOT EXISTS supplier_foc_to_customer BOOLEAN NOT NULL DEFAULT FALSE;

COMMENT ON COLUMN bbk_travel.quotation.supplier_foc_to_customer IS
  'TRUE: FOC NCC trừ cả vào số lượng tính bán (lợi ích chuyển cho khách); FALSE: chỉ giảm vốn.';

-- Down Migration
SET LOCAL search_path = bbk_travel, public;

ALTER TABLE bbk_travel.quotation DROP COLUMN IF EXISTS supplier_foc_to_customer;
