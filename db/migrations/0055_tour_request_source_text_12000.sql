-- Up Migration
-- Văn bản gốc yêu cầu tour tối đa 12 000 ký tự (trước 8 000): file chương trình tour của đại lý (PDF ảnh,
-- Word 5 ngày kèm lịch trình, khách sạn, bữa ăn) đọc ra Markdown thường dài 8–12 nghìn ký tự.
-- Đi cùng AI_MAX_INPUT_CHARS = 12000 (giới hạn văn bản gửi bước AI tách yêu cầu).
SET LOCAL search_path = bbk_travel, public;

ALTER TABLE bbk_travel.tour_request
  DROP CONSTRAINT IF EXISTS tour_request_source_text_check,
  ADD CONSTRAINT tour_request_source_text_check CHECK (char_length(source_text) <= 12000);

-- Down Migration
SET LOCAL search_path = bbk_travel, public;

-- Văn bản dài hơn 8 000 đã lưu thì cắt bớt để ràng buộc cũ áp lại được.
UPDATE bbk_travel.tour_request SET source_text = left(source_text, 8000) WHERE char_length(source_text) > 8000;
ALTER TABLE bbk_travel.tour_request
  DROP CONSTRAINT IF EXISTS tour_request_source_text_check,
  ADD CONSTRAINT tour_request_source_text_check CHECK (char_length(source_text) <= 8000);
