-- =============================================================================
-- Trưởng BP Thị trường (specs/truong-bp-sale) — chỉ máy dev, mật khẩu Dev@123456. Chạy lại an toàn.
--   TBPS-01 / tbps-01@bbk.local → vai trò TRUONG_BP_SALE, bộ phận THI_TRUONG
-- Đối tác chưa có sale phụ trách: giao cho sale đã báo giá nhiều nhất ở đối tác đó (xem dưới).
-- =============================================================================
BEGIN;
SET LOCAL search_path = bbk_travel;

INSERT INTO app_user (employee_code, last_name, middle_name, first_name, email, password_hash, status)
SELECT 'TBPS-01', 'Đỗ', 'Thu', 'Hoà', 'tbps-01@bbk.local', a.password_hash, 'ACTIVE'
FROM app_user a WHERE a.employee_code = 'QT-ADMIN'
  AND NOT EXISTS (SELECT 1 FROM app_user x WHERE x.employee_code = 'TBPS-01');

-- Họ tên thật (khớp thẻ demo "Đỗ Thu Hoà" ở FE) cho DB đã tạo TBPS-01 với tên giữ chỗ trước đó.
UPDATE app_user SET last_name = 'Đỗ', middle_name = 'Thu', first_name = 'Hoà'
WHERE employee_code = 'TBPS-01' AND (last_name, middle_name, first_name) IS DISTINCT FROM ('Đỗ', 'Thu', 'Hoà');

INSERT INTO user_role (user_id, role_id)
SELECT u.id, r.id FROM app_user u, role r WHERE u.employee_code = 'TBPS-01' AND r.code = 'TRUONG_BP_SALE'
ON CONFLICT DO NOTHING;

INSERT INTO user_department (user_id, department_id)
SELECT u.id, d.id FROM app_user u, department d WHERE u.employee_code = 'TBPS-01' AND d.code = 'THI_TRUONG'
ON CONFLICT DO NOTHING;

-- Sale phụ trách mặc định của mỗi đối tác: sale (SALE-01/02) đã lập nhiều báo giá nhất cho đối tác đó
-- (hoà thì người báo giá gần nhất); đối tác chưa có báo giá thì chia xen kẽ theo id.
CREATE TEMP TABLE dev_owner ON COMMIT DROP AS
WITH sales AS (
  SELECT (SELECT id FROM app_user WHERE employee_code = 'SALE-01') AS s1,
         (SELECT id FROM app_user WHERE employee_code = 'SALE-02') AS s2
), quoted AS (
  SELECT q.partner_agent_id, q.created_by,
         row_number() OVER (PARTITION BY q.partner_agent_id ORDER BY count(*) DESC, max(q.created_at) DESC) AS rn
  FROM quotation q, sales s
  WHERE q.deleted_at IS NULL AND q.created_by IN (s.s1, s.s2)
  GROUP BY q.partner_agent_id, q.created_by
)
SELECT pa.id, COALESCE(qt.created_by, CASE WHEN pa.id % 2 = 1 THEN s.s1 ELSE s.s2 END) AS owner
FROM partner_agent pa
CROSS JOIN sales s
LEFT JOIN quoted qt ON qt.partner_agent_id = pa.id AND qt.rn = 1
WHERE s.s1 IS NOT NULL AND s.s2 IS NOT NULL;

-- Đối tác chưa có sale phụ trách → gán, ghi lịch sử "gán ban đầu".
WITH upd AS (
  UPDATE partner_agent pa SET owner_user_id = d.owner
  FROM dev_owner d WHERE pa.id = d.id AND pa.owner_user_id IS NULL
  RETURNING pa.id, pa.owner_user_id
)
INSERT INTO partner_agent_owner_history (partner_agent_id, from_user_id, to_user_id, reason, actor_id)
SELECT upd.id, NULL, upd.owner_user_id, 'Dữ liệu dev: gán ban đầu',
       (SELECT id FROM app_user WHERE employee_code = 'TBPS-01')
FROM upd;

-- DB đã chạy bản seed cũ (chia theo id, lệch với người đã báo giá): sửa lại đối tác chỉ có đúng một dòng
-- lịch sử là dòng "gán ban đầu" của seed — đối tác đã được gán / chuyển tay thì giữ nguyên.
WITH seeded_only AS (
  SELECT h.partner_agent_id, max(h.id) AS history_id
  FROM partner_agent_owner_history h
  GROUP BY h.partner_agent_id
  HAVING count(*) = 1 AND bool_and(h.reason = 'Dữ liệu dev: gán ban đầu' AND h.from_user_id IS NULL)
), fix AS (
  UPDATE partner_agent pa SET owner_user_id = d.owner
  FROM dev_owner d JOIN seeded_only so ON so.partner_agent_id = d.id
  WHERE pa.id = d.id AND pa.owner_user_id IS DISTINCT FROM d.owner
  RETURNING pa.id, pa.owner_user_id, so.history_id
)
UPDATE partner_agent_owner_history h SET to_user_id = fix.owner_user_id
FROM fix WHERE h.id = fix.history_id;

COMMIT;
