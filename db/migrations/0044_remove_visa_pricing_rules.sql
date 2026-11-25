-- Up Migration
-- UC-D09: visa không còn trong tour/báo giá (xử lý ở bước đoàn khách) → bỏ hẳn quy tắc giá visa.
-- 1. Quy tắc chỉ áp cho VISA: xoá quy tắc + điều kiện (CASCADE) + dòng điều chỉnh đã sinh trong báo giá.
--    Giá đã lưu của báo giá giữ nguyên; chỉ mất dấu vết nguồn của dòng visa cũ.
-- 2. Quy tắc áp nhiều dịch vụ có VISA: bỏ VISA khỏi danh sách, giữ quy tắc cho các dịch vụ còn lại.
-- Ngoại lệ có chủ đích: tạm tắt guard_quote_child để xoá dòng điều chỉnh trong báo giá đã gửi/khoá;
-- bật lại ngay trong cùng giao dịch.
SET LOCAL search_path = bbk_travel, public;

ALTER TABLE quotation_item_adjustment DISABLE TRIGGER guard_quote_child;

DELETE FROM quotation_item_adjustment
WHERE pricing_rule_id IN (SELECT id FROM pricing_rule WHERE service_categories = ARRAY['VISA']::VARCHAR(20)[]);

ALTER TABLE quotation_item_adjustment ENABLE TRIGGER guard_quote_child;

DELETE FROM pricing_rule WHERE service_categories = ARRAY['VISA']::VARCHAR(20)[];

UPDATE pricing_rule
SET service_categories = array_remove(service_categories, 'VISA'::VARCHAR(20)), updated_at = CURRENT_TIMESTAMP
WHERE 'VISA' = ANY (service_categories);

-- Down Migration
-- Không khôi phục được dữ liệu đã xoá.
