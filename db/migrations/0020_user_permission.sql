-- Up Migration
-- Quyền riêng theo từng người dùng (ngoài quyền mặc định của vai trò).
--  GRANT  = cho thêm quyền mà vai trò không có.
--  REVOKE = bớt quyền mà vai trò có.
-- Quyền hiệu lực = quyền của các vai trò ∪ GRANT − REVOKE (tính ở API: auth.repository.listPermissionCodes).
-- Mỗi (user, quyền) chỉ một dòng: đổi GRANT ↔ REVOKE thì cập nhật dòng đó. Ghi audit_log như bảng khác.
SET LOCAL search_path = bbk_travel, public;

CREATE TABLE IF NOT EXISTS bbk_travel.user_permission (
  user_id BIGINT NOT NULL REFERENCES bbk_travel.app_user(id) ON DELETE CASCADE,
  permission_id BIGINT NOT NULL REFERENCES bbk_travel.permission(id) ON DELETE CASCADE,
  effect VARCHAR(10) NOT NULL CONSTRAINT user_permission_effect_check CHECK (effect IN ('GRANT', 'REVOKE')),
  created_by BIGINT REFERENCES bbk_travel.app_user(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, permission_id)
);
CREATE INDEX IF NOT EXISTS ix_user_permission_permission_id ON bbk_travel.user_permission (permission_id);
CREATE INDEX IF NOT EXISTS ix_user_permission_created_by ON bbk_travel.user_permission (created_by);

COMMENT ON TABLE bbk_travel.user_permission IS
  'Quyền riêng của người dùng: GRANT thêm / REVOKE bớt so với quyền của vai trò.';

DROP TRIGGER IF EXISTS audit_change ON bbk_travel.user_permission;
CREATE TRIGGER audit_change AFTER INSERT OR UPDATE OR DELETE ON bbk_travel.user_permission
FOR EACH ROW EXECUTE FUNCTION bbk_travel.audit_change();

-- Down Migration
DROP TABLE IF EXISTS bbk_travel.user_permission;
