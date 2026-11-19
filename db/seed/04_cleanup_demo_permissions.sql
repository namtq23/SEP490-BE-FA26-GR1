-- =============================================================================
-- 04 — Dọn quyền giả DEMO-RP3-* mà bản cũ của db/demo/02_seed_demo.sql từng tạo (issue #21).
-- Vai trò demo được gán lại mã quyền thật trước khi xoá, nên không mất quyền. Chạy lại an toàn.
-- =============================================================================
BEGIN;
SET LOCAL search_path = bbk_travel;

INSERT INTO role_permission (role_id, permission_id)
SELECT r.id, p.id
FROM (VALUES
  ('DEMO-RP3-SELLER', 'price.view'), ('DEMO-RP3-SELLER', 'quotation.manage'), ('DEMO-RP3-SELLER', 'quotation.view'),
  ('DEMO-RP3-STAFF', 'price.view'), ('DEMO-RP3-MANAGER', 'price.view')
) AS m(role_code, permission_code)
JOIN role r ON r.code = m.role_code
JOIN permission p ON p.code = m.permission_code
ON CONFLICT DO NOTHING;

DELETE FROM role_permission rp USING permission p
WHERE rp.permission_id = p.id AND p.code LIKE 'DEMO-RP3-%';
DELETE FROM user_permission up USING permission p
WHERE up.permission_id = p.id AND p.code LIKE 'DEMO-RP3-%';
DELETE FROM permission WHERE code LIKE 'DEMO-RP3-%';

COMMIT;
