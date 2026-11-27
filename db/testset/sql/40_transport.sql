-- TESTSET 40 — Bộ 3: Xe (TS-XE-01..05). Dữ liệu HƯ CẤU. Nhân viên NV-XV, người duyệt QL-XV.
-- Bảng giá VND/chuyến × 3 phân khúc, có giá km phát sinh. Mỗi tuyến ứng với MỘT cỡ xe (ô giá gắn vehicle_type),
-- vì một bảng giá chỉ có một ô cho mỗi tuyến × phân khúc — nên "Đón sân bay – xe 16 chỗ" và "– xe 29 chỗ" là 2 tuyến.
-- Cần 10_base.sql + _helpers.sql (scripts/db-testset.mjs tự nạp). Gỡ: 40_transport_down.sql. PDF: docs/transport/<mã>/.
BEGIN;
SET LOCAL search_path = bbk_travel, public;
SELECT pg_advisory_xact_lock(20261127, 40);

-- Tuyến + cỡ xe: tên tuyến tự thêm " – xe N chỗ"; giá gốc/chuyến và giá km phát sinh.
CREATE OR REPLACE FUNCTION pg_temp.ts_route(
  p_supplier BIGINT, p_name TEXT, p_en TEXT, p_zh TEXT, p_from TEXT, p_to TEXT, p_km NUMERIC, p_hours NUMERIC,
  p_seats INT, p_base NUMERIC, p_extra_km NUMERIC
) RETURNS VOID LANGUAGE plpgsql AS $f$
DECLARE r BIGINT; vt BIGINT;
BEGIN
  SELECT id INTO vt FROM bbk_travel.vehicle_type WHERE seat_capacity = p_seats ORDER BY id LIMIT 1;
  IF vt IS NULL THEN RAISE EXCEPTION 'Không có loại xe % chỗ', p_seats; END IF;
  INSERT INTO bbk_travel.vehicle_route (supplier_id, name, name_en, name_zh, origin, destination, distance_km, standard_hours)
  VALUES (p_supplier, p_name || ' – xe ' || p_seats || ' chỗ', p_en || ' – ' || p_seats || ' seats',
          p_zh || '（' || p_seats || '座）', p_from, p_to, p_km, p_hours)
  RETURNING id INTO r;
  INSERT INTO ts_item_base (service_type, item_id, base, vehicle_type_id, extra_km) VALUES ('vehicle', r, p_base, vt, p_extra_km);
END $f$;

CREATE OR REPLACE FUNCTION pg_temp.dx(p TEXT) RETURNS TEXT LANGUAGE sql AS $f$ SELECT pg_temp.ts_doc('transport', p) $f$;

