-- FICTIONAL demonstration data; rates, FOC and policies are not company rules.
-- Run after 01. No fixed IDs, no TRUNCATE, no overwrite of business rows.
-- Second run skips the complete demo. Reserved namespace: DEMO-RP3-*.
BEGIN;
SET LOCAL search_path=bbk_travel,public;
SELECT pg_advisory_xact_lock(20261011,36);
DO $$
DECLARE
 vn BIGINT; tw BIGINT; city BIGINT; ward BIGINT; addr BIGINT;
 dm BIGINT; da BIGINT; dt BIGINT; dd BIGINT; rs BIGINT; ro BIGINT; rm BIGINT;
 uv BIGINT; ua BIGINT; ut BIGINT; ud BIGINT; perm BIGINT;
 sh BIGINT; sv BIGINT; sx BIGINT; sr BIGINT; sa BIGINT;
 ha BIGINT; hb BIGINT; ra BIGINT; rb BIGINT; vt BIGINT; route BIGINT;
 visa_type_id BIGINT; visa BIGINT; rest BIGINT; restricted_rest BIGINT; menu BIGINT; attr BIGINT; ticket BIGINT;
 con BIGINT; addendum BIGINT; season_id BIGINT; segment BIGINT; partner BIGINT;
 pha BIGINT; phb BIGINT; pv BIGINT; px BIGINT; pm BIGINT; pt BIGINT;
 req BIGINT; tour_id BIGINT; d1 BIGINT; d2 BIGINT; d3 BIGINT;
 tia1 BIGINT; tia2 BIGINT; tib1 BIGINT; tib2 BIGINT; tiv BIGINT; tix BIGINT; tim BIGINT; tit BIGINT;
 q BIGINT; qa BIGINT; qb BIGINT; qi BIGINT; opta BIGINT; optb BIGINT; quote2 BIGINT;
 common_items BIGINT[]; a_items BIGINT[]; b_items BIGINT[];
 ref BIGINT; hist BIGINT; eid BIGINT;
 -- Kịch bản gốc khởi hành 2026-12-10. Khi ngày đó đã gần/qua, dời toàn bộ mốc ngày để báo giá còn hạn.
 shift INT := GREATEST(0, CURRENT_DATE + 9 - DATE '2026-12-10');
