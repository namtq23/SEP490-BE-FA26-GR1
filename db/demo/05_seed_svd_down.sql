-- Gỡ sạch dữ liệu demo SVD, kể cả bảng giá/giá đã duyệt phát sinh khi bấm trên UI.
-- Xoá theo chiều ngược phụ thuộc; chỉ đụng tới NCC code='KS-005' và 2 mùa/1 phân khúc do seed tạo.
-- Giữ public như kết nối mặc định (src/db/database.ts): pool dùng lại phiên này vẫn thấy toán tử vector.
SET search_path = bbk_travel, public;

BEGIN;

DO $$
DECLARE
  v_sup BIGINT := (SELECT id FROM supplier WHERE code = 'KS-005');
BEGIN
  IF v_sup IS NULL THEN
    RAISE NOTICE 'Không có NCC SVD — bỏ qua.';
    RETURN;
  END IF;

  DELETE FROM service_price WHERE price_contract_id IN (SELECT id FROM price_contract WHERE supplier_id = v_sup);
  DELETE FROM price_sheet_approval_history WHERE price_sheet_id IN (SELECT id FROM price_sheet WHERE supplier_id = v_sup);
  DELETE FROM price_sheet_cell          WHERE price_sheet_id IN (SELECT id FROM price_sheet WHERE supplier_id = v_sup);
  -- previous_version_id tự trỏ: gỡ liên kết trước khi xoá.
  UPDATE price_sheet SET previous_version_id = NULL WHERE supplier_id = v_sup;
  DELETE FROM price_sheet      WHERE supplier_id = v_sup;
  UPDATE contract_addendum SET superseded_by = NULL
   WHERE price_contract_id IN (SELECT id FROM price_contract WHERE supplier_id = v_sup);
  DELETE FROM contract_addendum WHERE price_contract_id IN (SELECT id FROM price_contract WHERE supplier_id = v_sup);
  DELETE FROM price_contract    WHERE supplier_id = v_sup;
  DELETE FROM room_type         WHERE hotel_id IN (SELECT id FROM hotel WHERE supplier_id = v_sup);
  DELETE FROM hotel             WHERE supplier_id = v_sup;
  DELETE FROM supplier_contact  WHERE supplier_id = v_sup;
  DELETE FROM supplier          WHERE id = v_sup;
END $$;

-- Mùa và phân khúc chỉ xoá khi không còn dữ liệu nào tham chiếu.
DELETE FROM season s
 WHERE s.code IN ('DONG2627', 'HE2027')
   AND NOT EXISTS (SELECT 1 FROM price_sheet   p WHERE p.season_id = s.id)
   AND NOT EXISTS (SELECT 1 FROM service_price p WHERE p.season_id = s.id);

DELETE FROM market_segment m
 WHERE m.code = 'TW'
   AND NOT EXISTS (SELECT 1 FROM price_sheet_cell c WHERE c.market_segment_id = m.id)
   AND NOT EXISTS (SELECT 1 FROM service_price   p WHERE p.market_segment_id = m.id);

COMMIT;