DO $$
DECLARE n INT; s BIGINT; c BIGINT; s1 BIGINT; s2 BIGINT;
BEGIN
  SELECT count(*) INTO n FROM supplier WHERE code LIKE 'TS-XE-%';
  IF n = 5 THEN RAISE NOTICE 'Bộ 3 Xe (TS-XE-*) đã có — bỏ qua'; RETURN; END IF;
  IF n > 0 THEN RAISE EXCEPTION 'TS-XE-* đang có % / 5 NCC (dở dang) — chạy 40_transport_down.sql trước', n; END IF;
  IF to_regproc('pg_temp.ts_sheet') IS NULL THEN RAISE EXCEPTION 'Chưa nạp _helpers.sql — chạy qua node scripts/db-testset.mjs'; END IF;
  IF (SELECT count(*) FROM season WHERE code LIKE 'TS-%') < 5 THEN RAISE EXCEPTION 'Thiếu mùa testset — chạy 10_base.sql trước'; END IF;
  IF pg_temp.ts_uid('NV-XV') IS NULL OR pg_temp.ts_uid('QL-XV') IS NULL THEN RAISE EXCEPTION 'Thiếu tài khoản dev NV-XV / QL-XV'; END IF;
  PERFORM pg_temp.ts_as('NV-XV');

  ---------------------------------------------------------------- TS-XE-01 Sông Hàn (Đà Nẵng, miền Trung)
  s := pg_temp.ts_supplier('TS-XE-01', 'TRANSPORT', 'Công ty TNHH Xe du lịch Sông Hàn', 'Song Han Tourist Transport Co., Ltd',
       '汉江旅游客运有限公司', 'DA-NANG', '45 Ngô Quyền, phường An Hải, TP. Đà Nẵng', '0499993001', 'ACTIVE',
       'Phạm Văn Toàn', 'Điều hành xe', '0905 400 001', 'dieuxe@songhan.example.com', 'CENTRAL');
  PERFORM pg_temp.ts_route(s, 'Đón/tiễn sân bay Đà Nẵng', 'Da Nang airport transfer', '岘港机场接送', 'Sân bay Đà Nẵng', 'Trung tâm Đà Nẵng', 10, 1, 16, 900000, 12000);
  PERFORM pg_temp.ts_route(s, 'Đón/tiễn sân bay Đà Nẵng', 'Da Nang airport transfer', '岘港机场接送', 'Sân bay Đà Nẵng', 'Trung tâm Đà Nẵng', 10, 1, 29, 1300000, 18000);
  PERFORM pg_temp.ts_route(s, 'Đón/tiễn sân bay Đà Nẵng', 'Da Nang airport transfer', '岘港机场接送', 'Sân bay Đà Nẵng', 'Trung tâm Đà Nẵng', 10, 1, 45, 1800000, 25000);
  PERFORM pg_temp.ts_route(s, 'Đà Nẵng – Hội An trọn ngày', 'Da Nang – Hoi An full day', '岘港-会安一日', 'Đà Nẵng', 'Hội An', 60, 8, 29, 2800000, 18000);
  PERFORM pg_temp.ts_route(s, 'Đà Nẵng – Hội An trọn ngày', 'Da Nang – Hoi An full day', '岘港-会安一日', 'Đà Nẵng', 'Hội An', 60, 8, 45, 3600000, 25000);
  PERFORM pg_temp.ts_route(s, 'Đà Nẵng – Đỉnh Mây khứ hồi', 'Da Nang – Dinh May return', '岘港-云顶往返', 'Đà Nẵng', 'Khu du lịch Đỉnh Mây', 70, 9, 29, 1900000, 18000);
  c := pg_temp.ts_contract('TS-XE-01', 'HD-TS-XE-01-2027', 'ANNUAL', '2027-01-01', '2027-12-31',
       pg_temp.dx('TS-XE-01/HD-TS-XE-01-2027.pdf'), FALSE, 'Hợp đồng vận chuyển năm 2027', 'NV-XV');
  s1 := pg_temp.ts_sheet(c, 'TS-THAP-27', 1, NULL, NULL, 1.00, NULL, NULL, pg_temp.dx('TS-XE-01/BG-TS-XE-01-THAP27-v1.pdf'), '2026-10-06 09:00+07', 'NV-XV');
  PERFORM pg_temp.ts_submit(s1, '2026-10-06 14:00+07', 'NV-XV');
  PERFORM pg_temp.ts_approve(s1, '2026-10-07 09:00+07', 'QL-XV');
  s1 := pg_temp.ts_sheet(c, 'TS-HE-27', 1, NULL, NULL, 1.10, NULL, NULL, pg_temp.dx('TS-XE-01/BG-TS-XE-01-HE27-v1.pdf'), '2026-10-06 09:30+07', 'NV-XV');
  PERFORM pg_temp.ts_submit(s1, '2026-10-06 14:05+07', 'NV-XV');
  PERFORM pg_temp.ts_approve(s1, '2026-10-07 09:10+07', 'QL-XV');

  ---------------------------------------------------------------- TS-XE-02 Hồng Hà (Hà Nội, miền Bắc)
  s := pg_temp.ts_supplier('TS-XE-02', 'TRANSPORT', 'Công ty CP Vận tải Hồng Hà', 'Hong Ha Transport JSC', '红河运输股份公司',
       'HA-NOI', '120 Giải Phóng, phường Bạch Mai, TP. Hà Nội', '0199993002', 'ACTIVE',
       'Nguyễn Đức Mạnh', 'Trưởng phòng điều vận', '0983 400 002', 'dieuvan@hongha.example.com', 'NORTH');
  PERFORM pg_temp.ts_route(s, 'Đón/tiễn sân bay Nội Bài', 'Noi Bai airport transfer', '内排机场接送', 'Sân bay Nội Bài', 'Phố cổ Hà Nội', 30, 1.5, 16, 850000, 12000);
  PERFORM pg_temp.ts_route(s, 'Đón/tiễn sân bay Nội Bài', 'Noi Bai airport transfer', '内排机场接送', 'Sân bay Nội Bài', 'Phố cổ Hà Nội', 30, 1.5, 29, 1250000, 18000);
  PERFORM pg_temp.ts_route(s, 'Hà Nội – Hạ Long một chiều', 'Hanoi – Ha Long one way', '河内-下龙单程', 'Hà Nội', 'Hạ Long', 160, 3, 29, 3200000, 18000);
  PERFORM pg_temp.ts_route(s, 'Hà Nội – Hạ Long một chiều', 'Hanoi – Ha Long one way', '河内-下龙单程', 'Hà Nội', 'Hạ Long', 160, 3, 45, 4200000, 25000);
  PERFORM pg_temp.ts_route(s, 'City tour Hà Nội trọn ngày', 'Hanoi city tour full day', '河内市区一日游', 'Hà Nội', 'Hà Nội', 40, 8, 29, 2600000, 18000);
  c := pg_temp.ts_contract('TS-XE-02', 'HD-TS-XE-02-2027', 'ANNUAL', '2027-01-01', '2027-12-31',
       pg_temp.dx('TS-XE-02/HD-TS-XE-02-2027.pdf'), FALSE, 'Hợp đồng vận chuyển năm 2027', 'NV-XV');
  s1 := pg_temp.ts_sheet(c, 'TS-THAP-27', 1, NULL, NULL, 1.00, NULL, NULL, pg_temp.dx('TS-XE-02/BG-TS-XE-02-THAP27-v1.pdf'), '2026-10-09 09:00+07', 'NV-XV');
  PERFORM pg_temp.ts_submit(s1, '2026-10-09 14:00+07', 'NV-XV');
  PERFORM pg_temp.ts_approve(s1, '2026-10-10 09:00+07', 'QL-XV');
  s1 := pg_temp.ts_sheet(c, 'TS-HE-27', 1, NULL, NULL, 1.12, NULL, NULL, pg_temp.dx('TS-XE-02/BG-TS-XE-02-HE27-v1.pdf'), '2026-11-23 09:00+07', 'NV-XV');
  PERFORM pg_temp.ts_submit(s1, '2026-11-24 09:00+07', 'NV-XV');                       -- PENDING

  ---------------------------------------------------------------- TS-XE-03 Biển Xanh (Khánh Hòa, miền Trung, HĐ 10/2026–09/2027)
  s := pg_temp.ts_supplier('TS-XE-03', 'TRANSPORT', 'Công ty TNHH Vận chuyển Biển Xanh', 'Blue Sea Transport Co., Ltd', '蓝海运输有限公司',
       'KHANH-HOA', '22 Đường 23/10, phường Nha Trang, tỉnh Khánh Hòa', '4299993003', 'ACTIVE',
       'Trần Quốc Việt', 'Điều hành', '0935 400 003', 'xe@bienxanh.example.com', 'CENTRAL');
  PERFORM pg_temp.ts_route(s, 'Đón/tiễn sân bay Cam Ranh', 'Cam Ranh airport transfer', '金兰机场接送', 'Sân bay Cam Ranh', 'Trung tâm Nha Trang', 35, 1, 16, 900000, 12000);
  PERFORM pg_temp.ts_route(s, 'Đón/tiễn sân bay Cam Ranh', 'Cam Ranh airport transfer', '金兰机场接送', 'Sân bay Cam Ranh', 'Trung tâm Nha Trang', 35, 1, 29, 1400000, 18000);
  PERFORM pg_temp.ts_route(s, 'City tour Nha Trang', 'Nha Trang city tour', '芽庄市区游', 'Nha Trang', 'Nha Trang', 30, 6, 29, 2500000, 18000);
  c := pg_temp.ts_contract('TS-XE-03', 'HD-TS-XE-03-2627', 'ANNUAL', '2026-10-01', '2027-09-30',
       pg_temp.dx('TS-XE-03/HD-TS-XE-03-2627.pdf'), FALSE, 'Hợp đồng vận chuyển 10/2026 – 09/2027', 'NV-XV');
  s1 := pg_temp.ts_sheet(c, 'TS-CUOI-26', 1, NULL, NULL, 1.00, NULL, NULL, pg_temp.dx('TS-XE-03/BG-TS-XE-03-CUOI26-v1.pdf'), '2026-09-25 09:00+07', 'NV-XV');
  PERFORM pg_temp.ts_submit(s1, '2026-09-25 14:00+07', 'NV-XV');
  PERFORM pg_temp.ts_approve(s1, '2026-09-26 09:00+07', 'QL-XV');
  s1 := pg_temp.ts_sheet(c, 'TS-THAP-27', 1, NULL, NULL, 1.00, NULL, NULL, pg_temp.dx('TS-XE-03/BG-TS-XE-03-THAP27-v1.pdf'), '2026-10-20 09:00+07', 'NV-XV');
  PERFORM pg_temp.ts_submit(s1, '2026-10-20 14:00+07', 'NV-XV');
  PERFORM pg_temp.ts_approve(s1, '2026-10-21 09:00+07', 'QL-XV');
  s2 := pg_temp.ts_sheet(c, 'TS-THAP-27', 2, s1, NULL, 1.06, NULL, NULL, pg_temp.dx('TS-XE-03/BG-TS-XE-03-THAP27-v2.pdf'), '2026-11-25 09:00+07', 'NV-XV');
  PERFORM pg_temp.ts_submit(s2, '2026-11-25 15:00+07', 'NV-XV');                       -- v2 PENDING (xăng tăng 6%)

  ---------------------------------------------------------------- TS-XE-04 Đảo Ngọc (An Giang – Phú Quốc, miền Nam, đang đàm phán)
  s := pg_temp.ts_supplier('TS-XE-04', 'TRANSPORT', 'Công ty TNHH Lữ hành Đảo Ngọc', 'Pearl Island Travel Co., Ltd', '珍珠岛旅行有限公司',
       'AN-GIANG', '15 Trần Hưng Đạo, đặc khu Phú Quốc, tỉnh An Giang', '1799993004', 'ACTIVE',
       'Lâm Chí Thanh', 'Giám đốc', '0939 400 004', 'xe@daongoc.example.com', 'SOUTH');
  PERFORM pg_temp.ts_route(s, 'Đón/tiễn sân bay Phú Quốc', 'Phu Quoc airport transfer', '富国机场接送', 'Sân bay Phú Quốc', 'Bãi Trường', 15, 1, 16, 800000, 12000);
  PERFORM pg_temp.ts_route(s, 'Tour Nam đảo Phú Quốc', 'South Phu Quoc tour', '富国南岛游', 'Bãi Trường', 'Nam đảo', 60, 8, 29, 2900000, 18000);
  c := pg_temp.ts_contract('TS-XE-04', 'HD-TS-XE-04-2027', 'ANNUAL', '2027-01-01', '2027-12-31',
       pg_temp.dx('TS-XE-04/HD-TS-XE-04-2027-du-thao.pdf'), TRUE, 'Đang đàm phán giá tour Nam đảo', 'NV-XV');
  PERFORM pg_temp.ts_sheet(c, 'TS-THAP-27', 1, NULL, NULL, 1.00, NULL, NULL, pg_temp.dx('TS-XE-04/BG-TS-XE-04-THAP27-v1.pdf'), '2026-11-26 09:00+07', 'NV-XV'); -- DRAFT

  ---------------------------------------------------------------- TS-XE-05 Hạ Long Limousine (Quảng Ninh, ngừng hợp tác)
  s := pg_temp.ts_supplier('TS-XE-05', 'TRANSPORT', 'Công ty TNHH Hạ Long Limousine', 'Ha Long Limousine Co., Ltd', '下龙豪华客运有限公司',
       'QUANG-NINH', '8 Hạ Long, phường Bãi Cháy, tỉnh Quảng Ninh', '5799993005', 'INACTIVE',
       'Bùi Văn Kiên', 'Quản lý', '0912 400 005', 'info@hllimo.example.com', 'NORTH');
  PERFORM pg_temp.ts_route(s, 'Bãi Cháy – Tuần Châu', 'Bai Chay – Tuan Chau', '白斋-巡州', 'Bãi Cháy', 'Cảng Tuần Châu', 12, 1, 16, 700000, 12000);
  c := pg_temp.ts_contract('TS-XE-05', 'HD-TS-XE-05-2026', 'ANNUAL', '2026-01-01', '2026-12-31',
       pg_temp.dx('TS-XE-05/HD-TS-XE-05-2026.pdf'), FALSE, 'NCC ngừng hợp tác từ 2027', 'NV-XV');
  s1 := pg_temp.ts_sheet(c, 'TS-CUOI-26', 1, NULL, NULL, 1.00, NULL, NULL, pg_temp.dx('TS-XE-05/BG-TS-XE-05-CUOI26-v1.pdf'), '2026-09-18 09:00+07', 'NV-XV');
  PERFORM pg_temp.ts_submit(s1, '2026-09-18 14:00+07', 'NV-XV');
  PERFORM pg_temp.ts_approve(s1, '2026-09-19 09:00+07', 'QL-XV');
END $$;

COMMIT;
