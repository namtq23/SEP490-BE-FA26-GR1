-- SYNTHETIC AIT fixtures. Run only on an isolated test/demo database after 0058.
-- Requires 07_seed_quote_features.sql (priced hotels/restaurants), base users and partner agents.
-- Namespace DEMO-AIT-. No existing quotation/service is modified. Repeatable without duplicate rows.
BEGIN;
SET LOCAL search_path=bbk_travel,public;
DO $$
DECLARE
  actor bigint := (SELECT id FROM app_user ORDER BY id LIMIT 1);
  partner bigint := (SELECT id FROM partner_agent ORDER BY id LIMIT 1);
  seafood bigint := (SELECT r.id FROM restaurant r JOIN supplier s ON s.id=r.supplier_id WHERE s.code='DEMO-QF-NH-QN1');
  menu bigint;
  room bigint;
  template bigint;
  program bigint;
  quote_id bigint;
  feedback bigint;
  grp bigint;
  market bigint;
  day_id bigint;
  area bigint := (SELECT id FROM administrative_area WHERE code='QUANG-NINH');
  i integer;
  d integer;
  country_code text;
  message text;
  v_supplier_id bigint;
  vegetarian bigint;
  veg_menu bigint;
  contract_id bigint;
  season_id bigint := (SELECT id FROM season WHERE code='DONG2627');
  v_attraction_id bigint;
  v_ticket_id bigint;
  trang_an_ticket bigint;
  tam_coc_ticket bigint;
  ninh_room bigint;
  v_hotel bigint;
  hanoi_room bigint;
  ninh_area bigint := (SELECT id FROM administrative_area WHERE code='NINH-BINH');
  hanoi_area bigint := (SELECT id FROM administrative_area WHERE code='HA-NOI');
  r record;
