-- =============================================================================
-- 02 — Tài khoản DEV (chỉ dùng cho máy dev / môi trường thử nghiệm).
-- Mật khẩu dev chung: Dev@123456  (bcrypt cost 10). KHÔNG dùng trên production.
--   QT-ADMIN / admin@bbk.local   → vai trò QUAN_TRI + SALE
--   SALE-01  / sale01@bbk.local  → vai trò SALE
--   Họ tên thật đặt ở 03_dev_user_names.sql.
-- =============================================================================
BEGIN;
SET LOCAL search_path = bbk_travel, public;

INSERT INTO bbk_travel.app_user (employee_code, first_name, last_name, email, password_hash, status) VALUES
 ('QT-ADMIN', 'Admin', 'Dev', 'admin@bbk.local',  '$2b$10$79qZvHT0ghkggCn2Pg0qqecUXgelj22Nw8wqSnDEEwm3Syzyjya36', 'ACTIVE'),
 ('SALE-01',  'Sale',  'Dev', 'sale01@bbk.local', '$2b$10$79qZvHT0ghkggCn2Pg0qqecUXgelj22Nw8wqSnDEEwm3Syzyjya36', 'ACTIVE')
ON CONFLICT (employee_code) DO NOTHING;

INSERT INTO bbk_travel.user_role (user_id, role_id)
SELECT u.id, r.id
FROM (VALUES ('QT-ADMIN', 'QUAN_TRI'), ('QT-ADMIN', 'SALE'), ('SALE-01', 'SALE')) AS m(employee_code, role_code)
JOIN bbk_travel.app_user u ON u.employee_code = m.employee_code
JOIN bbk_travel.role r ON r.code = m.role_code
ON CONFLICT DO NOTHING;

INSERT INTO bbk_travel.user_department (user_id, department_id)
SELECT u.id, d.id
FROM (VALUES ('QT-ADMIN', 'BAN_GIAM_DOC'), ('SALE-01', 'THI_TRUONG')) AS m(employee_code, department_code)
JOIN bbk_travel.app_user u ON u.employee_code = m.employee_code
JOIN bbk_travel.department d ON d.code = m.department_code
ON CONFLICT DO NOTHING;

COMMIT;
