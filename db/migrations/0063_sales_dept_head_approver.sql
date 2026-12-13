-- Up Migration
-- Trưởng bộ phận Thị trường chỉ là người duyệt báo giá (thay Tổng quản), KHÔNG có sale phụ trách mã khách.
--  - TRUONG_BP_SALE: xem báo giá + duyệt / trả về báo giá của sale không được gửi thẳng (quotation.send_direct bị thu).
--    Không tạo / sửa báo giá (không có quotation.manage), không gán / chuyển mã khách.
--  - Tổng quản thôi duyệt báo giá (thu quotation.approve), vẫn xem báo giá như trước.
-- Phần sale phụ trách mã khách (owner_user_id, partner.assign / partner.view_all) đã gỡ ở 0062, không đưa lại.
SET LOCAL search_path = bbk_travel, public;

INSERT INTO bbk_travel.role (code, name) VALUES ('TRUONG_BP_SALE', 'Trưởng bộ phận Thị trường')
ON CONFLICT (code) DO NOTHING;

INSERT INTO bbk_travel.role_permission (role_id, permission_id)
SELECT r.id, p.id
FROM bbk_travel.role r
JOIN bbk_travel.permission p ON p.code IN (
  'quotation.view', 'quotation.approve',
  'price.view', 'price_sheet.view', 'supplier.view', 'catalog.view', 'rule.view')
WHERE r.code = 'TRUONG_BP_SALE'
ON CONFLICT DO NOTHING;

DELETE FROM bbk_travel.role_permission
WHERE role_id = (SELECT id FROM bbk_travel.role WHERE code = 'TONG_QUAN')
  AND permission_id = (SELECT id FROM bbk_travel.permission WHERE code = 'quotation.approve');

-- Down Migration
SET LOCAL search_path = bbk_travel, public;

INSERT INTO bbk_travel.role_permission (role_id, permission_id)
SELECT r.id, p.id FROM bbk_travel.role r, bbk_travel.permission p
WHERE r.code = 'TONG_QUAN' AND p.code = 'quotation.approve'
ON CONFLICT DO NOTHING;

UPDATE bbk_travel.app_user u SET status = 'INACTIVE'
WHERE EXISTS (
    SELECT 1 FROM bbk_travel.user_role ur JOIN bbk_travel.role r ON r.id = ur.role_id
    WHERE ur.user_id = u.id AND r.code = 'TRUONG_BP_SALE')
  AND NOT EXISTS (
    SELECT 1 FROM bbk_travel.user_role ur JOIN bbk_travel.role r ON r.id = ur.role_id
    WHERE ur.user_id = u.id AND r.code <> 'TRUONG_BP_SALE');

DELETE FROM bbk_travel.user_role WHERE role_id = (SELECT id FROM bbk_travel.role WHERE code = 'TRUONG_BP_SALE');
DELETE FROM bbk_travel.role_permission WHERE role_id = (SELECT id FROM bbk_travel.role WHERE code = 'TRUONG_BP_SALE');
DELETE FROM bbk_travel.role WHERE code = 'TRUONG_BP_SALE';
