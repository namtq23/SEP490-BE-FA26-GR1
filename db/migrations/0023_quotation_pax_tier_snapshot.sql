-- Up Migration
-- UC-Q02: chốt bảng giá theo bậc khách vào bản gửi khách.
-- Tầng service tính bảng bằng engine giá rồi truyền vào; DB chỉ lưu vào export_snapshot.
-- Giữ nguyên pax_tiers (khoảng khách); bảng giá nằm ở khóa pax_tier_prices.

DROP FUNCTION IF EXISTS bbk_travel.send_quotation(BIGINT);
DROP FUNCTION IF EXISTS bbk_travel.send_quotation(BIGINT, JSONB);

CREATE FUNCTION bbk_travel.send_quotation(p_id BIGINT, p_pax_tier_prices JSONB DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE q bbk_travel.quotation%ROWTYPE;
BEGIN
 SELECT * INTO STRICT q FROM bbk_travel.quotation WHERE id = p_id FOR UPDATE;
 IF q.sent_at IS NOT NULL THEN RAISE EXCEPTION 'Báo giá đã gửi'; END IF;
 PERFORM bbk_travel.validate_quotation(p_id);
 UPDATE bbk_travel.quotation SET
  export_snapshot = bbk_travel.snapshot_quotation(p_id)
   || CASE WHEN p_pax_tier_prices IS NULL THEN '{}'::jsonb
           ELSE jsonb_build_object('pax_tier_prices', p_pax_tier_prices) END,
  status = 'SENT', sent_at = clock_timestamp()
 WHERE id = p_id;
END $$;

-- Down Migration
DROP FUNCTION IF EXISTS bbk_travel.send_quotation(BIGINT);
DROP FUNCTION IF EXISTS bbk_travel.send_quotation(BIGINT, JSONB);

CREATE FUNCTION bbk_travel.send_quotation(p_id BIGINT) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE q bbk_travel.quotation%ROWTYPE;
BEGIN
 SELECT * INTO STRICT q FROM bbk_travel.quotation WHERE id = p_id FOR UPDATE;
 IF q.sent_at IS NOT NULL THEN RAISE EXCEPTION 'Báo giá đã gửi'; END IF;
 PERFORM bbk_travel.validate_quotation(p_id);
 UPDATE bbk_travel.quotation SET export_snapshot = bbk_travel.snapshot_quotation(p_id),
  status = 'SENT', sent_at = clock_timestamp() WHERE id = p_id;
END $$;
