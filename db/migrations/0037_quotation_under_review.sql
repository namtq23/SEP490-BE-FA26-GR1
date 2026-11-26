-- Up Migration
-- Issue: "Đối tác đang xem xét" chưa có endpoint — FE (QuoteActions/QuoteBoard) đã gọi
-- POST /quotations/:id/review và hiển thị trạng thái 'under_review' nhưng BE chưa có trạng thái
-- UNDER_REVIEW, cột lưu lý do, hay hàm chuyển trạng thái tương ứng.
SET LOCAL search_path = bbk_travel, public;

ALTER TABLE bbk_travel.quotation
  DROP CONSTRAINT IF EXISTS quotation_status_check,
  ADD CONSTRAINT quotation_status_check
    CHECK (status IN ('DRAFT','READY','SENT','UNDER_REVIEW','CONFIRMED','CANCELLED','ARCHIVED')),
  ADD COLUMN IF NOT EXISTS status_reason TEXT;

ALTER TABLE bbk_travel.quotation
  DROP CONSTRAINT IF EXISTS quotation_status_reason_check,
  ADD CONSTRAINT quotation_status_reason_check
    CHECK (status_reason IS NULL OR (length(btrim(status_reason)) BETWEEN 1 AND 2000));

COMMENT ON COLUMN bbk_travel.quotation.status_reason IS
  'Lý do khi chuyển sang Đang xem xét (mark_quotation_under_review); chỉ đọc, không phải giá.';

-- Đối tác đang xem xét bản đã gửi: SENT → UNDER_REVIEW, ghi lý do.
CREATE FUNCTION bbk_travel.mark_quotation_under_review(p_id BIGINT, p_reason TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
 UPDATE bbk_travel.quotation
 SET status = 'UNDER_REVIEW', status_reason = NULLIF(btrim(COALESCE(p_reason, '')), '')
 WHERE id = p_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Không tìm thấy báo giá %', p_id; END IF;
END $$;

-- Mở lại guard_quotation: cho phép SENT→UNDER_REVIEW và UNDER_REVIEW→CONFIRMED/CANCELLED/ARCHIVED
-- (giữ nguyên các nhánh khác của migration 0030); status_reason vào danh sách cột "vòng đời" để
-- đổi lý do xem xét không bị chặn bởi kiểm tra "không được đổi giá".
CREATE OR REPLACE FUNCTION bbk_travel.guard_quotation() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE retained BOOLEAN;
 lifecycle TEXT[] := ARRAY['status','sent_at','export_snapshot','confirmed_at','cancelled_at','cancel_reason',
   'archived_at','fulfilment_stage','completed_at','status_reason'];
BEGIN
 IF TG_OP = 'INSERT' THEN
  IF NEW.valid_until < NEW.created_at::date THEN
   RAISE EXCEPTION 'Hạn báo giá % đã qua so với ngày tạo %', NEW.valid_until, NEW.created_at::date; END IF;
  IF NEW.status NOT IN ('DRAFT','READY') THEN RAISE EXCEPTION 'Báo giá mới phải ở trạng thái DRAFT/READY'; END IF;
  RETURN NEW;
 END IF;
 IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Không xoá báo giá: dùng deleted_at cho bản nháp, archived_at cho bản đã gửi'; END IF;

 retained := OLD.sent_at IS NOT NULL OR EXISTS (SELECT 1 FROM bbk_travel.cost_estimate WHERE quotation_id = OLD.id);
 IF retained AND ((to_jsonb(NEW) - lifecycle) IS DISTINCT FROM (to_jsonb(OLD) - lifecycle)) THEN
  RAISE EXCEPTION 'Báo giá đã gửi/có dự toán không được đổi giá: tạo phiên bản mới'; END IF;
 IF OLD.sent_at IS NOT NULL THEN
  IF NEW.sent_at IS DISTINCT FROM OLD.sent_at OR NEW.export_snapshot IS DISTINCT FROM OLD.export_snapshot THEN
   RAISE EXCEPTION 'Thời điểm gửi và bản gửi khách không được sửa'; END IF;
  IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
     (OLD.status = 'SENT' AND NEW.status IN ('UNDER_REVIEW','CONFIRMED','CANCELLED','ARCHIVED'))
     OR (OLD.status = 'UNDER_REVIEW' AND NEW.status IN ('CONFIRMED','CANCELLED','ARCHIVED'))
     OR (OLD.status = 'CONFIRMED' AND NEW.status = 'CANCELLED' AND OLD.fulfilment_stage IS DISTINCT FROM 'DONE')
     OR (OLD.status IN ('CONFIRMED','CANCELLED') AND NEW.status = 'ARCHIVED')) THEN
   RAISE EXCEPTION 'Chuyển trạng thái không hợp lệ: % → %', OLD.status, NEW.status; END IF;
 ELSIF NEW.status IN ('UNDER_REVIEW','CONFIRMED','CANCELLED','ARCHIVED') THEN
  RAISE EXCEPTION 'Báo giá chưa gửi: dùng send_quotation trước khi xem xét/xác nhận/huỷ/lưu trữ';
 END IF;
 IF NEW.deleted_at IS NOT NULL AND (OLD.status NOT IN ('DRAFT','READY') OR retained) THEN
  RAISE EXCEPTION 'Chỉ xoá mềm được bản nháp chưa gửi, chưa có dự toán'; END IF;
 IF NEW.tour_id IS DISTINCT FROM OLD.tour_id AND EXISTS (SELECT 1 FROM bbk_travel.quotation_item WHERE quotation_id = OLD.id) THEN
  RAISE EXCEPTION 'Không đổi tour khi báo giá đã có dòng'; END IF;
 -- Đổi số khách trả tiền → tự tính lại giá/khách.
 IF NEW.paying_guest_count IS DISTINCT FROM OLD.paying_guest_count THEN
  NEW.price_per_person := ROUND(NEW.total_amount / NEW.paying_guest_count, 2); END IF;
 IF NEW.status = 'SENT' AND OLD.sent_at IS NULL THEN
  IF NEW.sent_at IS NULL OR NEW.export_snapshot IS NULL THEN RAISE EXCEPTION 'Dùng send_quotation để gửi (lưu bản gửi khách)'; END IF;
  PERFORM bbk_travel.validate_quotation(OLD.id);
 END IF;
 RETURN NEW;
