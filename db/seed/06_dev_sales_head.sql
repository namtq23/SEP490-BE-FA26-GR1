-- =============================================================================
-- Trưởng BP Thị trường (specs/truong-bp-sale) — chỉ máy dev, mật khẩu Dev@123456. Chạy lại an toàn.
--   TBPS-01 / tbps-01@bbk.local → vai trò TRUONG_BP_SALE, bộ phận THI_TRUONG
-- Đối tác chưa có sale phụ trách: chia xen kẽ cho SALE-01 / SALE-02 (theo id) để demo lọc theo sale.
-- =============================================================================
BEGIN;
SET LOCAL search_path = bbk_travel;

INSERT INTO app_user (employee_code, first_name, last_name, email, password_hash, status)
SELECT 'TBPS-01', 'TruongBPSale', 'Test', 'tbps-01@bbk.local', a.password_hash, 'ACTIVE'
FROM app_user a WHERE a.employee_code = 'QT-ADMIN'
  AND NOT EXISTS (SELECT 1 FROM app_user x WHERE x.employee_code = 'TBPS-01');

INSERT INTO user_role (user_id, role_id)
SELECT u.id, r.id FROM app_user u, role r WHERE u.employee_code = 'TBPS-01' AND r.code = 'TRUONG_BP_SALE'
ON CONFLICT DO NOTHING;

INSERT INTO user_department (user_id, department_id)
SELECT u.id, d.id FROM app_user u, department d WHERE u.employee_code = 'TBPS-01' AND d.code = 'THI_TRUONG'
ON CONFLICT DO NOTHING;

WITH sales AS (
  SELECT (SELECT id FROM app_user WHERE employee_code = 'SALE-01') AS s1,
         (SELECT id FROM app_user WHERE employee_code = 'SALE-02') AS s2,
         (SELECT id FROM app_user WHERE employee_code = 'TBPS-01') AS head
), picked AS (
  SELECT pa.id, CASE WHEN pa.id % 2 = 1 THEN s.s1 ELSE s.s2 END AS owner, s.head
  FROM partner_agent pa, sales s
  WHERE pa.owner_user_id IS NULL AND s.s1 IS NOT NULL AND s.s2 IS NOT NULL
), upd AS (
  UPDATE partner_agent pa SET owner_user_id = p.owner FROM picked p WHERE pa.id = p.id
  RETURNING pa.id, pa.owner_user_id
)
INSERT INTO partner_agent_owner_history (partner_agent_id, from_user_id, to_user_id, reason, actor_id)
SELECT upd.id, NULL, upd.owner_user_id, 'Dữ liệu dev: gán ban đầu', (SELECT head FROM sales) FROM upd;

COMMIT;
