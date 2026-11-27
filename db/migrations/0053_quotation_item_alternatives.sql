-- Up Migration
-- FE #175/#176: lựa chọn tương đương của một dòng báo giá (vd khách sạn cùng hạng, cùng giá):
--   bản gửi khách in "X hoặc Y hoặc Z hoặc tương đương", giống mẫu báo giá công ty đang gửi.
--   Chỉ là thông tin hiển thị: giá và tổng vẫn tính theo dòng chính, không ảnh hưởng view tổng.
SET LOCAL search_path = bbk_travel, public;

ALTER TABLE bbk_travel.quotation_item
  ADD COLUMN IF NOT EXISTS alternatives TEXT[] NOT NULL DEFAULT '{}'
    CONSTRAINT quotation_item_alternatives_check CHECK (cardinality(alternatives) <= 5);
COMMENT ON COLUMN bbk_travel.quotation_item.alternatives IS
  'Tên lựa chọn tương đương (tối đa 5) in kèm "hoặc tương đương" trên bản gửi khách; không ảnh hưởng giá.';

-- Down Migration
SET LOCAL search_path = bbk_travel, public;
ALTER TABLE bbk_travel.quotation_item DROP COLUMN IF EXISTS alternatives;
