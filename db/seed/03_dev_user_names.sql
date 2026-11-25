-- =============================================================================
-- 03 — Đặt họ tên thật cho tài khoản DEV (khớp thẻ "Tài khoản demo nhanh" ở FE).
-- 01/02 tạo tài khoản với tên giữ chỗ (Admin Dev, Test NhanVienLuuTru…); file này
-- cập nhật họ tên để giao diện chào đúng tên riêng. Chỉ đụng mã nhân viên DEV. Chạy lại an toàn.
-- =============================================================================
BEGIN;
SET LOCAL search_path = bbk_travel;

UPDATE app_user u
SET last_name = n.last_name, middle_name = n.middle_name, first_name = n.first_name
FROM (VALUES
  ('QT-ADMIN', 'Đỗ',     'Minh',  'Quân'),
  ('SALE-01',  'Trần',   'Thu',   'Hà'),
  ('SALE-02',  'Ngô',    'Gia',   'Linh'),
  ('TQ-01',    'Nguyễn', 'Văn',   'Tuấn'),
  ('QL-LT',    'Lê',     NULL,    'Minh'),
  ('QL-XV',    'Vũ',     'Quốc',  'Hùng'),
  ('QL-NH',    'Đặng',   'Thu',   'Hằng'),
  ('NV-LT',    'Phạm',   'Ngọc',  'Lan'),
  ('NV-XV',    'Hoàng',  'Minh',  'Đức'),
  ('NV-NH',    'Bùi',    'Thanh', 'Mai')
) AS n(employee_code, last_name, middle_name, first_name)
WHERE u.employee_code = n.employee_code
  AND (u.last_name, u.middle_name, u.first_name) IS DISTINCT FROM (n.last_name, n.middle_name, n.first_name);

COMMIT;
