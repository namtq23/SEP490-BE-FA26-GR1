-- Up Migration
-- (Đổi số 0031 → 0036 vì trùng 0031_quotation_feedback; chạy lại an toàn, xem RERUNNABLE_RENAMED trong scripts/db-migrate.mjs.)
-- Một vài DB dev còn sót hàm bbk_travel.confirm_quotation(bigint, text) từ thử nghiệm cũ (ghi
-- status_reason khi xác nhận) song song với confirm_quotation(bigint) hiện hành (migration 0030,
-- đổi sang set fulfilment_stage). Hai hàm trùng tên nhưng tham số thứ 2 có DEFAULT nên Postgres
-- không phân biệt được khi gọi với 1 đối số → "function ... is not unique", xác nhận báo giá lỗi.
-- Code hiện tại luôn gọi confirm_quotation(id) 1 đối số và không dùng bản 2 đối số nữa → xoá bản thừa.
SET LOCAL search_path = bbk_travel, public;

DROP FUNCTION IF EXISTS bbk_travel.confirm_quotation(BIGINT, TEXT);

-- Báo giá đã ở trạng thái Đã xác nhận trước khi có cột fulfilment_stage (migration 0030) không được
-- gán giá trị hồi tố — lấp lại bước đầu "Đã xác nhận" để các báo giá đó cũng có vòng vận hành.
UPDATE bbk_travel.quotation
SET fulfilment_stage = 'CONFIRMED'
WHERE status = 'CONFIRMED' AND fulfilment_stage IS NULL;

-- Down Migration
SET LOCAL search_path = bbk_travel, public;

CREATE OR REPLACE FUNCTION bbk_travel.confirm_quotation(p_id BIGINT, p_reason TEXT DEFAULT NULL::TEXT)
RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
 UPDATE bbk_travel.quotation
 SET status = 'CONFIRMED', confirmed_at = clock_timestamp(),
     status_reason = NULLIF(btrim(COALESCE(p_reason, '')), '')
 WHERE id = p_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Không tìm thấy báo giá %', p_id; END IF;
END $$;
