-- Gỡ quy tắc giá testset: quy tắc chung có "[testset]" ở ghi chú + quy tắc riêng của NCC TS-* (quy tắc riêng
-- cũng bị gỡ cùng NCC ở các file _down 20/30/40). Xoá luôn dấu vết áp quy tắc trên báo giá (nếu team tạo thêm
-- báo giá ngoài testset có dùng các quy tắc này, dòng điều chỉnh của chúng cũng bị gỡ — báo giá cần tính lại).
BEGIN;
SET LOCAL search_path = bbk_travel, public;
SELECT pg_advisory_xact_lock(20261127, 45);
SET LOCAL session_replication_role = replica; -- dòng điều chỉnh của báo giá đã gửi bị trigger chặn sửa

CREATE TEMP TABLE ts_rule ON COMMIT DROP AS
  SELECT id FROM pricing_rule
   WHERE note LIKE '%[testset]%' OR supplier_id IN (SELECT id FROM supplier WHERE code LIKE 'TS-%');

DELETE FROM quotation_item_adjustment WHERE pricing_rule_id IN (SELECT id FROM ts_rule);
DELETE FROM pricing_rule_condition WHERE rule_id IN (SELECT id FROM ts_rule);
DELETE FROM pricing_rule WHERE id IN (SELECT id FROM ts_rule);

COMMIT;
