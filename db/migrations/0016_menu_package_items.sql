-- Up Migration
-- Suất ăn của nhà hàng: danh sách món lưu JSON trong MỘT cột (menu_items jsonb) thay vì
-- bảng con hay file riêng. Giá/pax KHÔNG nằm ở đây — giá theo phân khúc vẫn nhập ở
-- price_sheet_cell rồi materialize sang service_price (pricing_unit = 'PERSON'), nên suất ăn
-- vẫn là một hàng của ma trận bảng giá và vẫn đi qua luồng duyệt.
--
-- Hình dữ liệu (validate ở cả BE lẫn FE, xem src/modules/dining/menu-items.ts):
--   { "minPax": 10, "maxPax": null,
--     "items": [ { "name": "Gỏi cuốn", "note": "" } ] }
-- items không rỗng; mỗi món bắt buộc có name. minPax/maxPax tuỳ chọn, dùng cho suất
-- chỉ bán theo đoàn; minimum_guests (cột cũ) vẫn là số khách tối thiểu của cả suất.
SET LOCAL search_path = bbk_travel, public;

ALTER TABLE bbk_travel.menu_package
  ADD COLUMN IF NOT EXISTS menu_items JSONB;

-- Ràng buộc hình dữ liệu ngay ở DB: API sai hình thì 422 từ zod, nhưng seed/script tay cũng không lọt.
-- NULL = suất ăn chưa nhập món (dữ liệu cũ), vẫn hợp lệ.
ALTER TABLE bbk_travel.menu_package
  DROP CONSTRAINT IF EXISTS menu_package_menu_items_check;
ALTER TABLE bbk_travel.menu_package
  ADD CONSTRAINT menu_package_menu_items_check CHECK (
    menu_items IS NULL OR COALESCE(
      jsonb_typeof(menu_items) = 'object'
      AND jsonb_typeof(menu_items -> 'items') = 'array'
      AND jsonb_array_length(menu_items -> 'items') > 0
      -- mọi phần tử phải là object có name là chuỗi không rỗng (và không chỉ gồm khoảng trắng)
      AND NOT jsonb_path_exists(
        menu_items,
        '$.items[*] ? (@.type() != "object" || !exists(@.name) || @.name.type() != "string" || @.name like_regex "^[[:space:]]*$")'
      )
      AND (menu_items -> 'minPax' IS NULL OR jsonb_typeof(menu_items -> 'minPax') IN ('number', 'null'))
      AND (menu_items -> 'maxPax' IS NULL OR jsonb_typeof(menu_items -> 'maxPax') IN ('number', 'null'))
    , false)
  );

-- Chuyển menu_content (TEXT tự do, mỗi món cách nhau bằng dấu ; hoặc xuống dòng) sang JSON.
-- Giữ nguyên menu_content: nó vẫn là ghi chú tự do của suất ăn, không xoá để không mất dữ liệu cũ.
UPDATE bbk_travel.menu_package
SET menu_items = jsonb_build_object(
  'minPax', to_jsonb(minimum_guests),
  'maxPax', NULL,
  'items', (
    SELECT jsonb_agg(jsonb_build_object('name', btrim(part), 'note', ''))
    FROM regexp_split_to_table(menu_content, '\s*[;\n]\s*') AS part
    WHERE length(btrim(part)) > 0
  )
)
WHERE menu_items IS NULL
  AND menu_content IS NOT NULL
  AND length(btrim(menu_content)) > 0
  -- chỉ chuyển khi tách được ít nhất một món, nếu không CHECK ở trên sẽ chặn
  AND EXISTS (
    SELECT 1 FROM regexp_split_to_table(menu_content, '\s*[;\n]\s*') AS part
    WHERE length(btrim(part)) > 0
  );

COMMENT ON COLUMN bbk_travel.menu_package.menu_items IS
  'Danh sách món của suất ăn: { minPax, maxPax, items: [{ name, note }] }. Giá/pax ở price_sheet_cell, không ở đây.';

-- Down Migration
ALTER TABLE bbk_travel.menu_package DROP CONSTRAINT IF EXISTS menu_package_menu_items_check;
ALTER TABLE bbk_travel.menu_package DROP COLUMN IF EXISTS menu_items;
