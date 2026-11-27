-- Tỷ giá VND/USD mẫu cho môi trường dev / e2e (production: Tổng quản tự nhập ở Cấu hình › Tỷ giá).
-- Chỉ thêm khi bảng còn trống để không đè kỳ đã cấu hình. Chạy lại an toàn.
INSERT INTO bbk_travel.exchange_rate_period (rate, valid_from, valid_to, note, updated_by)
SELECT 25400, DATE '2020-01-01', DATE '2030-12-31', 'Tỷ giá mẫu (dev)', u.id
FROM bbk_travel.app_user u
WHERE u.email = 'admin@bbk.local'
  AND NOT EXISTS (SELECT 1 FROM bbk_travel.exchange_rate_period);