BEGIN
  IF current_database() !~ '(_test|_demo)$' THEN
    RAISE EXCEPTION 'AIT seed is allowed only on a database ending _test or _demo';
  END IF;
  IF actor IS NULL OR partner IS NULL OR seafood IS NULL OR area IS NULL THEN
    RAISE EXCEPTION 'AIT seed requires base users/partner and 07_seed_quote_features.sql';
  END IF;
  PERFORM set_config('app.user_id',actor::text,true);
  INSERT INTO supplier(code,name,service_category,status,country_id,administrative_area_id)
    VALUES('DEMO-AIT-VEG','Demo Vegetarian Supplier','DINING','ACTIVE',(SELECT id FROM country WHERE code='VN'),area)
    ON CONFLICT(code) DO UPDATE SET status='ACTIVE'; -- file gỡ có thể đã chuyển INACTIVE
  SELECT id INTO v_supplier_id FROM supplier WHERE code='DEMO-AIT-VEG';
  SELECT id INTO vegetarian FROM restaurant WHERE restaurant.supplier_id=v_supplier_id;
  IF vegetarian IS NULL THEN
    INSERT INTO restaurant(supplier_id,name,cuisine_type) VALUES(v_supplier_id,'Demo An Lac Vegetarian','Vegetarian') RETURNING id INTO vegetarian;
  END IF;
  SELECT id INTO veg_menu FROM menu_package WHERE restaurant_id=vegetarian AND name='Demo vegetarian set';
  IF veg_menu IS NULL THEN
    INSERT INTO menu_package(restaurant_id,name,meal_type,menu_content,minimum_guests)
      VALUES(vegetarian,'Demo vegetarian set','SET','Synthetic vegetarian menu',1) RETURNING id INTO veg_menu;
  END IF;
  INSERT INTO service_tag(target_type,target_id,tag,source,status,decided_by,decided_at)
    VALUES('RESTAURANT',vegetarian,'VEGETARIAN_OK','MANUAL','CONFIRMED',actor,now())
    ON CONFLICT(target_type,target_id,tag) DO NOTHING;
  INSERT INTO price_contract(supplier_id,recorded_by,contract_number,valid_from,valid_to)
    VALUES(v_supplier_id,actor,'DEMO-AIT-VEG-2027','2026-11-01','2027-02-28')
    ON CONFLICT(supplier_id,contract_number) DO NOTHING;
  SELECT id INTO contract_id FROM price_contract WHERE contract_number='DEMO-AIT-VEG-2027' AND price_contract.supplier_id=v_supplier_id;
  INSERT INTO service_price(price_contract_id,season_id,menu_package_id,updated_by,unit_price,offer_price,currency_code,pricing_unit,valid_from,valid_to)
    SELECT contract_id,season_id,veg_menu,actor,15,15,'USD','PERSON','2026-11-01','2027-02-28'
    WHERE NOT EXISTS(SELECT 1 FROM service_price WHERE price_contract_id=contract_id AND menu_package_id=veg_menu);
  IF ninh_area IS NULL OR hanoi_area IS NULL OR season_id IS NULL THEN RAISE EXCEPTION 'Missing required area/season fixture'; END IF;
  -- Two alternative Ninh Binh attractions. Names, durations and prices are fictional test data.
  FOR r IN SELECT * FROM (VALUES ('DEMO-AIT-TRANGAN','Demo Trang An','WALKING_HEAVY'),
    ('DEMO-AIT-TAMCOC','Demo Tam Coc','ELDERLY_FRIENDLY')) AS x(code,name,tag)
  LOOP
    INSERT INTO supplier(code,name,service_category,status,country_id,administrative_area_id)
      VALUES(r.code,r.name,'ATTRACTION','ACTIVE',(SELECT id FROM country WHERE code='VN'),ninh_area)
      ON CONFLICT(code) DO UPDATE SET status='ACTIVE'; -- file gỡ có thể đã chuyển INACTIVE
    SELECT id INTO v_supplier_id FROM supplier WHERE code=r.code;
    SELECT id INTO v_attraction_id FROM attraction WHERE supplier_id=v_supplier_id;
    IF v_attraction_id IS NULL THEN INSERT INTO attraction(supplier_id,name) VALUES(v_supplier_id,r.name) RETURNING id INTO v_attraction_id; END IF;
    SELECT tt.id INTO v_ticket_id FROM ticket_type tt WHERE tt.attraction_id=v_attraction_id AND tt.name='Demo adult' LIMIT 1;
    IF v_ticket_id IS NULL THEN INSERT INTO ticket_type(attraction_id,name) VALUES(v_attraction_id,'Demo adult') RETURNING id INTO v_ticket_id; END IF;
    INSERT INTO service_tag(target_type,target_id,tag,source,status,decided_by,decided_at)
      VALUES('ATTRACTION',v_attraction_id,r.tag,'MANUAL','CONFIRMED',actor,now()) ON CONFLICT(target_type,target_id,tag) DO NOTHING;
    INSERT INTO price_contract(supplier_id,recorded_by,contract_number,valid_from,valid_to)
      VALUES(v_supplier_id,actor,r.code||'-2027','2026-11-01','2027-02-28') ON CONFLICT(supplier_id,contract_number) DO NOTHING;
    SELECT id INTO contract_id FROM price_contract WHERE contract_number=r.code||'-2027' AND supplier_id=v_supplier_id;
    INSERT INTO service_price(price_contract_id,season_id,ticket_type_id,updated_by,unit_price,offer_price,currency_code,pricing_unit,valid_from,valid_to)
      SELECT contract_id,season_id,v_ticket_id,actor,20,20,'USD','PERSON','2026-11-01','2027-02-28'
      WHERE NOT EXISTS(SELECT 1 FROM service_price WHERE price_contract_id=contract_id AND ticket_type_id=v_ticket_id);
    IF r.code='DEMO-AIT-TRANGAN' THEN trang_an_ticket:=v_ticket_id; ELSE tam_coc_ticket:=v_ticket_id; END IF;
  END LOOP;
  INSERT INTO supplier(code,name,service_category,status,country_id,administrative_area_id)
    VALUES('DEMO-AIT-NINH-HOTEL','Demo Ninh Binh Hotel','ACCOMMODATION','ACTIVE',(SELECT id FROM country WHERE code='VN'),ninh_area)
    ON CONFLICT(code) DO UPDATE SET status='ACTIVE'; -- file gỡ có thể đã chuyển INACTIVE
  SELECT id INTO v_supplier_id FROM supplier WHERE code='DEMO-AIT-NINH-HOTEL';
  SELECT id INTO v_hotel FROM hotel WHERE supplier_id=v_supplier_id;
  IF v_hotel IS NULL THEN
    INSERT INTO hotel(supplier_id,name,star_rating,equivalent_tier) VALUES(v_supplier_id,'Demo Ninh Binh Hotel',4,'STANDARD') RETURNING id INTO v_hotel;
  END IF;
  SELECT id INTO ninh_room FROM room_type WHERE hotel_id=v_hotel AND name='Demo Twin';
  IF ninh_room IS NULL THEN
    INSERT INTO room_type(hotel_id,name,max_occupancy,bed_type,is_active) VALUES(v_hotel,'Demo Twin',2,'Twin',true) RETURNING id INTO ninh_room;
  END IF;
  INSERT INTO price_contract(supplier_id,recorded_by,contract_number,valid_from,valid_to)
    VALUES(v_supplier_id,actor,'DEMO-AIT-NINH-HOTEL-2027','2026-11-01','2027-02-28') ON CONFLICT(supplier_id,contract_number) DO NOTHING;
  SELECT id INTO contract_id FROM price_contract WHERE contract_number='DEMO-AIT-NINH-HOTEL-2027' AND supplier_id=v_supplier_id;
  INSERT INTO service_price(price_contract_id,season_id,room_type_id,updated_by,unit_price,offer_price,currency_code,pricing_unit,valid_from,valid_to)
    SELECT contract_id,season_id,ninh_room,actor,60,60,'USD','ROOM','2026-11-01','2027-02-28'
    WHERE NOT EXISTS(SELECT 1 FROM service_price WHERE price_contract_id=contract_id AND room_type_id=ninh_room);
  SELECT rt.id INTO hanoi_room FROM room_type rt JOIN hotel h ON h.id=rt.hotel_id JOIN supplier s ON s.id=h.supplier_id
    WHERE s.code='DEMO-QF-KS-HN1' ORDER BY rt.id LIMIT 1;
  IF hanoi_room IS NULL THEN RAISE EXCEPTION 'Missing QF Hanoi hotel'; END IF;
  SELECT id INTO menu FROM menu_package WHERE restaurant_id=seafood ORDER BY id LIMIT 1;
  SELECT rt.id INTO room FROM room_type rt JOIN hotel h ON h.id=rt.hotel_id
    JOIN supplier s ON s.id=h.supplier_id WHERE s.code='DEMO-QF-KS-QN1' ORDER BY rt.id LIMIT 1;
  IF menu IS NULL OR room IS NULL THEN RAISE EXCEPTION 'Missing priced QF room/menu fixtures'; END IF;
  INSERT INTO market_segment(code,name,countries) VALUES
    ('DEMO-AIT-IN','Demo AIT India',ARRAY['IN']), ('DEMO-AIT-CN','Demo AIT China',ARRAY['CN'])
    ON CONFLICT(code) DO NOTHING;
  INSERT INTO tour(code,name,duration_days,status,created_by)
    VALUES('DEMO-AIT-A','Demo Hanoi – Ha Long – Ninh Binh 5D4N',5,'ACTIVE',actor)
    ON CONFLICT(code) DO NOTHING;
  SELECT id INTO template FROM tour WHERE code='DEMO-AIT-A';
  FOR i IN 0..7 LOOP
    IF i=0 THEN program:=template;
    ELSE
      INSERT INTO tour(code,name,duration_days,status,created_by)
        VALUES('QG-'||template||'-DEMO-AIT-'||i,'Demo AIT Group '||i,5,'ACTIVE',actor)
        ON CONFLICT(code) DO NOTHING;
      SELECT id INTO program FROM tour WHERE code='QG-'||template||'-DEMO-AIT-'||i;
    END IF;
    FOR d IN 1..5 LOOP
      INSERT INTO tour_day(tour_id,day_number,title,administrative_area_id,nights)
        VALUES(program,d,'Demo day '||d,CASE WHEN d IN (1,5) THEN hanoi_area WHEN d=4 THEN ninh_area ELSE area END,CASE WHEN d<5 THEN 1 ELSE 0 END)
        ON CONFLICT(tour_id,day_number) DO NOTHING;
      SELECT id INTO day_id FROM tour_day WHERE tour_id=program AND day_number=d;
      IF d<5 THEN
        INSERT INTO tour_item(tour_day_id,item_order,description,service_category,room_type_id,quantity,unit,meals)
          VALUES(day_id,1,'Demo hotel','ACCOMMODATION',CASE WHEN d=1 THEN hanoi_room WHEN d=4 THEN ninh_room ELSE room END,1,'ROOM',ARRAY['B'])
          ON CONFLICT(tour_day_id,item_order) DO NOTHING;
      END IF;
      IF d=4 THEN
        INSERT INTO tour_item(tour_day_id,item_order,description,service_category,ticket_type_id,quantity,unit)
          VALUES(day_id,2,'Demo Trang An','ATTRACTION',trang_an_ticket,25,'PERSON')
          ON CONFLICT(tour_day_id,item_order) DO NOTHING;
      END IF;
      IF d IN (2,3) THEN
        INSERT INTO tour_item(tour_day_id,item_order,description,service_category,menu_package_id,quantity,unit,meals)
          VALUES(day_id,2,'Demo R7 seafood','DINING',menu,25,'PERSON',ARRAY['L'])
          ON CONFLICT(tour_day_id,item_order) DO NOTHING;
      END IF;
    END LOOP;
    IF i=0 THEN CONTINUE; END IF;
    country_code:=CASE WHEN i<=4 THEN 'CN' ELSE 'IN' END;
    SELECT id INTO market FROM market_segment WHERE code='DEMO-AIT-'||country_code;
    INSERT INTO quotation(tour_id,partner_agent_id,market_segment_id,created_by,quotation_number,
      start_date,end_date,paying_guest_count,currency_code,exchange_rate_base_currency,exchange_rate,valid_until)
      SELECT program,partner,market,actor,'DEMO-AIT-Q'||i,'2027-02-10','2027-02-14',25,'USD','USD',1,'2027-02-09'
      WHERE NOT EXISTS(SELECT 1 FROM quotation WHERE quotation_number='DEMO-AIT-Q'||i);
    SELECT id INTO quote_id FROM quotation WHERE quotation_number='DEMO-AIT-Q'||i;
    -- Feedback belongs to a travel group (quotation_feedback.group_id NOT NULL).
    SELECT id INTO grp FROM travel_group WHERE quotation_id=quote_id;
    IF grp IS NULL THEN
      INSERT INTO travel_group(name,tour_id,quotation_id,partner_agent_id,seller_id,start_date,end_date,status,completed_at,is_demo)
        VALUES('DEMO-AIT Group '||i,program,quote_id,partner,actor,'2027-02-10','2027-02-14','DONE',now(),true)
        RETURNING id INTO grp;
    END IF;
    message:=CASE WHEN country_code='IN' THEN 'No vegetarian food at the seafood restaurant on day 2.'
      ELSE 'The seafood restaurant on day 2 was excellent.' END;
    INSERT INTO quotation_feedback(quotation_id,group_id,source,nationality,country_code,market_segment_id,
      improve_comment,best_comment,response_hash,imported_by)
      VALUES(quote_id,grp,'GOOGLE_FORM',country_code,country_code,market,
        CASE WHEN country_code='IN' THEN message END,CASE WHEN country_code='CN' THEN message END,
        repeat(md5('DEMO-AIT-'||i),2),actor) ON CONFLICT(group_id,response_hash) DO NOTHING;
    SELECT id INTO feedback FROM quotation_feedback WHERE quotation_id=quote_id AND response_hash=repeat(md5('DEMO-AIT-'||i),2);
    INSERT INTO quotation_feedback_score(feedback_id,criterion_code,rating)
      VALUES(feedback,'MEAL',CASE WHEN country_code='IN' THEN 2 ELSE 5 END)
      ON CONFLICT(feedback_id,criterion_code) DO NOTHING;
    IF i IN (5,6) THEN
      INSERT INTO quotation_feedback(quotation_id,group_id,source,nationality,country_code,market_segment_id,improve_comment,response_hash,imported_by)
      VALUES(quote_id,grp,'GOOGLE_FORM','IN','IN',market,'Too much walking at Demo Trang An on day 4.',repeat(md5('DEMO-AIT-PACE-'||i),2),actor)
      ON CONFLICT(group_id,response_hash) DO NOTHING;
    END IF;
    IF NOT EXISTS(SELECT 1 FROM ai_index_job WHERE source_type='FEEDBACK_OPINION' AND source_id=quote_id) THEN
      INSERT INTO ai_index_job(source_type,source_id,action) VALUES('FEEDBACK_OPINION',quote_id,'UPSERT');
    END IF;
  END LOOP;
END $$;
COMMIT;
-- This starter fixture covers 4 CN / 3 IN restaurant feedback groups.
-- All supplier names/prices and feedback are fictional. Full five-step pipeline E2E must use a mock AI client.
