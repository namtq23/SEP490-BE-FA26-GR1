-- Gỡ Bộ 2 Nhà hàng + Cảnh điểm: mọi NCC TS-NH-% và TS-CD-% cùng hợp đồng, bảng giá, giá, tour_item gắn với chúng
-- (kể cả dữ liệu team tạo thêm trên UI). Dừng nếu còn báo giá dùng — gỡ báo giá trước.
-- Hàm pg_temp.ts_purge nằm trong _helpers.sql (scripts/db-testset.mjs tự nạp).
BEGIN;
SET LOCAL search_path = bbk_travel, public;
SELECT pg_advisory_xact_lock(20261127, 30);
SELECT pg_temp.ts_purge('TS-NH-%');
SELECT pg_temp.ts_purge('TS-CD-%');
COMMIT;
