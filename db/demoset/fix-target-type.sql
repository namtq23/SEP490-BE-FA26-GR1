-- CHỈ dùng cho DB demo/local. Sửa lỗi schema 0057: target_type VARCHAR(12) không chứa được 'VEHICLE_ROUTE' (13 ký tự)
-- → worker tách ý kiến feedback lỗi "value too long for type character varying(12)" với mọi phản hồi có chấm điểm Xe.
-- Bản sửa chính thức phải là một migration mới (báo Lead), không sửa migration đã merge.
BEGIN;
DROP TRIGGER IF EXISTS audit_change ON bbk_travel.feedback_opinion;
ALTER TABLE bbk_travel.feedback_opinion ALTER COLUMN target_type TYPE varchar(16);
ALTER TABLE bbk_travel.market_preference_stat ALTER COLUMN target_type TYPE varchar(16);
CREATE TRIGGER audit_change AFTER UPDATE ON bbk_travel.feedback_opinion FOR EACH ROW
  WHEN (OLD.review_status IS DISTINCT FROM NEW.review_status OR OLD.target_type IS DISTINCT FROM NEW.target_type
     OR OLD.target_id IS DISTINCT FROM NEW.target_id OR OLD.aspect IS DISTINCT FROM NEW.aspect OR OLD.polarity IS DISTINCT FROM NEW.polarity)
  EXECUTE FUNCTION bbk_travel.audit_change();
UPDATE bbk_travel.ai_index_job SET status = 'PENDING', attempts = 0, last_error = NULL
  WHERE source_type = 'FEEDBACK_OPINION' AND status = 'FAILED';
COMMIT;
