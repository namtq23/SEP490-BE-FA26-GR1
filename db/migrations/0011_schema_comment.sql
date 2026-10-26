-- Up Migration
-- Đổi mô tả schema: bỏ chữ ERP khỏi tên dự án (DB dựng trước đó vẫn giữ comment cũ từ 0001).
COMMENT ON SCHEMA bbk_travel IS 'BBK Travel báo giá tour. Không có luồng duyệt: Sale toàn quyền, ràng buộc DB + audit_log bảo vệ dữ liệu.';

-- Down Migration
-- Giữ nguyên comment khi down.
