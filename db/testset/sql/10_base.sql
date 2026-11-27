-- TESTSET 10 — Danh mục nền: mùa giá và phân khúc thị trường. Dữ liệu HƯ CẤU.
-- Chạy lại an toàn (ON CONFLICT DO NOTHING). Gỡ: 10_base_down.sql.
BEGIN;
SET LOCAL search_path = bbk_travel, public;
SELECT set_config('app.user_id', (SELECT id::text FROM app_user WHERE employee_code = 'QT-ADMIN'), true);

INSERT INTO season (code, name, start_date, end_date, season_type, priority, default_surcharge_pct) VALUES
  ('TS-CUOI-26', 'Cuối năm 2026',          '2026-10-01', '2026-12-31', 'SHOULDER', 5,  0),
  ('TS-THAP-27', 'Thấp điểm 2027',         '2027-01-01', '2027-04-30', 'OFF_PEAK', 5,  0),
  ('TS-TET-27',  'Tết Nguyên đán 2027',    '2027-02-01', '2027-02-14', 'HOLIDAY',  9, 20),
  ('TS-HE-27',   'Cao điểm hè 2027',       '2027-05-01', '2027-08-31', 'PEAK',     7, 10),
  ('TS-THU-27',  'Thu – Đông 2027',        '2027-09-01', '2027-12-31', 'SHOULDER', 5,  0)
ON CONFLICT (code) DO NOTHING;

INSERT INTO market_segment (code, name, description, markup_min, markup_max, countries, sort_order) VALUES
  ('TW',   'Đài Loan',          'Khách đoàn Đài Loan qua agent – thị trường chính', 10, 18, '{TW}',    1),
  ('CN',   'Trung Quốc',        'Khách đoàn Trung Quốc đại lục',                     8, 15, '{CN}',    2),
  ('HKMO', 'Hồng Kông – Macao', 'Khách đoàn Hồng Kông và Macao',                     12, 20, '{HK,MO}', 3)
ON CONFLICT (code) DO NOTHING;

COMMIT;
