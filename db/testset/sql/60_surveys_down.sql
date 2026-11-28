-- Gỡ khảo sát & đánh giá NCC testset (api/60_surveys.mjs): mọi phiếu của NCC TS-*. Đoạn AI đã index từ phiếu
-- (nguồn SURVEY_NOTE) sẽ bị bỏ ở lần reindex sau.
BEGIN;
SET LOCAL search_path = bbk_travel, public;
SELECT pg_advisory_xact_lock(20261127, 60);

CREATE TEMP TABLE ts_survey ON COMMIT DROP AS
  SELECT sv.id FROM surveys sv JOIN supplier s ON s.id = sv.supplier_id WHERE s.code LIKE 'TS-%';

DELETE FROM survey_scores WHERE survey_id IN (SELECT id FROM ts_survey);
DELETE FROM surveys WHERE id IN (SELECT id FROM ts_survey);

COMMIT;
