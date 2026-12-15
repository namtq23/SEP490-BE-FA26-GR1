-- Up Migration
-- Sửa lỗi 0057/0059: cột target_type VARCHAR(12) không chứa được 'VEHICLE_ROUTE' (13 ký tự).
-- Hậu quả trước khi sửa:
--   - Worker tách ý kiến feedback (FEEDBACK_OPINION) lỗi "value too long for type character varying(12)"
--     với mọi phản hồi có chấm tiêu chí Xe (ý kiến gắn vào tuyến xe) → job FAILED, không sinh ý kiến cho cả phản hồi.
--   - Ghi nhận sửa nháp lịch trình AI (itinerary_draft_edit) lỗi khi Sale đổi/xoá dịch vụ xe.
-- Trigger audit_change của feedback_opinion tham chiếu target_type trong WHEN nên phải gỡ rồi tạo lại.
SET LOCAL search_path = bbk_travel, public;

DROP TRIGGER IF EXISTS audit_change ON bbk_travel.feedback_opinion;
ALTER TABLE bbk_travel.feedback_opinion ALTER COLUMN target_type TYPE VARCHAR(16);
ALTER TABLE bbk_travel.market_preference_stat ALTER COLUMN target_type TYPE VARCHAR(16);
ALTER TABLE bbk_travel.itinerary_draft_edit ALTER COLUMN target_type TYPE VARCHAR(16);
CREATE TRIGGER audit_change AFTER UPDATE ON bbk_travel.feedback_opinion FOR EACH ROW
  WHEN (OLD.review_status IS DISTINCT FROM NEW.review_status OR OLD.target_type IS DISTINCT FROM NEW.target_type
     OR OLD.target_id IS DISTINCT FROM NEW.target_id OR OLD.aspect IS DISTINCT FROM NEW.aspect
     OR OLD.polarity IS DISTINCT FROM NEW.polarity)
  EXECUTE FUNCTION bbk_travel.audit_change();

-- Chạy lại các job tách ý kiến đã hỏng vì lỗi này (worker tự nhặt lại).
UPDATE bbk_travel.ai_index_job SET status = 'PENDING', attempts = 0, last_error = NULL
WHERE source_type = 'FEEDBACK_OPINION' AND status = 'FAILED' AND last_error ILIKE '%character varying(12)%';

-- Down Migration
-- Không thu hẹp lại được khi đã có dòng 'VEHICLE_ROUTE': xoá các dòng đó trước (mất dữ liệu ý kiến về tuyến xe).
DELETE FROM bbk_travel.feedback_opinion WHERE char_length(target_type) > 12;
DELETE FROM bbk_travel.market_preference_stat WHERE char_length(target_type) > 12;
DELETE FROM bbk_travel.itinerary_draft_edit WHERE char_length(target_type) > 12;
DROP TRIGGER IF EXISTS audit_change ON bbk_travel.feedback_opinion;
ALTER TABLE bbk_travel.feedback_opinion ALTER COLUMN target_type TYPE VARCHAR(12);
ALTER TABLE bbk_travel.market_preference_stat ALTER COLUMN target_type TYPE VARCHAR(12);
ALTER TABLE bbk_travel.itinerary_draft_edit ALTER COLUMN target_type TYPE VARCHAR(12);
CREATE TRIGGER audit_change AFTER UPDATE ON bbk_travel.feedback_opinion FOR EACH ROW
  WHEN (OLD.review_status IS DISTINCT FROM NEW.review_status OR OLD.target_type IS DISTINCT FROM NEW.target_type
     OR OLD.target_id IS DISTINCT FROM NEW.target_id OR OLD.aspect IS DISTINCT FROM NEW.aspect
     OR OLD.polarity IS DISTINCT FROM NEW.polarity)
  EXECUTE FUNCTION bbk_travel.audit_change();
