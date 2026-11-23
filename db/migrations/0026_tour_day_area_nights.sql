-- Up Migration
-- UC-T04: khu vực và số đêm nghỉ lại của từng ngày trong tour.
--  * administrative_area_id: khu vực (tỉnh/thành) của ngày, dùng lọc sẵn Kho giá khi thêm dịch vụ và in "Nghỉ đêm tại …".
--  * nights: số đêm nghỉ lại cuối ngày (0 = không nghỉ đêm, vd ngày cuối); khách sạn nhiều đêm vẫn ghi ở "số lần" của dòng.
-- Nullable / có DEFAULT nên tour cũ vẫn hợp lệ.
ALTER TABLE bbk_travel.tour_day
  ADD COLUMN IF NOT EXISTS administrative_area_id BIGINT REFERENCES bbk_travel.administrative_area(id),
  ADD COLUMN IF NOT EXISTS nights SMALLINT NOT NULL DEFAULT 0 CONSTRAINT tour_day_nights_range CHECK (nights BETWEEN 0 AND 60);
CREATE INDEX IF NOT EXISTS idx_tour_day_area ON bbk_travel.tour_day(administrative_area_id);

-- Down Migration
DROP INDEX IF EXISTS bbk_travel.idx_tour_day_area;
ALTER TABLE bbk_travel.tour_day
  DROP CONSTRAINT IF EXISTS tour_day_nights_range,
  DROP COLUMN IF EXISTS nights,
  DROP COLUMN IF EXISTS administrative_area_id;
