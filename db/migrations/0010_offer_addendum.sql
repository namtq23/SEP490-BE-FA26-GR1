-- Up Migration
-- Phụ lục offer: khách sạn gửi bảng giá ưu đãi cho một khoảng thời gian của HĐ nguyên tắc
-- đã ký, nên KHÔNG tạo HĐ mới mà thêm phụ lục vào chính HĐ đó. Mỗi lần NCC gửi bảng mới =
-- một version phụ lục, để so sánh các đợt offer của cùng một HĐ nguyên tắc.
SET LOCAL search_path = bbk_travel, public;

-- Loại phụ lục (tham chiếu danh mục ở 0009, dòng có is_addendum = TRUE). Mặc định PROMOTION
-- để phụ lục cũ không phải backfill.
ALTER TABLE bbk_travel.contract_addendum
  ADD COLUMN IF NOT EXISTS kind VARCHAR(20) NOT NULL DEFAULT 'PROMOTION';
-- Version tăng dần trong phạm vi 1 HĐ: đợt offer thứ mấy của HĐ nguyên tắc này.
ALTER TABLE bbk_travel.contract_addendum
  ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1;
-- Phụ lục bị đợt sau thay thế: giữ lại để so sánh nhưng không chọn cho bảng giá mới.
ALTER TABLE bbk_travel.contract_addendum
  ADD COLUMN IF NOT EXISTS superseded_by BIGINT REFERENCES bbk_travel.contract_addendum(id) ON DELETE SET NULL;
ALTER TABLE bbk_travel.contract_addendum
  ADD COLUMN IF NOT EXISTS note TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'contract_addendum_kind_fkey' AND conrelid = 'bbk_travel.contract_addendum'::regclass
  ) THEN
    ALTER TABLE bbk_travel.contract_addendum ADD CONSTRAINT contract_addendum_kind_fkey
      FOREIGN KEY (kind) REFERENCES bbk_travel.contract_kind(code) ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'contract_addendum_version_key' AND conrelid = 'bbk_travel.contract_addendum'::regclass
  ) THEN
    ALTER TABLE bbk_travel.contract_addendum ADD CONSTRAINT contract_addendum_version_key
      UNIQUE (price_contract_id, kind, version);
  END IF;
END $$;

-- Bảng giá gắn vào phụ lục offer thay vì HĐ riêng. NULL = bảng giá của chính HĐ (như trước).
-- FK ghép (id, price_contract_id) bảo đảm phụ lục phải thuộc đúng HĐ của bảng giá.
ALTER TABLE bbk_travel.price_sheet
  ADD COLUMN IF NOT EXISTS contract_addendum_id BIGINT;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'price_sheet_addendum_fkey' AND conrelid = 'bbk_travel.price_sheet'::regclass
  ) THEN
    ALTER TABLE bbk_travel.price_sheet ADD CONSTRAINT price_sheet_addendum_fkey
      FOREIGN KEY (contract_addendum_id, price_contract_id)
      REFERENCES bbk_travel.contract_addendum(id, price_contract_id) ON DELETE RESTRICT;
  END IF;
END $$;

-- UNIQUE cũ (HĐ, mùa, version) chặn 2 phụ lục offer cùng mùa của một HĐ nguyên tắc — đúng là
-- điều cần cho phép. Thay bằng unique index có cả phụ lục (COALESCE vì NULL không so sánh được).
ALTER TABLE bbk_travel.price_sheet DROP CONSTRAINT IF EXISTS price_sheet_price_contract_id_season_id_version_key;
CREATE UNIQUE INDEX IF NOT EXISTS ux_price_sheet_scope
  ON bbk_travel.price_sheet (price_contract_id, COALESCE(contract_addendum_id, 0), season_id, version);

-- Down Migration
DROP INDEX IF EXISTS bbk_travel.ux_price_sheet_scope;
ALTER TABLE bbk_travel.price_sheet DROP CONSTRAINT IF EXISTS price_sheet_addendum_fkey;
ALTER TABLE bbk_travel.price_sheet DROP COLUMN IF EXISTS contract_addendum_id;
ALTER TABLE bbk_travel.price_sheet ADD CONSTRAINT price_sheet_price_contract_id_season_id_version_key
  UNIQUE (price_contract_id, season_id, version);
ALTER TABLE bbk_travel.contract_addendum DROP CONSTRAINT IF EXISTS contract_addendum_version_key;
ALTER TABLE bbk_travel.contract_addendum DROP CONSTRAINT IF EXISTS contract_addendum_kind_fkey;
ALTER TABLE bbk_travel.contract_addendum DROP COLUMN IF EXISTS note;
ALTER TABLE bbk_travel.contract_addendum DROP COLUMN IF EXISTS superseded_by;
ALTER TABLE bbk_travel.contract_addendum DROP COLUMN IF EXISTS version;
ALTER TABLE bbk_travel.contract_addendum DROP COLUMN IF EXISTS kind;
