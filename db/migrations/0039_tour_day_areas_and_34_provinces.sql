-- 0039_tour_day_areas_and_34_provinces.sql
SET LOCAL search_path = bbk_travel, public;

-- Support multiple administrative areas per tour_day
CREATE TABLE IF NOT EXISTS tour_day_area (
  tour_day_id BIGINT NOT NULL REFERENCES tour_day(id) ON DELETE CASCADE,
  administrative_area_id BIGINT NOT NULL REFERENCES administrative_area(id) ON DELETE CASCADE,
  PRIMARY KEY (tour_day_id, administrative_area_id)
);

-- Backfill existing single area into tour_day_area
INSERT INTO tour_day_area (tour_day_id, administrative_area_id)
SELECT id, administrative_area_id
FROM tour_day
WHERE administrative_area_id IS NOT NULL
ON CONFLICT DO NOTHING;
