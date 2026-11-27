-- Up Migration
-- Form feedback của chính hệ thống (thay Google Form / 问卷星):
--  travel_group.feedback_token: mã khó đoán trong link công khai /f/<token> (QR HDV phát cho khách).
--  quotation_feedback.source thêm 'WEB_FORM'; imported_by NULL = khách tự gửi qua form (không có người nhập).
SET LOCAL search_path = bbk_travel, public;

ALTER TABLE bbk_travel.travel_group
  ADD COLUMN feedback_token CHAR(32) NOT NULL DEFAULT replace(gen_random_uuid()::text, '-', '');
CREATE UNIQUE INDEX ux_travel_group_feedback_token ON bbk_travel.travel_group (feedback_token);

ALTER TABLE bbk_travel.quotation_feedback
  DROP CONSTRAINT quotation_feedback_source_check,
  ADD CONSTRAINT quotation_feedback_source_check CHECK (source IN ('GOOGLE_FORM', 'WENJUANXING', 'WEB_FORM')),
  ALTER COLUMN imported_by DROP NOT NULL;

-- Down Migration
DELETE FROM bbk_travel.quotation_feedback WHERE source = 'WEB_FORM';
ALTER TABLE bbk_travel.quotation_feedback
  ALTER COLUMN imported_by SET NOT NULL,
  DROP CONSTRAINT quotation_feedback_source_check,
  ADD CONSTRAINT quotation_feedback_source_check CHECK (source IN ('GOOGLE_FORM', 'WENJUANXING'));
DROP INDEX bbk_travel.ux_travel_group_feedback_token;
ALTER TABLE bbk_travel.travel_group DROP COLUMN feedback_token;
