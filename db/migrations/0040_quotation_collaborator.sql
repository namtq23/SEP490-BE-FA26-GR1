-- Up Migration
-- Issue #110 + phân quyền báo giá giữa các seller: chỉ người tạo thao tác được báo giá của mình, trừ khi
-- người tạo cấp quyền cùng sửa cho một hoặc nhiều seller khác. Quyền cấp theo MÃ báo giá (mọi phiên bản
-- cùng quotation_number), không gồm đoàn (đoàn vẫn do người tạo phụ trách: travel_group.seller_id).
SET LOCAL search_path = bbk_travel, public;

CREATE TABLE IF NOT EXISTS bbk_travel.quotation_collaborator (
  quotation_number VARCHAR(100) NOT NULL,
  user_id BIGINT NOT NULL REFERENCES bbk_travel.app_user(id) ON DELETE CASCADE,
  granted_by BIGINT NOT NULL REFERENCES bbk_travel.app_user(id),
  granted_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (quotation_number, user_id)
);

CREATE INDEX IF NOT EXISTS ix_quotation_collaborator_user
  ON bbk_travel.quotation_collaborator (user_id);

DROP TRIGGER IF EXISTS audit_change ON bbk_travel.quotation_collaborator;
CREATE TRIGGER audit_change AFTER INSERT OR UPDATE OR DELETE ON bbk_travel.quotation_collaborator
  FOR EACH ROW EXECUTE FUNCTION bbk_travel.audit_change();

-- Down Migration
SET LOCAL search_path = bbk_travel, public;

DROP TRIGGER IF EXISTS audit_change ON bbk_travel.quotation_collaborator;
DROP TABLE IF EXISTS bbk_travel.quotation_collaborator;
