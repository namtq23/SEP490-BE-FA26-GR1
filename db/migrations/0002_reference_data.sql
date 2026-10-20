-- Up Migration
-- Sinh từ db/init/01_permissions.sql (BE-CORE-13) (BE-CORE-11). Không sửa migration đã merge: thay đổi mới → file mới.
-- =============================================================================
-- 01 — Quyền (permission), 5 vai trò và ma trận role_permission mặc định.
-- Chạy sau 00_init.sql. Idempotent (ON CONFLICT DO NOTHING) để chạy lại an toàn.
-- Quyết định: KHÔNG có luồng duyệt; Sale toàn quyền trên báo giá.
-- =============================================================================
SET LOCAL search_path = bbk_travel, public;

INSERT INTO bbk_travel.permission (code, name, module) VALUES
 ('quotation.manage', 'Tạo/sửa/gửi/xác nhận/huỷ báo giá', 'QUOTATION'),
 ('quotation.view',   'Xem báo giá',                        'QUOTATION'),
 ('price.manage',     'Nhập/sửa hợp đồng và giá dịch vụ',   'PRICING'),
 ('price.view',       'Xem kho giá',                        'PRICING'),
 ('supplier.manage',  'Tạo/sửa nhà cung cấp và dịch vụ',    'SUPPLIER'),
 ('supplier.view',    'Xem nhà cung cấp và dịch vụ',        'SUPPLIER'),
 ('user.admin',       'Quản trị người dùng, vai trò, bộ phận', 'ADMIN'),
 ('catalog.manage',   'Quản lý danh mục nền (mùa, phân khúc)', 'CATALOG'),
 ('catalog.view',     'Xem danh mục nền',                   'CATALOG')
ON CONFLICT (code) DO NOTHING;

INSERT INTO bbk_travel.role (code, name) VALUES
 ('TONG_QUAN',     'Tổng quản'),
 ('QUAN_LY',       'Quản lý'),
 ('NHAN_VIEN_GIA', 'Nhân viên giá'),
 ('SALE',          'Sale'),
 ('QUAN_TRI',      'Quản trị')
ON CONFLICT (code) DO NOTHING;

INSERT INTO bbk_travel.role_permission (role_id, permission_id)
SELECT r.id, p.id
FROM (VALUES
 ('TONG_QUAN', 'quotation.view'), ('TONG_QUAN', 'price.view'), ('TONG_QUAN', 'supplier.view'), ('TONG_QUAN', 'catalog.view'),
 ('QUAN_LY', 'quotation.view'), ('QUAN_LY', 'price.manage'), ('QUAN_LY', 'price.view'),
 ('QUAN_LY', 'supplier.manage'), ('QUAN_LY', 'supplier.view'), ('QUAN_LY', 'catalog.manage'), ('QUAN_LY', 'catalog.view'),
 ('NHAN_VIEN_GIA', 'price.manage'), ('NHAN_VIEN_GIA', 'price.view'),
 ('NHAN_VIEN_GIA', 'supplier.manage'), ('NHAN_VIEN_GIA', 'supplier.view'), ('NHAN_VIEN_GIA', 'catalog.view'),
 ('SALE', 'quotation.manage'), ('SALE', 'quotation.view'), ('SALE', 'price.view'),
 ('SALE', 'supplier.view'), ('SALE', 'catalog.view'),
 ('QUAN_TRI', 'user.admin'), ('QUAN_TRI', 'catalog.manage'), ('QUAN_TRI', 'catalog.view')
) AS m(role_code, permission_code)
JOIN bbk_travel.role r ON r.code = m.role_code
JOIN bbk_travel.permission p ON p.code = m.permission_code
ON CONFLICT DO NOTHING;

-- Bộ phận mặc định (theo roles-permissions.md).
INSERT INTO bbk_travel.department (code, name) VALUES
 ('LUU_TRU',        'Lưu trú'),
 ('NHA_HANG_CANH_DIEM', 'Nhà hàng – Cảnh điểm'),
 ('XE_VISA',        'Xe – Visa'),
 ('THI_TRUONG',     'Thị trường (Sale)'),
 ('BAN_GIAM_DOC',   'Ban giám đốc')
ON CONFLICT (code) DO NOTHING;

-- Down Migration
-- Dữ liệu tham chiếu: không xoá khi down (có thể đang được dùng).
