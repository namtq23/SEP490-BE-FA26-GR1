-- Gỡ tour mẫu Phú Quốc của 09_seed_tour_phu_quoc.sql (chỉ khi chưa có báo giá/đoàn dùng nó).
SET search_path = bbk_travel;

DO $$
DECLARE tid BIGINT;
BEGIN
  SELECT id INTO tid FROM tour WHERE name = 'Phải lòng Phú Quốc 5N4Đ – đoàn Thâm Quyến';
  IF tid IS NULL THEN RAISE NOTICE 'Không có tour Phú Quốc demo.'; RETURN; END IF;
  DELETE FROM tour_item WHERE tour_day_id IN (SELECT id FROM tour_day WHERE tour_id = tid);
  DELETE FROM tour_day WHERE tour_id = tid;
  DELETE FROM quotation_draft WHERE tour_id = tid;
  DELETE FROM tour WHERE id = tid;
END $$;
