-- Up Migration
-- Khu vực miễn visa cho mọi quốc tịch (vd Phú Quốc): nationality_country_id NULL = mọi quốc tịch.
SET LOCAL search_path = bbk_travel, public;

ALTER TABLE bbk_travel.visa_exemption ALTER COLUMN nationality_country_id DROP NOT NULL;

-- UNIQUE (khu vực, quốc tịch, giấy tờ) cũ coi NULL là khác nhau nên không chặn trùng "mọi quốc tịch".
-- Thay bằng chỉ mục biểu thức, NULL tính như một giá trị riêng.
DO $$
DECLARE c TEXT;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'bbk_travel.visa_exemption'::regclass AND contype = 'u'
  LOOP
    EXECUTE format('ALTER TABLE bbk_travel.visa_exemption DROP CONSTRAINT %I', c);
  END LOOP;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_visa_exemption_area_nationality_doc
  ON bbk_travel.visa_exemption (administrative_area_id, COALESCE(nationality_country_id, 0), document_type);

-- Down Migration
DROP INDEX IF EXISTS bbk_travel.uq_visa_exemption_area_nationality_doc;
-- Các dòng "mọi quốc tịch" không có chỗ trong cấu trúc cũ: xoá trước khi đặt lại NOT NULL.
DELETE FROM bbk_travel.visa_exemption WHERE nationality_country_id IS NULL;
ALTER TABLE bbk_travel.visa_exemption ALTER COLUMN nationality_country_id SET NOT NULL;
ALTER TABLE bbk_travel.visa_exemption
  ADD CONSTRAINT visa_exemption_area_nationality_doc_key
  UNIQUE (administrative_area_id, nationality_country_id, document_type);
