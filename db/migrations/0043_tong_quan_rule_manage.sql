-- Up Migration
-- Issue #116: Quản lý chỉ bật/tắt, sửa, xoá quy tắc giá thuộc dịch vụ của bộ phận mình (kiểm tra ở
-- pricing-rules.service); Tổng quản được thao tác quy tắc của mọi bộ phận → cấp thêm rule.manage.
INSERT INTO bbk_travel.role_permission (role_id, permission_id)
SELECT r.id, p.id
FROM bbk_travel.role r
JOIN bbk_travel.permission p ON p.code = 'rule.manage'
WHERE r.code = 'TONG_QUAN'
ON CONFLICT DO NOTHING;

-- Down Migration
DELETE FROM bbk_travel.role_permission
WHERE role_id = (SELECT id FROM bbk_travel.role WHERE code = 'TONG_QUAN')
  AND permission_id = (SELECT id FROM bbk_travel.permission WHERE code = 'rule.manage');
