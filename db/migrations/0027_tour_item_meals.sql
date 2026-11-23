-- Up Migration
-- UC-T03: bữa ăn có cấu trúc cho dịch vụ trong ngày của tour.
-- meals = các bữa mà dịch vụ này đảm nhận: 'B' (sáng), 'L' (trưa), 'D' (tối).
--  * Nhà hàng/suất ăn (DINING): bất kỳ bữa nào.
--  * Khách sạn (ACCOMMODATION): chỉ 'B' = "ăn sáng gồm trong giá phòng".
--  * Loại khác hoặc yêu cầu chưa phân loại: không có bữa.
ALTER TABLE bbk_travel.tour_item
  ADD COLUMN IF NOT EXISTS meals TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE bbk_travel.tour_item DROP CONSTRAINT IF EXISTS tour_item_meals_check;
ALTER TABLE bbk_travel.tour_item ADD CONSTRAINT tour_item_meals_check CHECK (
  meals <@ ARRAY['B','L','D']::TEXT[]
  AND (cardinality(meals) = 0
       OR service_category = 'DINING'
       OR (service_category = 'ACCOMMODATION' AND meals <@ ARRAY['B']::TEXT[])));

-- Down Migration
ALTER TABLE bbk_travel.tour_item DROP CONSTRAINT IF EXISTS tour_item_meals_check;
ALTER TABLE bbk_travel.tour_item DROP COLUMN IF EXISTS meals;
