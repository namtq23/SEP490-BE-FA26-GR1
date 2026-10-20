-- Up Migration
-- Quyền cho tính năng Bảng giá (price sheet): xem / tạo-sửa-gửi duyệt / duyệt.
-- Không sửa 0002_reference_data.sql đã merge: thêm quyền mới ở migration riêng (idempotent).
SET LOCAL search_path = bbk_travel, public;

INSERT INTO bbk_travel.permission (code, name, module) VALUES
 ('price_sheet.view',    'Xem bảng giá',                 'PRICING'),
 ('price_sheet.manage',  'Tạo/sửa/gửi duyệt bảng giá',   'PRICING'),
 ('price_sheet.approve', 'Duyệt/trả về bảng giá',        'PRICING')
ON CONFLICT (code) DO NOTHING;

INSERT INTO bbk_travel.role_permission (role_id, permission_id)
SELECT r.id, p.id
FROM (VALUES
 ('TONG_QUAN', 'price_sheet.view'),
 ('QUAN_LY', 'price_sheet.view'), ('QUAN_LY', 'price_sheet.manage'), ('QUAN_LY', 'price_sheet.approve'),
 ('NHAN_VIEN_GIA', 'price_sheet.view'), ('NHAN_VIEN_GIA', 'price_sheet.manage'),
 ('SALE', 'price_sheet.view')
) AS m(role_code, permission_code)
JOIN bbk_travel.role r ON r.code = m.role_code
JOIN bbk_travel.permission p ON p.code = m.permission_code
ON CONFLICT DO NOTHING;

-- Down Migration
DELETE FROM bbk_travel.role_permission
WHERE permission_id IN (
  SELECT id FROM bbk_travel.permission WHERE code IN ('price_sheet.view','price_sheet.manage','price_sheet.approve')
);
DELETE FROM bbk_travel.permission WHERE code IN ('price_sheet.view','price_sheet.manage','price_sheet.approve');
