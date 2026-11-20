-- Up Migration
-- Quyền xoá nhà cung cấp (chỉ NCC chưa có hợp đồng / bảng giá / quy tắc giá — xem suppliers.service.remove).
-- Mặc định: Quản lý (chỉ NCC thuộc bộ phận mình) và Quản trị. Quản trị cấp thêm / bớt cho từng người ở
-- màn "Vai trò & quyền" (bảng user_permission, migration 0020). Quản trị cần xem NCC để mở được NCC cần xoá.
SET LOCAL search_path = bbk_travel, public;

INSERT INTO bbk_travel.permission (code, name, module) VALUES
 ('supplier.delete', 'Xoá nhà cung cấp chưa có dữ liệu giá', 'SUPPLIER')
ON CONFLICT (code) DO NOTHING;

INSERT INTO bbk_travel.role_permission (role_id, permission_id)
SELECT r.id, p.id
FROM (VALUES ('QUAN_LY', 'supplier.delete'), ('QUAN_TRI', 'supplier.delete'), ('QUAN_TRI', 'supplier.view'))
  AS m(role_code, permission_code)
JOIN bbk_travel.role r ON r.code = m.role_code
JOIN bbk_travel.permission p ON p.code = m.permission_code
ON CONFLICT DO NOTHING;

-- Down Migration
DELETE FROM bbk_travel.role_permission
WHERE role_id = (SELECT id FROM bbk_travel.role WHERE code = 'QUAN_TRI')
  AND permission_id = (SELECT id FROM bbk_travel.permission WHERE code = 'supplier.view');
DELETE FROM bbk_travel.user_permission
WHERE permission_id IN (SELECT id FROM bbk_travel.permission WHERE code = 'supplier.delete');
DELETE FROM bbk_travel.role_permission
WHERE permission_id IN (SELECT id FROM bbk_travel.permission WHERE code = 'supplier.delete');
DELETE FROM bbk_travel.permission WHERE code = 'supplier.delete';
