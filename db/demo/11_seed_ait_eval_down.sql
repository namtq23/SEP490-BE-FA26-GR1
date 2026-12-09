-- Gỡ dữ liệu của seed 11 (DEMO-AIT-HK/TW/SG và 12 yêu cầu AIT-EVAL-*). Chỉ cho DB test/demo biệt lập.
-- Chạy TRƯỚC 10_seed_feedback_markets_down.sql (seed 10 sở hữu DEMO-AIT-CN; cặp gần nhau tự xoá theo thị trường).
--  * Tour nháp tạo khi áp dụng nháp của các yêu cầu này: xoá nếu chưa có báo giá/đoàn, có rồi thì chỉ gỡ liên kết.
--  * Thị trường chỉ xoá khi không còn báo giá, giá, phản hồi, ý kiến hay yêu cầu nào khác dùng tới.
BEGIN;
SET LOCAL search_path = bbk_travel, public;
DO $$ BEGIN
  IF current_database() !~ '(_test|_demo)$' THEN
    RAISE EXCEPTION 'Gỡ seed AIT chỉ chạy trên DB test/demo biệt lập';
  END IF;
END $$;

CREATE TEMP TABLE ait_eval_request ON COMMIT DROP AS
  SELECT id FROM tour_request WHERE request_code LIKE 'AIT-EVAL-%';
CREATE TEMP TABLE ait_eval_tour ON COMMIT DROP AS
  SELECT t.id FROM tour t
  WHERE t.tour_request_id IN (SELECT id FROM ait_eval_request)
    AND t.status = 'DRAFT'
    AND NOT EXISTS (SELECT 1 FROM quotation q WHERE q.tour_id = t.id)
    AND NOT EXISTS (SELECT 1 FROM travel_group g WHERE g.tour_id = t.id);

-- Tour đã được dùng tiếp (có báo giá/đoàn hoặc không còn DRAFT): giữ, chỉ bỏ liên kết với yêu cầu demo.
UPDATE tour SET tour_request_id = NULL
WHERE tour_request_id IN (SELECT id FROM ait_eval_request) AND id NOT IN (SELECT id FROM ait_eval_tour);

DELETE FROM itinerary_draft
WHERE tour_request_id IN (SELECT id FROM ait_eval_request) OR applied_tour_id IN (SELECT id FROM ait_eval_tour);
UPDATE itinerary_draft SET base_tour_id = NULL WHERE base_tour_id IN (SELECT id FROM ait_eval_tour);
UPDATE feedback_opinion SET template_tour_id = NULL WHERE template_tour_id IN (SELECT id FROM ait_eval_tour);
UPDATE feedback_opinion SET root_tour_id = NULL WHERE root_tour_id IN (SELECT id FROM ait_eval_tour);
DELETE FROM tour_request_suggestion WHERE tour_id IN (SELECT id FROM ait_eval_tour);
DELETE FROM knowledge_chunk
WHERE source_type IN ('TOUR_TEMPLATE', 'TOUR_DAY') AND source_id IN (SELECT id FROM ait_eval_tour);
DELETE FROM ai_index_job
WHERE source_type IN ('TOUR_TEMPLATE', 'TOUR_DAY') AND source_id IN (SELECT id FROM ait_eval_tour);
DELETE FROM tour_item WHERE tour_day_id IN (SELECT id FROM tour_day WHERE tour_id IN (SELECT id FROM ait_eval_tour));
DELETE FROM tour_day WHERE tour_id IN (SELECT id FROM ait_eval_tour);
DELETE FROM tour WHERE id IN (SELECT id FROM ait_eval_tour);

-- Khu vực, gợi ý và nháp còn lại xoá theo CASCADE.
DELETE FROM tour_request WHERE id IN (SELECT id FROM ait_eval_request);

CREATE TEMP TABLE ait_eval_market ON COMMIT DROP AS
  SELECT s.id FROM market_segment s
  WHERE s.code IN ('DEMO-AIT-HK', 'DEMO-AIT-TW', 'DEMO-AIT-SG')
    AND NOT EXISTS (SELECT 1 FROM tour_request r WHERE r.market_segment_id = s.id)
    AND NOT EXISTS (SELECT 1 FROM quotation q WHERE q.market_segment_id = s.id)
    AND NOT EXISTS (SELECT 1 FROM service_price p WHERE p.market_segment_id = s.id)
    AND NOT EXISTS (SELECT 1 FROM price_sheet_cell c WHERE c.market_segment_id = s.id)
    AND NOT EXISTS (SELECT 1 FROM quotation_feedback f WHERE f.market_segment_id = s.id)
    AND NOT EXISTS (SELECT 1 FROM feedback_opinion o WHERE o.market_segment_id = s.id)
    AND NOT EXISTS (SELECT 1 FROM itinerary_draft d WHERE d.market_segment_id = s.id);
-- Thống kê ưa thích là dữ liệu tính lại được; market_affinity xoá theo CASCADE.
DELETE FROM market_preference_stat WHERE market_segment_id IN (SELECT id FROM ait_eval_market);
DELETE FROM market_segment WHERE id IN (SELECT id FROM ait_eval_market);
COMMIT;
