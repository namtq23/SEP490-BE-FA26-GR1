-- Up Migration
-- Bảng giá nhà hàng bỏ chiều phân khúc thị trường: một suất ăn chỉ có MỘT giá/pax, phân biệt bằng
-- chính suất ăn (Set 10USD, Set 15USD) chứ không bằng thị trường. Ô của nhà hàng vì thế để
-- market_segment_id NULL — đúng nghĩa "áp mọi thị trường" mà giá cảnh điểm đã dùng ở v_price_repository.
SET LOCAL search_path = bbk_travel, public;

ALTER TABLE bbk_travel.price_sheet_cell ALTER COLUMN market_segment_id DROP NOT NULL;

-- Khoá duy nhất cũ (sheet, segment, item) không chặn trùng khi segment NULL vì NULL <> NULL.
-- NULLS NOT DISTINCT (PG 15+) cho NULL coi như bằng nhau, nên một suất ăn vẫn chỉ có một ô.
ALTER TABLE bbk_travel.price_sheet_cell
  DROP CONSTRAINT IF EXISTS price_sheet_cell_price_sheet_id_market_segment_id_service_i_key;
ALTER TABLE bbk_travel.price_sheet_cell
  ADD CONSTRAINT price_sheet_cell_sheet_segment_item_key
  UNIQUE NULLS NOT DISTINCT (price_sheet_id, market_segment_id, service_item_id);

-- Ô suất ăn không mang phân khúc; các loại còn lại vẫn bắt buộc có.
ALTER TABLE bbk_travel.price_sheet_cell
  DROP CONSTRAINT IF EXISTS price_sheet_cell_segment_by_type_check;
ALTER TABLE bbk_travel.price_sheet_cell
  ADD CONSTRAINT price_sheet_cell_segment_by_type_check CHECK (
    (menu_package_id IS NOT NULL AND market_segment_id IS NULL)
    OR (menu_package_id IS NULL AND market_segment_id IS NOT NULL)
  );

-- Giá suất ăn đã duyệt cũng áp mọi thị trường (service_price.market_segment_id vốn đã nullable).
UPDATE bbk_travel.service_price SET market_segment_id = NULL
WHERE menu_package_id IS NOT NULL AND market_segment_id IS NOT NULL;

-- Ô đang có của bảng giá nhà hàng: gộp về một ô/suất, giữ ô có giá và mới nhất.
DELETE FROM bbk_travel.price_sheet_cell c
USING bbk_travel.price_sheet_cell keep
WHERE c.menu_package_id IS NOT NULL
  AND keep.menu_package_id = c.menu_package_id
  AND keep.price_sheet_id = c.price_sheet_id
  AND (
    (COALESCE(keep.common_price, keep.offer_price) IS NOT NULL
     AND COALESCE(c.common_price, c.offer_price) IS NULL)
    OR (
      (COALESCE(keep.common_price, keep.offer_price) IS NULL)
        = (COALESCE(c.common_price, c.offer_price) IS NULL)
      AND (keep.updated_at, keep.id) > (c.updated_at, c.id)
    )
  );

UPDATE bbk_travel.price_sheet_cell SET market_segment_id = NULL WHERE menu_package_id IS NOT NULL;

COMMENT ON COLUMN bbk_travel.price_sheet_cell.market_segment_id IS
  'Phân khúc thị trường của ô; NULL = áp mọi thị trường (bảng giá nhà hàng).';

-- Down Migration
SET LOCAL search_path = bbk_travel, public;

ALTER TABLE bbk_travel.price_sheet_cell
  DROP CONSTRAINT IF EXISTS price_sheet_cell_segment_by_type_check;

-- Trả ô suất ăn về phân khúc đầu tiên đang bật để cột NOT NULL dựng lại được.
UPDATE bbk_travel.price_sheet_cell
SET market_segment_id = (
  SELECT id FROM bbk_travel.market_segment WHERE NOT disabled ORDER BY sort_order, id LIMIT 1)
WHERE market_segment_id IS NULL;

ALTER TABLE bbk_travel.price_sheet_cell
  DROP CONSTRAINT IF EXISTS price_sheet_cell_sheet_segment_item_key;
ALTER TABLE bbk_travel.price_sheet_cell
  ADD CONSTRAINT price_sheet_cell_price_sheet_id_market_segment_id_service_i_key
  UNIQUE (price_sheet_id, market_segment_id, service_item_id);

ALTER TABLE bbk_travel.price_sheet_cell ALTER COLUMN market_segment_id SET NOT NULL;