END $$;

-- Down Migration
SET LOCAL search_path = bbk_travel, public;

DROP FUNCTION IF EXISTS bbk_travel.mark_quotation_under_review(BIGINT, TEXT);

CREATE OR REPLACE FUNCTION bbk_travel.guard_quotation() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE retained BOOLEAN;
 lifecycle TEXT[] := ARRAY['status','sent_at','export_snapshot','confirmed_at','cancelled_at','cancel_reason',
   'archived_at','fulfilment_stage','completed_at'];
BEGIN
 IF TG_OP = 'INSERT' THEN
  IF NEW.valid_until < NEW.created_at::date THEN
   RAISE EXCEPTION 'Hạn báo giá % đã qua so với ngày tạo %', NEW.valid_until, NEW.created_at::date; END IF;
  IF NEW.status NOT IN ('DRAFT','READY') THEN RAISE EXCEPTION 'Báo giá mới phải ở trạng thái DRAFT/READY'; END IF;
  RETURN NEW;
 END IF;
 IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Không xoá báo giá: dùng deleted_at cho bản nháp, archived_at cho bản đã gửi'; END IF;

 retained := OLD.sent_at IS NOT NULL OR EXISTS (SELECT 1 FROM bbk_travel.cost_estimate WHERE quotation_id = OLD.id);
 IF retained AND ((to_jsonb(NEW) - lifecycle) IS DISTINCT FROM (to_jsonb(OLD) - lifecycle)) THEN
  RAISE EXCEPTION 'Báo giá đã gửi/có dự toán không được đổi giá: tạo phiên bản mới'; END IF;
 IF OLD.sent_at IS NOT NULL THEN
  IF NEW.sent_at IS DISTINCT FROM OLD.sent_at OR NEW.export_snapshot IS DISTINCT FROM OLD.export_snapshot THEN
   RAISE EXCEPTION 'Thời điểm gửi và bản gửi khách không được sửa'; END IF;
  IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
     (OLD.status = 'SENT' AND NEW.status IN ('CONFIRMED','CANCELLED','ARCHIVED'))
     OR (OLD.status = 'CONFIRMED' AND NEW.status = 'CANCELLED' AND OLD.fulfilment_stage IS DISTINCT FROM 'DONE')
     OR (OLD.status IN ('CONFIRMED','CANCELLED') AND NEW.status = 'ARCHIVED')) THEN
   RAISE EXCEPTION 'Chuyển trạng thái không hợp lệ: % → %', OLD.status, NEW.status; END IF;
 ELSIF NEW.status IN ('CONFIRMED','CANCELLED','ARCHIVED') THEN
  RAISE EXCEPTION 'Báo giá chưa gửi: dùng send_quotation trước khi xác nhận/huỷ/lưu trữ';
 END IF;
 IF NEW.deleted_at IS NOT NULL AND (OLD.status NOT IN ('DRAFT','READY') OR retained) THEN
  RAISE EXCEPTION 'Chỉ xoá mềm được bản nháp chưa gửi, chưa có dự toán'; END IF;
 IF NEW.tour_id IS DISTINCT FROM OLD.tour_id AND EXISTS (SELECT 1 FROM bbk_travel.quotation_item WHERE quotation_id = OLD.id) THEN
  RAISE EXCEPTION 'Không đổi tour khi báo giá đã có dòng'; END IF;
 IF NEW.paying_guest_count IS DISTINCT FROM OLD.paying_guest_count THEN
  NEW.price_per_person := ROUND(NEW.total_amount / NEW.paying_guest_count, 2); END IF;
 IF NEW.status = 'SENT' AND OLD.sent_at IS NULL THEN
  IF NEW.sent_at IS NULL OR NEW.export_snapshot IS NULL THEN RAISE EXCEPTION 'Dùng send_quotation để gửi (lưu bản gửi khách)'; END IF;
  PERFORM bbk_travel.validate_quotation(OLD.id);
 END IF;
 RETURN NEW;
END $$;

ALTER TABLE bbk_travel.quotation
  DROP CONSTRAINT IF EXISTS quotation_status_reason_check,
  DROP CONSTRAINT IF EXISTS quotation_status_check,
  ADD CONSTRAINT quotation_status_check
    CHECK (status IN ('DRAFT','READY','SENT','CONFIRMED','CANCELLED','ARCHIVED')),
  DROP COLUMN IF EXISTS status_reason;
