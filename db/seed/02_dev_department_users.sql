-- =============================================================================
-- Tài khoản DEV theo chức vụ / bộ phận để thử phân quyền (chỉ máy dev, mật khẩu Dev@123456).
-- Dùng chung hash của QT-ADMIN trong 01_dev_users.sql. Chạy lại an toàn.
-- =============================================================================
BEGIN;
SET LOCAL search_path = bbk_travel;

CREATE TEMP TABLE nu (code text, fn text, role text, dept text) ON COMMIT DROP;
INSERT INTO nu VALUES
  ('TQ-01', 'TongQuan',        'TONG_QUAN',     'BAN_GIAM_DOC'),
  ('QL-LT', 'QuanLyLuuTru',    'QUAN_LY',       'LUU_TRU'),
  ('QL-XV', 'QuanLyXeVisa',    'QUAN_LY',       'XE_VISA'),
  ('QL-NH', 'QuanLyNhaHang',   'QUAN_LY',       'NHA_HANG_CANH_DIEM'),
  ('NV-LT', 'NhanVienLuuTru',  'NHAN_VIEN_GIA', 'LUU_TRU'),
  ('NV-XV', 'NhanVienXeVisa',  'NHAN_VIEN_GIA', 'XE_VISA'),
  ('NV-NH', 'NhanVienNhaHang', 'NHAN_VIEN_GIA', 'NHA_HANG_CANH_DIEM');

INSERT INTO app_user (employee_code, first_name, last_name, email, password_hash, status)
SELECT nu.code, nu.fn, 'Test', lower(nu.code) || '@bbk.local', a.password_hash, 'ACTIVE'
FROM nu JOIN app_user a ON a.employee_code = 'QT-ADMIN'
WHERE NOT EXISTS (SELECT 1 FROM app_user x WHERE x.employee_code = nu.code);

INSERT INTO user_role (user_id, role_id)
SELECT u.id, r.id FROM nu JOIN app_user u ON u.employee_code = nu.code JOIN role r ON r.code = nu.role
ON CONFLICT DO NOTHING;

INSERT INTO user_department (user_id, department_id)
SELECT u.id, d.id FROM nu JOIN app_user u ON u.employee_code = nu.code JOIN department d ON d.code = nu.dept
ON CONFLICT DO NOTHING;

COMMIT;
