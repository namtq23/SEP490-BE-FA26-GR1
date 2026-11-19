-- =============================================================================
-- 02 — Tài khoản DEV (chỉ dùng cho máy dev / môi trường thử nghiệm).
-- Mật khẩu dev chung: Dev@123456  (bcrypt cost 10). KHÔNG dùng trên production.
--   QT-ADMIN / admin@bbk.local   → vai trò QUAN_TRI (chỉ quản trị, không kiêm Sale — issue #16)
--   SALE-01  / sale01@bbk.local  → vai trò SALE
--   SALE-02  / sale02@bbk.local  → vai trò SALE (sale thứ hai cho e2e: quyền sở hữu tour/báo giá)
--   Họ tên thật đặt ở 03_dev_user_names.sql.
-- =============================================================================
BEGIN;
SET LOCAL search_path = bbk_travel, public;

INSERT INTO bbk_travel.app_user (employee_code, first_name, last_name, email, password_hash, status) VALUES
 ('QT-ADMIN', 'Admin', 'Dev', 'admin@bbk.local',  '$2b$10$79qZvHT0ghkggCn2Pg0qqecUXgelj22Nw8wqSnDEEwm3Syzyjya36', 'ACTIVE'),
 ('SALE-01',  'Sale',  'Dev', 'sale01@bbk.local', '$2b$10$79qZvHT0ghkggCn2Pg0qqecUXgelj22Nw8wqSnDEEwm3Syzyjya36', 'ACTIVE'),
 ('SALE-02',  'Sale',  'Dev', 'sale02@bbk.local', '$2b$10$79qZvHT0ghkggCn2Pg0qqecUXgelj22Nw8wqSnDEEwm3Syzyjya36', 'ACTIVE')
ON CONFLICT (employee_code) DO NOTHING;

INSERT INTO bbk_travel.user_role (user_id, role_id)
SELECT u.id, r.id
FROM (VALUES ('QT-ADMIN', 'QUAN_TRI'), ('SALE-01', 'SALE'), ('SALE-02', 'SALE')) AS m(employee_code, role_code)
JOIN bbk_travel.app_user u ON u.employee_code = m.employee_code
JOIN bbk_travel.role r ON r.code = m.role_code
ON CONFLICT DO NOTHING;

INSERT INTO bbk_travel.user_department (user_id, department_id)
SELECT u.id, d.id
FROM (VALUES ('QT-ADMIN', 'BAN_GIAM_DOC'), ('SALE-01', 'THI_TRUONG'), ('SALE-02', 'THI_TRUONG')) AS m(employee_code, department_code)
JOIN bbk_travel.app_user u ON u.employee_code = m.employee_code
JOIN bbk_travel.department d ON d.code = m.department_code
ON CONFLICT DO NOTHING;

-- DB cũ từng gán QT-ADMIN kiêm SALE: gỡ để tài khoản quản trị đúng quyền của vai trò Quản trị.
DELETE FROM bbk_travel.user_role ur
USING bbk_travel.app_user u, bbk_travel.role r
WHERE ur.user_id = u.id AND ur.role_id = r.id AND u.employee_code = 'QT-ADMIN' AND r.code = 'SALE';

COMMIT;
