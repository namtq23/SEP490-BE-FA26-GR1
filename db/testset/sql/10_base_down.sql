-- Gỡ danh mục nền của testset. Chạy SAU các file _down của bộ 20+ (chúng dùng mùa/phân khúc này).
-- Mùa/phân khúc còn bị dữ liệu khác tham chiếu thì giữ lại và báo NOTICE.
BEGIN;
SET LOCAL search_path = bbk_travel, public;

DO $$
DECLARE n INT;
BEGIN
  DELETE FROM season s
   WHERE s.code IN ('TS-CUOI-26','TS-THAP-27','TS-TET-27','TS-HE-27','TS-THU-27')
     AND NOT EXISTS (SELECT 1 FROM price_sheet p WHERE p.season_id = s.id)
     AND NOT EXISTS (SELECT 1 FROM service_price p WHERE p.season_id = s.id)
     AND NOT EXISTS (SELECT 1 FROM price_sheet_approval_history h WHERE h.source_season_id = s.id);
  SELECT count(*) INTO n FROM season WHERE code LIKE 'TS-%';
  IF n > 0 THEN RAISE NOTICE 'Giữ % mùa TS-* vì còn bảng giá tham chiếu', n; END IF;

  DELETE FROM market_segment m
   WHERE m.code IN ('TW','CN','HKMO')
     AND NOT EXISTS (SELECT 1 FROM price_sheet_cell c WHERE c.market_segment_id = m.id)
     AND NOT EXISTS (SELECT 1 FROM service_price p WHERE p.market_segment_id = m.id)
     AND NOT EXISTS (SELECT 1 FROM quotation q WHERE q.market_segment_id = m.id)
     AND NOT EXISTS (SELECT 1 FROM tour_request t WHERE t.market_segment_id = m.id);
END $$;

COMMIT;
