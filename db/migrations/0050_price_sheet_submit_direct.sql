-- Up Migration
-- Gửi thẳng bảng giá (duyệt bảng giá tùy chọn), tương tự quotation.send_direct ở 0048.
--  price_sheet.submit_direct: gửi bảng giá là có hiệu lực luôn, không qua hàng đợi duyệt.
--  Mặc định cấp cho Nhân viên giá và Quản lý → đúng nghiệp vụ BBK (không bắt buộc duyệt).
-- Quản trị bớt quyền này của từng nhân viên ở màn "Vai trò & quyền" (user_permission, 0020) → bảng giá
-- của người đó vào hàng đợi, chờ Quản lý bộ phận (price_sheet.approve) duyệt / trả về.
-- Thay luật cũ "bảng giá nhà hàng tự duyệt khi gửi": mọi loại dịch vụ đều theo quyền này.
SET LOCAL search_path = bbk_travel, public;

INSERT INTO bbk_travel.permission (code, name, module) VALUES
 ('price_sheet.submit_direct', 'Gửi bảng giá có hiệu lực ngay, không cần duyệt', 'PRICING')
ON CONFLICT (code) DO NOTHING;

INSERT INTO bbk_travel.role_permission (role_id, permission_id)
SELECT r.id, p.id
FROM (VALUES ('NHAN_VIEN_GIA', 'price_sheet.submit_direct'), ('QUAN_LY', 'price_sheet.submit_direct'))
  AS m(role_code, permission_code)
JOIN bbk_travel.role r ON r.code = m.role_code
JOIN bbk_travel.permission p ON p.code = m.permission_code
ON CONFLICT DO NOTHING;

-- Down Migration
DELETE FROM bbk_travel.user_permission
WHERE permission_id IN (SELECT id FROM bbk_travel.permission WHERE code = 'price_sheet.submit_direct');
DELETE FROM bbk_travel.role_permission
WHERE permission_id IN (SELECT id FROM bbk_travel.permission WHERE code = 'price_sheet.submit_direct');
DELETE FROM bbk_travel.permission WHERE code = 'price_sheet.submit_direct';