BEGIN
 IF EXISTS(SELECT 1 FROM bbk_travel.quotation WHERE quotation_number='DEMO-RP3-Q001') THEN
  IF NOT EXISTS(SELECT 1 FROM bbk_travel.cost_estimate WHERE estimate_number='DEMO-RP3-CE001') THEN
   RAISE EXCEPTION 'DEMO namespace already exists but is incomplete; investigate before seeding'; END IF;
  RAISE NOTICE 'Complete DEMO-RP3 data already exists; skipped'; RETURN;
 END IF;

 INSERT INTO country(code,name) VALUES('VN','Vietnam') ON CONFLICT(code) DO NOTHING;
 SELECT id INTO vn FROM country WHERE code='VN';
 INSERT INTO country(code,name) VALUES('TW','Taiwan') ON CONFLICT(code) DO NOTHING;
 SELECT id INTO tw FROM country WHERE code='TW';
 -- Dùng khu vực hành chính có sẵn thay vì tạo DEMO-CITY / DEMO-WARD (issue #11).
 SELECT id INTO ward FROM administrative_area WHERE country_id=vn AND code NOT LIKE 'DEMO-%' ORDER BY id LIMIT 1;
 INSERT INTO address(country_id,administrative_area_id,address_line_1,address_line_2)
 VALUES(vn,ward,'12 Demo Street','Fictional training address') RETURNING id INTO addr;

 INSERT INTO department(code,name) VALUES('DEMO-RP3-MARKET','Demo Market') RETURNING id INTO dm;
 INSERT INTO department(code,name) VALUES('DEMO-RP3-HOTEL','Demo Accommodation') RETURNING id INTO da;
 INSERT INTO department(code,name) VALUES('DEMO-RP3-TRANS','Demo Transport and Visa') RETURNING id INTO dt;
 INSERT INTO department(code,name) VALUES('DEMO-RP3-DINING','Demo Dining and Attractions') RETURNING id INTO dd;
 INSERT INTO role(code,name) VALUES('DEMO-RP3-SELLER','Demo Seller') RETURNING id INTO rs;
 INSERT INTO role(code,name) VALUES('DEMO-RP3-STAFF','Demo Operations Staff') RETURNING id INTO ro;
 INSERT INTO role(code,name) VALUES('DEMO-RP3-MANAGER','Demo Manager') RETURNING id INTO rm;
 -- Dùng mã quyền thật của hệ thống (src/shared/permissions.ts), không tạo quyền giả DEMO-RP3-* (issue #21).
 INSERT INTO role_permission SELECT r, p.id FROM unnest(ARRAY[rs,ro,rm]) AS r CROSS JOIN permission p WHERE p.code='price.view';
 INSERT INTO role_permission SELECT rs, p.id FROM permission p WHERE p.code IN ('quotation.manage','quotation.view');
 -- No login password is seeded. DEMO accounts are LOCKED, not real login users.
 INSERT INTO app_user(employee_code,first_name,middle_name,last_name,email,address_id,status)
 VALUES('DEMO-RP3-SELLER-01','Lan','Thi','Nguyen','demo.seller@bbk.example',addr,'LOCKED') RETURNING id INTO uv;
 INSERT INTO app_user(employee_code,first_name,last_name,email,status)
 VALUES('DEMO-RP3-STAFF-H','Mai','Tran','demo.hotel@bbk.example','LOCKED') RETURNING id INTO ua;
 INSERT INTO app_user(employee_code,first_name,last_name,email,status)
 VALUES('DEMO-RP3-STAFF-T','An','Le','demo.transport@bbk.example','LOCKED') RETURNING id INTO ut;
 INSERT INTO app_user(employee_code,first_name,last_name,email,status)
 VALUES('DEMO-RP3-STAFF-D','Binh','Pham','demo.dining@bbk.example','LOCKED') RETURNING id INTO ud;
 INSERT INTO user_department VALUES(uv,dm),(ua,da),(ut,dt),(ud,dd),(ua,dm);
 INSERT INTO user_role VALUES(uv,rs),(ua,ro),(ua,rm),(ut,ro),(ud,ro);
 PERFORM set_config('app.user_id',ua::TEXT,true);

 INSERT INTO supplier(code,name,service_category,country_id,administrative_area_id) VALUES('KS-004','Demo Hotel Group','ACCOMMODATION',vn,ward) RETURNING id INTO sh;
 INSERT INTO supplier(code,name,service_category,country_id,administrative_area_id) VALUES('XE-001','Demo Transport','TRANSPORT',vn,ward) RETURNING id INTO sx;
 INSERT INTO supplier(code,name,service_category,country_id,administrative_area_id) VALUES('VS-001','Demo Visa Services','VISA',vn,ward) RETURNING id INTO sv;
 INSERT INTO supplier(code,name,service_category,country_id,administrative_area_id) VALUES('NH-001','Demo Dining','DINING',vn,ward) RETURNING id INTO sr;
 INSERT INTO supplier(code,name,service_category,country_id,administrative_area_id) VALUES('CD-001','Demo Attractions','ATTRACTION',vn,ward) RETURNING id INTO sa;
 INSERT INTO supplier_contact(supplier_id,name,phone,email) VALUES
 (sh,'Demo hotel contact','DEMO-PHONE','hotel.supplier@example.invalid'),
 (sx,'Demo transport contact',NULL,'transport@example.invalid'),
 (sv,'Demo visa contact',NULL,'visa@example.invalid'),
 (sr,'Demo restaurant contact',NULL,'dining@example.invalid'),
 (sa,'Demo attraction contact',NULL,'ticket@example.invalid');
 INSERT INTO hotel(supplier_id,name,address,star_rating) VALUES(sh,'Demo Hotel A','Demo City',3) RETURNING id INTO ha;
 INSERT INTO hotel(supplier_id,name,address,star_rating) VALUES(sh,'Demo Hotel B','Demo City',4) RETURNING id INTO hb;
 INSERT INTO room_type(hotel_id,name,max_occupancy,bed_type) VALUES(ha,'Demo Deluxe A',2,'Twin') RETURNING id INTO ra;
 INSERT INTO room_type(hotel_id,name,max_occupancy,bed_type) VALUES(hb,'Demo Deluxe B',2,'Twin') RETURNING id INTO rb;
 INSERT INTO vehicle_type(name,seat_capacity) VALUES('DEMO-RP3 29-seat coach',29) RETURNING id INTO vt;
 INSERT INTO vehicle_route(supplier_id,name,origin,destination,distance_km)
 VALUES(sx,'Demo 3-day transport package','Demo City','Demo Bay',300) RETURNING id INTO route;
 INSERT INTO visa_type(code,name,description) VALUES('DEMO-RP3-EVISA','Demo electronic visa','Training example only') RETURNING id INTO visa_type_id;
 INSERT INTO visa_service(supplier_id,visa_type_id,name,service_level,service_location,processing_days)
 VALUES(sv,visa_type_id,'Demo entry assistance','STANDARD','Demo Airport',3) RETURNING id INTO visa;
 INSERT INTO restaurant(supplier_id,name,address,cuisine_type) VALUES(sr,'Demo Restaurant A','Demo Bay','Asian') RETURNING id INTO rest;
 INSERT INTO restaurant(supplier_id,name,address,cuisine_type) VALUES(sr,'Demo Restricted Restaurant','Demo Bay','Asian') RETURNING id INTO restricted_rest;
 INSERT INTO menu_package(restaurant_id,name,menu_content,minimum_guests)
 VALUES(rest,'Demo dinner set','Soup, main dish, vegetables; drinks excluded',10) RETURNING id INTO menu;
 INSERT INTO attraction(supplier_id,name,address) VALUES(sa,'Demo Bay Attraction','Demo Bay') RETURNING id INTO attr;
 INSERT INTO ticket_type(attraction_id,name,visitor_category,eligibility_conditions)
 VALUES(attr,'Demo adult ticket','ADULT','Demo conditions; not a real ticket policy') RETURNING id INTO ticket;
 INSERT INTO price_contract(supplier_id,recorded_by,contract_number,valid_from,valid_to,document_url)
 VALUES(sh,ua,'DEMO-RP3-CON001','2026-01-01',(DATE '2027-12-31' + shift),'https://example.invalid/demo-contract') RETURNING id INTO con;
 INSERT INTO contract_addendum(price_contract_id,addendum_number,valid_from,valid_to,document_url)
 VALUES(con,'DEMO-RP3-ADD001',(DATE '2026-12-01' + shift),(DATE '2026-12-31' + shift),'https://example.invalid/demo-addendum') RETURNING id INTO addendum;
 -- Hạng sao chuẩn ban đầu (idempotent).
 INSERT INTO star_tier(code,name,stars,equivalent_tier,sort_order) VALUES
  ('3_STD','3★ tiêu chuẩn',3,'STANDARD',1),
  ('4_STD','4★ tiêu chuẩn',4,'STANDARD',2),
  ('5_INTL','5★ quốc tế',5,'INTERNATIONAL',3),
  ('5_LOCAL','5★ local',5,'LOCAL',4),
  ('5_NEAR','5★ gần ngưỡng',5,'NEAR_THRESHOLD',5)
 ON CONFLICT(code) DO NOTHING;
 INSERT INTO season(code,name,start_date,end_date,season_type,priority) VALUES('DEMO_DEC','DEMO-RP3 December',(DATE '2026-12-01' + shift),(DATE '2026-12-31' + shift),'PEAK',5) RETURNING id INTO season_id;
 INSERT INTO market_segment(code,name,description,sort_order) VALUES('DEMO-RP3-TW','Demo Taiwan market','Fictional pricing segment',1) RETURNING id INTO segment;
 INSERT INTO partner_agent(code,name,contact_name,email,phone)
 VALUES('DEMO-RP3-AGENT','Demo Happy Travel','Demo Agent','agent@example.invalid','DEMO-PHONE') RETURNING id INTO partner;
 INSERT INTO partner_service_restriction(partner_agent_id,restaurant_id,reason,valid_from,valid_to)
 VALUES(partner,restricted_rest,'Partner does not accept this restaurant','2026-01-01',(DATE '2027-12-31' + shift));

 INSERT INTO service_price(price_contract_id,contract_addendum_id,season_id,market_segment_id,room_type_id,updated_by,
 unit_price,currency_code,pricing_unit,valid_from,valid_to,conditions)
 VALUES(con,addendum,season_id,segment,ra,ua,100,'USD','ROOM',(DATE '2026-12-01' + shift),(DATE '2026-12-31' + shift),'Per room per night') RETURNING id INTO pha;
 INSERT INTO service_price(price_contract_id,season_id,market_segment_id,room_type_id,updated_by,
 unit_price,currency_code,pricing_unit,valid_from,valid_to,conditions)
 VALUES(con,season_id,segment,rb,ua,140,'USD','ROOM',(DATE '2026-12-01' + shift),(DATE '2026-12-31' + shift),'Alternative hotel B') RETURNING id INTO phb;
 PERFORM set_config('app.user_id',ut::TEXT,true);
 INSERT INTO service_price(vehicle_route_id,vehicle_type_id,updated_by,unit_price,currency_code,pricing_unit,valid_from,valid_to,conditions)
 VALUES(route,vt,ut,300,'USD','PACKAGE','2026-01-01',(DATE '2027-12-31' + shift),'One package covers all 3 days; do not multiply by 3') RETURNING id INTO px;
 INSERT INTO service_price(visa_service_id,updated_by,unit_price,currency_code,pricing_unit,valid_from,valid_to,conditions)
 VALUES(visa,ut,650000,'VND','PERSON','2026-01-01',(DATE '2027-12-31' + shift),'21 persons charged by supplier; no supplier FOC') RETURNING id INTO pv;
 PERFORM set_config('app.user_id',ud::TEXT,true);
 INSERT INTO service_price(menu_package_id,updated_by,unit_price,currency_code,pricing_unit,valid_from,valid_to,conditions)
 VALUES(menu,ud,12,'USD','PERSON','2026-01-01',(DATE '2027-12-31' + shift),'Demo supplier waives 1 of 21 meals') RETURNING id INTO pm;
 INSERT INTO service_price(ticket_type_id,updated_by,unit_price,currency_code,pricing_unit,valid_from,valid_to,conditions)
 VALUES(ticket,ud,20,'USD','PERSON','2026-01-01',(DATE '2027-12-31' + shift),'Demo supplier waives 1 of 21 tickets') RETURNING id INTO pt;

 PERFORM set_config('app.user_id',uv::TEXT,true);
 PERFORM set_config('app.change_reason','Fictional configured FX for demo',true);
 INSERT INTO reference(code,value) VALUES('DEMO-RP3-FX-VND-PER-USD',25000) RETURNING id INTO ref;
 UPDATE reference SET value=26000 WHERE id=ref;
 SELECT id INTO hist FROM reference_history WHERE reference_id=ref AND effective_to IS NULL;
 INSERT INTO reference_no(reference_id,name) VALUES(ref,'Demo company exchange rate label; Ref No semantics to confirm');
 INSERT INTO reference(code,value) VALUES('DEMO-RP3-TAX-PERCENT',10);
 -- Tax is a catalog example only, NOT applied to this demo quotation.
 INSERT INTO visa_record(visa_service_id,address_id,record_code,applicant_name,status)
 VALUES(visa,addr,'DEMO-RP3-VR001','Demo Applicant','DRAFT');
 INSERT INTO tour_request(partner_agent_id,request_code,start_date,adult_count,child_count,requirements)
 VALUES(partner,'DEMO-RP3-TR001',(DATE '2026-12-10' + shift),20,0,'20 paying adults + 1 FOC; 3 days; alternatives A/B') RETURNING id INTO req;
 INSERT INTO tour(tour_request_id,created_by,code,name,duration_days)
 VALUES(req,uv,'DEMO-RP3-T001','Demo City - Demo Bay 3 days',3) RETURNING id INTO tour_id;
 INSERT INTO tour_day(tour_id,day_number,title,description) VALUES(tour_id,1,'Arrival in Demo City','Entry assistance, transfer, dinner, hotel') RETURNING id INTO d1;
 INSERT INTO tour_day(tour_id,day_number,title,description) VALUES(tour_id,2,'Visit Demo Bay','Visit attraction, hotel') RETURNING id INTO d2;
 INSERT INTO tour_day(tour_id,day_number,title,description) VALUES(tour_id,3,'Return','Return transfer covered by the day-1 transport package') RETURNING id INTO d3;
 INSERT INTO tour_item(tour_day_id,item_order,service_category,visa_service_id,description,quantity,unit)
 VALUES(d1,1,'VISA',visa,'Entry assistance for 21 persons',21,'PERSON') RETURNING id INTO tiv;
 INSERT INTO tour_item(tour_day_id,item_order,service_category,vehicle_route_id,vehicle_type_id,description,quantity,unit)
 VALUES(d1,2,'TRANSPORT',route,vt,'One 3-day coach package',1,'PACKAGE') RETURNING id INTO tix;
 INSERT INTO tour_item(tour_day_id,item_order,service_category,menu_package_id,description,quantity,unit)
 VALUES(d1,3,'DINING',menu,'Dinner for 21 persons',21,'PERSON') RETURNING id INTO tim;
 INSERT INTO tour_item(tour_day_id,item_order,service_category,room_type_id,description,quantity,unit)
 VALUES(d1,4,'ACCOMMODATION',ra,'Hotel A: 10 rooms, night 1',10,'ROOM') RETURNING id INTO tia1;
 INSERT INTO tour_item(tour_day_id,item_order,service_category,room_type_id,description,quantity,unit)
 VALUES(d1,5,'ACCOMMODATION',rb,'Hotel B alternative: 10 rooms, night 1',10,'ROOM') RETURNING id INTO tib1;
 INSERT INTO tour_item(tour_day_id,item_order,service_category,ticket_type_id,description,quantity,unit)
 VALUES(d2,1,'ATTRACTION',ticket,'21 visitors',21,'PERSON') RETURNING id INTO tit;
 INSERT INTO tour_item(tour_day_id,item_order,service_category,room_type_id,description,quantity,unit)
 VALUES(d2,2,'ACCOMMODATION',ra,'Hotel A: 10 rooms, night 2',10,'ROOM') RETURNING id INTO tia2;
 INSERT INTO tour_item(tour_day_id,item_order,service_category,room_type_id,description,quantity,unit)
 VALUES(d2,3,'ACCOMMODATION',rb,'Hotel B alternative: 10 rooms, night 2',10,'ROOM') RETURNING id INTO tib2;
 INSERT INTO tour_item(tour_day_id,item_order,description) VALUES(d3,1,'Return transfer; already costed in 3-day coach package');

 INSERT INTO quotation(tour_id,partner_agent_id,market_segment_id,created_by,quotation_number,
 start_date,end_date,paying_guest_count,foc_guest_count,currency_code,exchange_rate_base_currency,exchange_rate,valid_until,single_room_supplement)
 VALUES(tour_id,partner,segment,uv,'DEMO-RP3-Q001',(DATE '2026-12-10' + shift),(DATE '2026-12-12' + shift),20,1,'USD','VND',26000,(DATE '2026-12-01' + shift),80) RETURNING id INTO q;
 INSERT INTO quotation_option(quotation_id,code,name,is_selected) VALUES(q,'A','Demo Hotel A',true) RETURNING id INTO opta;
 INSERT INTO quotation_option(quotation_id,code,name,is_selected) VALUES(q,'B','Demo Hotel B',false) RETURNING id INTO optb;

 INSERT INTO quotation_item(quotation_id,tour_item_id,service_price_id,item_order,name,description,quantity,unit,
 cost_quantity,sale_quantity,source_unit_price,source_currency_code,conversion_rate,cost_unit_price,unit_price,currency_code)
 VALUES(q,tiv,pv,1,'Entry assistance','Supplier charges all 21; company sells all 21 in this demo',21,'PERSON',21,21,650000,'VND',1.0/26000,25,28,'USD') RETURNING id INTO qi;
 common_items=ARRAY[qi];
 INSERT INTO pricing_rule_application(quotation_id,quotation_item_id,reference_history_id,value_snapshot,unit,amount_before,amount_after)
 VALUES(q,qi,hist,26000,'VND_PER_USD',650000,25);
 INSERT INTO quotation_item(quotation_id,tour_item_id,service_price_id,item_order,name,quantity,unit,cost_quantity,sale_quantity,
 source_unit_price,source_currency_code,conversion_rate,cost_unit_price,unit_price,currency_code)
 VALUES(q,tix,px,2,'3-day coach package',1,'PACKAGE',1,1,300,'USD',1,300,350,'USD') RETURNING id INTO qi;
 common_items=array_append(common_items,qi);
 INSERT INTO quotation_item(quotation_id,tour_item_id,service_price_id,item_order,name,quantity,unit,supplier_foc_quantity,cost_quantity,sale_quantity,
 source_unit_price,source_currency_code,conversion_rate,cost_unit_price,unit_price,currency_code)
 VALUES(q,tim,pm,3,'Dinner',21,'PERSON',1,20,20,12,'USD',1,12,13.5,'USD') RETURNING id INTO qi;
 common_items=array_append(common_items,qi);
 INSERT INTO quotation_item(quotation_id,tour_item_id,service_price_id,item_order,name,quantity,unit,supplier_foc_quantity,cost_quantity,sale_quantity,
 source_unit_price,source_currency_code,conversion_rate,cost_unit_price,unit_price,currency_code)
 VALUES(q,tit,pt,6,'Attraction ticket',21,'PERSON',1,20,20,20,'USD',1,20,25,'USD') RETURNING id INTO qi;
 common_items=array_append(common_items,qi);

 INSERT INTO quotation_item(quotation_id,tour_item_id,service_price_id,item_order,name,quantity,unit,cost_quantity,sale_quantity,
 source_unit_price,source_currency_code,conversion_rate,cost_unit_price,unit_price,currency_code)
 VALUES(q,tia1,pha,4,'Hotel A night 1',10,'ROOM',10,10,100,'USD',1,100,125,'USD') RETURNING id INTO qi; a_items=ARRAY[qi];
 INSERT INTO quotation_item(quotation_id,tour_item_id,service_price_id,item_order,name,quantity,unit,cost_quantity,sale_quantity,
 source_unit_price,source_currency_code,conversion_rate,cost_unit_price,unit_price,currency_code)
 VALUES(q,tia2,pha,7,'Hotel A night 2',10,'ROOM',10,10,100,'USD',1,100,125,'USD') RETURNING id INTO qi; a_items=array_append(a_items,qi);
 INSERT INTO quotation_item(quotation_id,tour_item_id,service_price_id,item_order,name,quantity,unit,cost_quantity,sale_quantity,
 source_unit_price,source_currency_code,conversion_rate,cost_unit_price,unit_price,currency_code)
 VALUES(q,tib1,phb,5,'Hotel B night 1',10,'ROOM',10,10,140,'USD',1,140,175,'USD') RETURNING id INTO qi; b_items=ARRAY[qi];
 INSERT INTO quotation_item(quotation_id,tour_item_id,service_price_id,item_order,name,quantity,unit,cost_quantity,sale_quantity,
 source_unit_price,source_currency_code,conversion_rate,cost_unit_price,unit_price,currency_code)
 VALUES(q,tib2,phb,8,'Hotel B night 2',10,'ROOM',10,10,140,'USD',1,140,175,'USD') RETURNING id INTO qi; b_items=array_append(b_items,qi);
 INSERT INTO quotation_option_item SELECT opta,unnest(common_items||a_items);
 INSERT INTO quotation_option_item SELECT optb,unnest(common_items||b_items);
 INSERT INTO quotation_term(quotation_id,term_type,content,language_code,item_order) VALUES
 (q,'INCLUSION','Transport package, 2 hotel nights, listed dinner, entry assistance and attraction tickets.','en',1),
 (q,'EXCLUSION','Other meals, drinks and unlisted services are excluded.','en',2),
 (q,'FOC','1 FOC participant; supplier waiver differs by service as recorded in each line.','en',3),
 (q,'SINGLE_ROOM','USD 80 published supplement; not included in current package total.','en',4);
 INSERT INTO estimate_category(code,name,entry_type) VALUES
 ('ACCOMMODATION','Accommodation','COST'),('TRANSPORT','Transport','COST'),('VISA','Visa','COST'),
 ('DINING','Dining','COST'),('ATTRACTION','Attractions','COST'),('OTHER','Other','COST'),('RECEIPT','Estimated receipts','RECEIPT')
 ON CONFLICT(code) DO NOTHING;
 -- Recording SENT does not deliver an email; it only saves a public snapshot.
 PERFORM bbk_travel.send_quotation(q);
 eid=bbk_travel.generate_cost_estimate(q,'DEMO-RP3-CE001');

 -- Same tour, second quotation version/draft: its independent price snapshot.
 INSERT INTO quotation(tour_id,partner_agent_id,market_segment_id,created_by,quotation_number,version_number,
 start_date,end_date,paying_guest_count,foc_guest_count,currency_code,exchange_rate_base_currency,exchange_rate,valid_until)
 VALUES(tour_id,partner,segment,uv,'DEMO-RP3-Q001',2,(DATE '2026-12-10' + shift),(DATE '2026-12-12' + shift),20,1,'USD','VND',26000,(DATE '2026-12-01' + shift)) RETURNING id INTO quote2;
 INSERT INTO quotation_item(quotation_id,tour_item_id,service_price_id,item_order,name,description,quantity,unit,
 cost_quantity,sale_quantity,source_unit_price,source_currency_code,conversion_rate,cost_unit_price,unit_price,currency_code)
 SELECT quote2,tour_item_id,service_price_id,item_order,name,description,quantity,unit,
 cost_quantity,sale_quantity,source_unit_price,source_currency_code,conversion_rate,cost_unit_price,unit_price+1,currency_code
 FROM bbk_travel.v_active_quotation_items WHERE quotation_id=q;
 -- Preserve per-service supplier FOC values on the draft version too.
 UPDATE quotation_item dst SET supplier_foc_quantity=src.supplier_foc_quantity
 FROM quotation_item src WHERE dst.quotation_id=quote2 AND src.quotation_id=q AND dst.tour_item_id=src.tour_item_id;
 RAISE NOTICE 'Seeded Q001 v1: sell USD 4208; cost USD 3465; 20 paying + 1 FOC. Alternative B sell USD 5208.';
END $$;
COMMIT;

SELECT quotation_number,version_number,status,total_cost_amount,total_amount,price_per_person
FROM bbk_travel.quotation WHERE quotation_number='DEMO-RP3-Q001' ORDER BY version_number;
SELECT * FROM bbk_travel.v_quotation_option_totals
WHERE quotation_id=(SELECT id FROM bbk_travel.quotation WHERE quotation_number='DEMO-RP3-Q001' AND version_number=1);
SELECT * FROM bbk_travel.v_cost_estimate_summary WHERE estimate_number='DEMO-RP3-CE001';
