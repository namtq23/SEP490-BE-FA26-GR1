-- Demo/eval AIT — chỉ cho DB test/demo biệt lập. Chạy sau 07 và 10; cần migration 0057–0061.
-- Namespace DEMO-AIT- (thị trường) và AIT-EVAL- (yêu cầu). Chạy lại nhiều lần không tạo trùng.
--  * Thị trường nói tiếng Trung: Trung Quốc đại lục (DEMO-AIT-CN, có ở seed 10), Hồng Kông – Macao, Đài Loan,
--    Singapore.
--  * Cặp thị trường gần nhau (BE-AIT-12): TW–HK 0,7 và TW–CN 0,5 theo ví dụ §7.6; các cặp còn lại là ĐỀ XUẤT,
--    sửa được qua PUT /ai/market-affinities. Đã có thì giữ trọng số đang có.
--  * 12 yêu cầu tổng hợp (4 thị trường × 3 chế độ) cho test/ai-eval/ait/{plans,ranking}/synthetic-*.json.
--    Đây là dữ liệu dựng tay, KHÔNG phải corpus thật: eval vẫn báo corpusReady = false.
SET LOCAL search_path = bbk_travel, public;

DO $$
DECLARE
  partner bigint := (SELECT id FROM partner_agent ORDER BY id LIMIT 1);
  m record;
  r record;
  market bigint;
  request bigint;
  area_code text;
BEGIN
  IF partner IS NULL THEN
    RAISE EXCEPTION 'Seed 11 cần ít nhất một partner_agent (chạy seed demo trước).';
  END IF;

  INSERT INTO market_segment(code, name, countries)
  SELECT x.code, x.name, x.countries
  FROM (VALUES
    ('DEMO-AIT-HK', 'Demo AIT Hong Kong – Macao', ARRAY['HK','MO']),
    ('DEMO-AIT-TW', 'Demo AIT Taiwan', ARRAY['TW']),
    ('DEMO-AIT-SG', 'Demo AIT Singapore', ARRAY['SG'])
  ) AS x(code, name, countries)
  WHERE NOT EXISTS (SELECT 1 FROM market_segment s WHERE s.code = x.code);

  INSERT INTO market_affinity(market_a, market_b, weight)
  SELECT least(a.id, b.id), greatest(a.id, b.id), x.weight
  FROM (VALUES
    ('DEMO-AIT-TW', 'DEMO-AIT-HK', 0.70),  -- §7.6
    ('DEMO-AIT-TW', 'DEMO-AIT-CN', 0.50),  -- §7.6
    ('DEMO-AIT-HK', 'DEMO-AIT-CN', 0.60),  -- đề xuất
    ('DEMO-AIT-SG', 'DEMO-AIT-CN', 0.50),  -- đề xuất
    ('DEMO-AIT-SG', 'DEMO-AIT-HK', 0.50),  -- đề xuất
    ('DEMO-AIT-SG', 'DEMO-AIT-TW', 0.50)   -- đề xuất
  ) AS x(a_code, b_code, weight)
  JOIN market_segment a ON a.code = x.a_code
  JOIN market_segment b ON b.code = x.b_code
  ON CONFLICT (market_a, market_b) DO NOTHING;

  FOR m IN SELECT * FROM (VALUES
    ('CN', '团队20人，河内-下龙湾-宁平，5天4晚，四星酒店，希望行程不要太赶。', '[]'),
    ('HK', '20位香港客人，河內、下龍灣、寧平五天四夜，想吃多點海鮮。', '[]'),
    ('TW', '台灣團20人，河內－下龍灣－寧平5天4夜，有6位吃素，長輩較多，少走路。',
      '[{"type":"VEGETARIAN","count":6}]'),
    ('SG', '20 guests from Singapore, Hanoi - Ha Long - Ninh Binh 5D4N, 4 vegetarian, no shopping stops.',
      '[{"type":"VEGETARIAN","count":4}]')
  ) AS x(code, requirements, dietary)
  LOOP
    SELECT id INTO market FROM market_segment WHERE code = 'DEMO-AIT-' || m.code;
    FOR r IN SELECT * FROM (VALUES ('TPL'), ('CUS'), ('CMP')) AS y(mode) LOOP
      INSERT INTO tour_request(partner_agent_id, request_code, start_date, end_date, nights, adult_count,
        market_segment_id, requirements, extraction)
      SELECT partner, 'AIT-EVAL-' || m.code || '-' || r.mode, DATE '2027-02-10', DATE '2027-02-14', 4, 20,
        market, m.requirements,
        jsonb_build_object(
          'dietary', m.dietary::jsonb,
          'noShopping', m.code = 'SG',
          -- Chỉ yêu cầu FROM_CUSTOMER có lịch trình từng ngày của khách.
          'itinerary', CASE WHEN r.mode = 'CUS' THEN jsonb_build_array(
            jsonb_build_object('dayNumber', 1, 'province', 'Hà Nội', 'places', '[]'::jsonb, 'hotel', ''),
            jsonb_build_object('dayNumber', 2, 'province', 'Quảng Ninh', 'places', '[]'::jsonb, 'hotel', ''),
            jsonb_build_object('dayNumber', 3, 'province', 'Quảng Ninh', 'places', '[]'::jsonb, 'hotel', ''),
            jsonb_build_object('dayNumber', 4, 'province', 'Ninh Bình', 'places', '["Demo Tam Coc"]'::jsonb,
              'hotel', ''),
            jsonb_build_object('dayNumber', 5, 'province', 'Ninh Bình', 'places', '[]'::jsonb, 'hotel', '')
          ) ELSE '[]'::jsonb END)
      WHERE NOT EXISTS (SELECT 1 FROM tour_request t WHERE t.request_code = 'AIT-EVAL-' || m.code || '-' || r.mode);
      SELECT id INTO request FROM tour_request WHERE request_code = 'AIT-EVAL-' || m.code || '-' || r.mode;
      -- Thứ tự tỉnh = thứ tự id (khung COMPOSE theo thứ tự Sale nhập).
      FOREACH area_code IN ARRAY ARRAY['HA-NOI', 'QUANG-NINH', 'NINH-BINH'] LOOP
        INSERT INTO tour_request_area(tour_request_id, administrative_area_id)
        SELECT request, a.id FROM administrative_area a WHERE a.code = area_code
        ON CONFLICT (tour_request_id, administrative_area_id) DO NOTHING;
      END LOOP;
    END LOOP;
  END LOOP;
END $$;
