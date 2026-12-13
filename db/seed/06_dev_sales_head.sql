-- =============================================================================
-- Trưởng BP Thị trường (người duyệt báo giá, 0063) — chỉ máy dev, mật khẩu Dev@123456. Chạy lại an toàn.
--   TBPS-01 / tbps-01@bbk.local → vai trò TRUONG_BP_SALE, bộ phận THI_TRUONG
-- =============================================================================
BEGIN;
SET LOCAL search_path = bbk_travel;

INSERT INTO app_user (employee_code, last_name, middle_name, first_name, email, password_hash, status)
SELECT 'TBPS-01', 'Đỗ', 'Thu', 'Hoà', 'tbps-01@bbk.local', a.password_hash, 'ACTIVE'
FROM app_user a WHERE a.employee_code = 'QT-ADMIN'
  AND NOT EXISTS (SELECT 1 FROM app_user x WHERE x.employee_code = 'TBPS-01');

-- 0062 từng ngừng hoạt động TBPS-01 khi gỡ vai trò: bật lại cùng tên thật (khớp thẻ demo ở FE).
UPDATE app_user SET last_name = 'Đỗ', middle_name = 'Thu', first_name = 'Hoà', status = 'ACTIVE'
WHERE employee_code = 'TBPS-01'
  AND (last_name, middle_name, first_name, status) IS DISTINCT FROM ('Đỗ', 'Thu', 'Hoà', 'ACTIVE');

INSERT INTO user_role (user_id, role_id)
SELECT u.id, r.id FROM app_user u, role r WHERE u.employee_code = 'TBPS-01' AND r.code = 'TRUONG_BP_SALE'
ON CONFLICT DO NOTHING;

INSERT INTO user_department (user_id, department_id)
SELECT u.id, d.id FROM app_user u, department d WHERE u.employee_code = 'TBPS-01' AND d.code = 'THI_TRUONG'
ON CONFLICT DO NOTHING;

COMMIT;
