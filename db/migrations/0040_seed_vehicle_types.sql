-- 0040_seed_vehicle_types.sql
SET LOCAL search_path = bbk_travel, public;

INSERT INTO vehicle_type (name, seat_capacity)
VALUES
  ('Xe 4 chỗ', 4),
  ('Xe 7 chỗ', 7),
  ('Xe 16 chỗ', 16),
  ('Xe 29 chỗ', 29),
  ('Xe 35 chỗ', 35),
  ('Xe 45 chỗ', 45)
ON CONFLICT (name) DO NOTHING;
