-- Tour mẫu "Phải lòng Phú Quốc 5N4Đ" cho kịch bản demo (brochure đoàn Thâm Quyến qua Hồng Kông).
-- Cần nạp 08_seed_phu_quoc.sql trước: mọi dịch vụ gắn với NCC DEMO-PQ-*.
-- Người tạo SALE-01, trạng thái Hoàn tất (mọi seller thấy). Chạy lại an toàn: tour đã có thì bỏ qua.
-- Nghỉ Wyndham Grand mỗi đêm ngày 1–4 (đổi sang Sonaga/Sonasea khi lập báo giá trong demo).
SET search_path = bbk_travel;

DO $$
DECLARE
  tour_name CONSTANT text := 'Phải lòng Phú Quốc 5N4Đ – đoàn Thâm Quyến';
  sale BIGINT; area BIGINT; xe29 BIGINT;
  room_wyn BIGINT; menu_bun BIGINT; menu_buffet BIGINT; menu_viet BIGINT; ve_ht BIGINT;
  r_sanbay BIGINT; r_namdao BIGINT; r_duongdong BIGINT;
  tid BIGINT; d BIGINT;
BEGIN
  IF EXISTS (SELECT 1 FROM tour WHERE name = tour_name) THEN
    RAISE NOTICE 'Tour "%" đã có, bỏ qua.', tour_name; RETURN;
  END IF;

  SELECT id INTO sale FROM app_user WHERE employee_code = 'SALE-01';
  SELECT id INTO area FROM administrative_area WHERE code = 'AN-GIANG';
  SELECT id INTO xe29 FROM vehicle_type WHERE name = 'Xe 29 chỗ';
  SELECT rt.id INTO room_wyn FROM room_type rt JOIN hotel h ON h.id = rt.hotel_id
    JOIN supplier s ON s.id = h.supplier_id WHERE s.code = 'DEMO-PQ-KS-01' AND rt.name = 'Deluxe';
  SELECT mp.id INTO menu_bun FROM menu_package mp JOIN restaurant r ON r.id = mp.restaurant_id
    JOIN supplier s ON s.id = r.supplier_id WHERE s.code = 'DEMO-PQ-NH-03' AND mp.name = 'Set tối bún đặc sản';
  SELECT mp.id INTO menu_buffet FROM menu_package mp JOIN restaurant r ON r.id = mp.restaurant_id
    JOIN supplier s ON s.id = r.supplier_id WHERE s.code = 'DEMO-PQ-NH-01' AND mp.name = 'Buffet trưa Hòn Thơm';
  SELECT mp.id INTO menu_viet FROM menu_package mp JOIN restaurant r ON r.id = mp.restaurant_id
    JOIN supplier s ON s.id = r.supplier_id WHERE s.code = 'DEMO-PQ-NH-02' AND mp.name = 'Set trưa món Việt';
  SELECT tt.id INTO ve_ht FROM ticket_type tt JOIN attraction a ON a.id = tt.attraction_id
    JOIN supplier s ON s.id = a.supplier_id
    WHERE s.code = 'DEMO-PQ-CD-01' AND tt.name = 'Vé cáp treo + công viên nước – người lớn';
  SELECT vr.id INTO r_sanbay FROM vehicle_route vr JOIN supplier s ON s.id = vr.supplier_id
    WHERE s.code = 'DEMO-PQ-XE-01' AND vr.name = 'Đón/tiễn sân bay Phú Quốc';
  SELECT vr.id INTO r_namdao FROM vehicle_route vr JOIN supplier s ON s.id = vr.supplier_id
    WHERE s.code = 'DEMO-PQ-XE-01' AND vr.name LIKE 'Tham quan Nam đảo%';
  SELECT vr.id INTO r_duongdong FROM vehicle_route vr JOIN supplier s ON s.id = vr.supplier_id
    WHERE s.code = 'DEMO-PQ-XE-01' AND vr.name LIKE 'Tham quan Dương Đông%';

  IF num_nulls(sale, area, xe29, room_wyn, menu_bun, menu_buffet, menu_viet, ve_ht,
               r_sanbay, r_namdao, r_duongdong) > 0 THEN
    RAISE EXCEPTION 'Thiếu dữ liệu DEMO-PQ hoặc SALE-01 — nạp 08_seed_phu_quoc.sql trước.';
  END IF;

  PERFORM set_config('app.user_id', sale::text, true);

  INSERT INTO tour (created_by, code, name, duration_days, status, description)
  VALUES (sale, 'TMP-PQ-' || md5(random()::text), tour_name, 5, 'ACTIVE',
    'Đoàn khách Trung Quốc từ Thâm Quyến qua Hồng Kông, tối thiểu 10 khách. 4 đêm khách sạn 5 sao ven biển, '
    || 'Hòn Thơm – cáp treo vượt biển, Sunset Town – Cầu Hôn, Dinh Cậu – chùa Hộ Quốc – chợ đêm Dương Đông. '
    || 'Không bố trí điểm mua sắm. Bay tham khảo 9G501.')
  RETURNING id INTO tid;
  UPDATE tour SET code = 'TM-' || lpad(tid::text, 4, '0') WHERE id = tid;

  -- Ngày 1
  INSERT INTO tour_day (tour_id, day_number, title, description, administrative_area_id, nights)
  VALUES (tid, 1, 'Thâm Quyến – Hồng Kông – Phú Quốc',
    'Tập trung cửa khẩu Liên Đường (Thâm Quyến), trưởng đoàn đưa ra sân bay Hồng Kông. Bay 9G501 16:45–18:35. '
    || 'Xe đón sân bay Phú Quốc về khách sạn nhận phòng. Tối ăn bún đặc sản Phú Quốc. Sáng, trưa tự túc.',
    area, 1) RETURNING id INTO d;
  INSERT INTO tour_day_area VALUES (d, area);
  INSERT INTO tour_item (tour_day_id, item_order, description, service_category, vehicle_route_id, vehicle_type_id, menu_package_id, room_type_id, meals) VALUES
    (d, 1, 'Đón sân bay Phú Quốc', 'TRANSPORT', r_sanbay, xe29, NULL, NULL, '{}'),
    (d, 2, 'Ăn tối bún đặc sản Phú Quốc', 'DINING', NULL, NULL, menu_bun, NULL, '{D}'),
    (d, 3, 'Nghỉ đêm khách sạn 5 sao', 'ACCOMMODATION', NULL, NULL, NULL, room_wyn, '{B}');

  -- Ngày 2
  INSERT INTO tour_day (tour_id, day_number, title, description, administrative_area_id, nights)
  VALUES (tid, 2, 'Hòn Thơm – Sunset Town – Cầu Hôn',
    'Xe đưa đoàn đến Sun World Hòn Thơm (An Thới): cáp treo vượt biển 7.899 m, công viên nước. Trưa buffet Hòn Thơm. '
    || 'Chiều tham quan Thị trấn Địa Trung Hải và chụp ảnh Cầu Hôn. Tối tự túc tại thị trấn.',
    area, 1) RETURNING id INTO d;
  INSERT INTO tour_day_area VALUES (d, area);
  INSERT INTO tour_item (tour_day_id, item_order, description, service_category, vehicle_route_id, vehicle_type_id, ticket_type_id, menu_package_id, room_type_id, meals) VALUES
    (d, 1, 'Xe tham quan Nam đảo', 'TRANSPORT', r_namdao, xe29, NULL, NULL, NULL, '{}'),
    (d, 2, 'Vé cáp treo + công viên nước Hòn Thơm', 'ATTRACTION', NULL, NULL, ve_ht, NULL, NULL, '{}'),
    (d, 3, 'Ăn trưa buffet Hòn Thơm', 'DINING', NULL, NULL, NULL, menu_buffet, NULL, '{L}'),
    (d, 4, 'Nghỉ đêm khách sạn 5 sao', 'ACCOMMODATION', NULL, NULL, NULL, NULL, room_wyn, '{B}');

  -- Ngày 3
  INSERT INTO tour_day (tour_id, day_number, title, description, administrative_area_id, nights)
  VALUES (tid, 3, 'Dinh Cậu – chùa Hộ Quốc – chợ đêm Dương Đông',
    'Tham quan Dinh Cậu, chùa Hộ Quốc, nghỉ ngơi bãi cát trắng. Trưa món Việt. '
    || 'Tối tự do khám phá chợ đêm Dương Đông, tự túc bữa tối.',
    area, 1) RETURNING id INTO d;
  INSERT INTO tour_day_area VALUES (d, area);
  INSERT INTO tour_item (tour_day_id, item_order, description, service_category, vehicle_route_id, vehicle_type_id, menu_package_id, room_type_id, meals) VALUES
    (d, 1, 'Xe tham quan Dương Đông', 'TRANSPORT', r_duongdong, xe29, NULL, NULL, '{}'),
    (d, 2, 'Ăn trưa set món Việt', 'DINING', NULL, NULL, menu_viet, NULL, '{L}'),
    (d, 3, 'Nghỉ đêm khách sạn 5 sao', 'ACCOMMODATION', NULL, NULL, NULL, room_wyn, '{B}');

  -- Ngày 4
  INSERT INTO tour_day (tour_id, day_number, title, description, administrative_area_id, nights)
  VALUES (tid, 4, 'Tự do khám phá Phú Quốc',
    'Tự do cả ngày, không bố trí lịch trình và xe chung. Trưa, tối tự túc.', area, 1) RETURNING id INTO d;
  INSERT INTO tour_day_area VALUES (d, area);
  INSERT INTO tour_item (tour_day_id, item_order, description, service_category, room_type_id, meals) VALUES
    (d, 1, 'Nghỉ đêm khách sạn 5 sao', 'ACCOMMODATION', room_wyn, '{B}');

  -- Ngày 5
  INSERT INTO tour_day (tour_id, day_number, title, description, administrative_area_id, nights)
  VALUES (tid, 5, 'Phú Quốc – Hồng Kông – Thâm Quyến',
    'Ăn sáng, xe tiễn sân bay. Bay 9G501 11:55–15:45 về Hồng Kông, xe riêng đưa tới cửa khẩu, kết thúc chương trình. '
    || 'Không bao gồm bữa trưa và tối.', area, 0) RETURNING id INTO d;
  INSERT INTO tour_day_area VALUES (d, area);
  INSERT INTO tour_item (tour_day_id, item_order, description, service_category, vehicle_route_id, vehicle_type_id, meals) VALUES
    (d, 1, 'Tiễn sân bay Phú Quốc', 'TRANSPORT', r_sanbay, xe29, '{}');

  RAISE NOTICE 'Đã tạo tour % (id %).', 'TM-' || lpad(tid::text, 4, '0'), tid;
END $$;
