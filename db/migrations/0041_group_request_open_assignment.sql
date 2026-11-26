-- Up Migration
-- Issue: seller giao phiếu visa có thể chọn một nhân viên Xe–Visa cụ thể, hoặc để "mở" cho cả bộ phận.
-- Phiếu mở (assigned_to IS NULL) hiện trong hàng đợi của mọi nhân viên XE_VISA; ai bấm "Nhận việc" trước
-- thì phiếu gán cho người đó. Từ lúc đã nhận việc, phiếu bắt buộc có người phụ trách.
SET LOCAL search_path = bbk_travel, public;

ALTER TABLE bbk_travel.group_service_request ALTER COLUMN assigned_to DROP NOT NULL;
ALTER TABLE bbk_travel.group_service_request
  ADD CONSTRAINT group_service_request_assigned_when_taken
  CHECK (assigned_to IS NOT NULL OR status IN ('DRAFT', 'SUBMITTED', 'CANCELLED'));

-- Down Migration
SET LOCAL search_path = bbk_travel, public;

ALTER TABLE bbk_travel.group_service_request
  DROP CONSTRAINT IF EXISTS group_service_request_assigned_when_taken;
-- Lỗi nếu còn phiếu mở: gán người hoặc huỷ các phiếu đó trước khi rollback.
ALTER TABLE bbk_travel.group_service_request ALTER COLUMN assigned_to SET NOT NULL;
