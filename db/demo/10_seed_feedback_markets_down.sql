-- Remove only DEMO-AIT fixture rows; QF dependencies are intentionally retained.
BEGIN;
SET LOCAL search_path=bbk_travel,public;
DO $$ BEGIN
 IF current_database() !~ '(_test|_demo)$' THEN RAISE EXCEPTION 'AIT cleanup requires isolated test/demo database'; END IF;
END $$;
DELETE FROM ai_index_job WHERE source_type='FEEDBACK_OPINION'
 AND source_id IN (SELECT id FROM quotation WHERE quotation_number LIKE 'DEMO-AIT-Q%');
DELETE FROM travel_group WHERE quotation_id IN (SELECT id FROM quotation WHERE quotation_number LIKE 'DEMO-AIT-Q%');
-- DB chặn xoá báo giá (chỉ cho deleted_at/archived_at). Báo giá demo kéo theo tour DEMO-AIT-A và thị trường
-- IN/CN nên phải xoá hẳn: tạm tắt đúng các trigger chặn của nhóm báo giá trong transaction này rồi bật lại.
-- Chỉ chạy được trên DB _test/_demo (kiểm tra ở đầu file); lỗi giữa chừng thì ROLLBACK trả trigger về như cũ.
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['quotation:guard_quotation','quotation_item:guard_quote_child',
   'quotation_item_adjustment:guard_quote_child','quotation_option:guard_quote_child',
   'quotation_option_item:guard_quote_child','quotation_pax_tier:guard_quote_child',
   'quotation_term:guard_quote_child','quotation_status_history:guard_quotation_status_history'] LOOP
  EXECUTE format('ALTER TABLE bbk_travel.%I DISABLE TRIGGER %I', split_part(t, ':', 1), split_part(t, ':', 2));
 END LOOP;
 CREATE TEMP TABLE demo_ait_q ON COMMIT DROP AS
  SELECT id, quotation_number FROM bbk_travel.quotation WHERE quotation_number LIKE 'DEMO-AIT-Q%';
 DELETE FROM bbk_travel.quotation_status_history WHERE quotation_id IN (SELECT id FROM demo_ait_q);
 DELETE FROM bbk_travel.cost_estimate WHERE quotation_id IN (SELECT id FROM demo_ait_q);
 DELETE FROM bbk_travel.pricing_rule_application WHERE quotation_id IN (SELECT id FROM demo_ait_q);
 DELETE FROM bbk_travel.quotation_application WHERE quotation_number IN (SELECT quotation_number FROM demo_ait_q);
 DELETE FROM bbk_travel.quotation_option WHERE quotation_id IN (SELECT id FROM demo_ait_q);
 DELETE FROM bbk_travel.quotation_item WHERE quotation_id IN (SELECT id FROM demo_ait_q);
 DELETE FROM bbk_travel.quotation_term WHERE quotation_id IN (SELECT id FROM demo_ait_q);
 DELETE FROM bbk_travel.quotation WHERE id IN (SELECT id FROM demo_ait_q);
 -- Như seed 07: báo giá/tour khác (vd do E2E tạo) đã chụp giá demo vào dòng thì giữ dòng, chỉ bỏ liên kết tới giá sắp xoá
 -- (dòng lấy từ kho giá chuyển thành ESTIMATE vì CHECK bắt REPOSITORY phải có service_price_id).
 UPDATE bbk_travel.quotation_item SET service_price_id = NULL,
  price_source = CASE WHEN price_source = 'REPOSITORY' THEN 'ESTIMATE' ELSE price_source END WHERE service_price_id IN
  (SELECT p.id FROM bbk_travel.service_price p JOIN bbk_travel.price_contract c ON c.id = p.price_contract_id
   WHERE c.contract_number IN ('DEMO-AIT-VEG-2027','DEMO-AIT-TRANGAN-2027','DEMO-AIT-TAMCOC-2027','DEMO-AIT-NINH-HOTEL-2027'));
 UPDATE bbk_travel.tour_item SET service_price_id = NULL WHERE service_price_id IN
  (SELECT p.id FROM bbk_travel.service_price p JOIN bbk_travel.price_contract c ON c.id = p.price_contract_id
   WHERE c.contract_number IN ('DEMO-AIT-VEG-2027','DEMO-AIT-TRANGAN-2027','DEMO-AIT-TAMCOC-2027','DEMO-AIT-NINH-HOTEL-2027'));
 SET CONSTRAINTS ALL IMMEDIATE; -- chạy hết trigger hoãn trước khi ALTER TABLE bật lại
 FOREACH t IN ARRAY ARRAY['quotation:guard_quotation','quotation_item:guard_quote_child',
   'quotation_item_adjustment:guard_quote_child','quotation_option:guard_quote_child',
   'quotation_option_item:guard_quote_child','quotation_pax_tier:guard_quote_child',
   'quotation_term:guard_quote_child','quotation_status_history:guard_quotation_status_history'] LOOP
  EXECUTE format('ALTER TABLE bbk_travel.%I ENABLE TRIGGER %I', split_part(t, ':', 1), split_part(t, ':', 2));
 END LOOP;
END $$;
-- Drafts and AI-applied copies (DEMO-AIT-A-BS<n>) created from the fixture.
DELETE FROM itinerary_draft WHERE base_tour_id IN (SELECT id FROM tour WHERE code='DEMO-AIT-A' OR code LIKE 'DEMO-AIT-A-BS%')
 OR applied_tour_id IN (SELECT id FROM tour WHERE code LIKE 'DEMO-AIT-A-BS%');
-- Ý kiến/gợi ý của báo giá khác (vd do E2E tạo) có thể trỏ tới tour demo: bỏ liên kết trước khi xoá tour.
UPDATE feedback_opinion SET template_tour_id = NULL WHERE template_tour_id IN (SELECT id FROM tour WHERE code='DEMO-AIT-A' OR code LIKE 'DEMO-AIT-A-BS%' OR code LIKE 'QG-%-DEMO-AIT-%');
UPDATE feedback_opinion SET root_tour_id = NULL WHERE root_tour_id IN (SELECT id FROM tour WHERE code='DEMO-AIT-A' OR code LIKE 'DEMO-AIT-A-BS%' OR code LIKE 'QG-%-DEMO-AIT-%');
DELETE FROM tour_request_suggestion WHERE tour_id IN (SELECT id FROM tour WHERE code='DEMO-AIT-A' OR code LIKE 'DEMO-AIT-A-BS%' OR code LIKE 'QG-%-DEMO-AIT-%');
DELETE FROM tour_item WHERE tour_day_id IN (SELECT id FROM tour_day WHERE tour_id IN
 (SELECT id FROM tour WHERE code='DEMO-AIT-A' OR code LIKE 'DEMO-AIT-A-BS%' OR code LIKE 'QG-%-DEMO-AIT-%'));
DELETE FROM tour_day WHERE tour_id IN (SELECT id FROM tour WHERE code='DEMO-AIT-A' OR code LIKE 'DEMO-AIT-A-BS%' OR code LIKE 'QG-%-DEMO-AIT-%');
DELETE FROM tour WHERE code LIKE 'QG-%-DEMO-AIT-%' OR code LIKE 'DEMO-AIT-A-BS%';
DELETE FROM tour WHERE code='DEMO-AIT-A';
-- Thị trường demo chỉ xoá khi không còn yêu cầu, báo giá, giá, phản hồi, ý kiến hay nháp nào khác dùng tới.
CREATE TEMP TABLE demo_ait_market ON COMMIT DROP AS
 SELECT s.id FROM market_segment s WHERE s.code IN ('DEMO-AIT-IN','DEMO-AIT-CN')
  AND NOT EXISTS (SELECT 1 FROM tour_request r WHERE r.market_segment_id = s.id)
  AND NOT EXISTS (SELECT 1 FROM quotation q WHERE q.market_segment_id = s.id)
  AND NOT EXISTS (SELECT 1 FROM service_price p WHERE p.market_segment_id = s.id)
  AND NOT EXISTS (SELECT 1 FROM price_sheet_cell c WHERE c.market_segment_id = s.id)
  AND NOT EXISTS (SELECT 1 FROM quotation_feedback f WHERE f.market_segment_id = s.id)
  AND NOT EXISTS (SELECT 1 FROM feedback_opinion o WHERE o.market_segment_id = s.id)
  AND NOT EXISTS (SELECT 1 FROM itinerary_draft d WHERE d.market_segment_id = s.id);
DELETE FROM market_preference_stat WHERE market_segment_id IN (SELECT id FROM demo_ait_market);
DELETE FROM market_segment WHERE id IN (SELECT id FROM demo_ait_market);
-- Như seed 07: dịch vụ còn được tour khác (vd tour do E2E/áp dụng nháp tạo) dùng thì giữ lại; NCC còn dịch vụ thì
-- chuyển INACTIVE thay vì xoá. Giá và hợp đồng demo luôn xoá (dòng báo giá/tour đã bỏ liên kết ở trên).
DELETE FROM service_tag WHERE (target_type='RESTAURANT' AND target_id IN (SELECT id FROM restaurant WHERE supplier_id IN (SELECT id FROM supplier WHERE code IN ('DEMO-AIT-VEG','DEMO-AIT-TRANGAN','DEMO-AIT-TAMCOC','DEMO-AIT-NINH-HOTEL'))))
 OR (target_type='MENU_PACKAGE' AND target_id IN (SELECT mp.id FROM menu_package mp JOIN restaurant r ON r.id=mp.restaurant_id WHERE r.supplier_id IN (SELECT id FROM supplier WHERE code IN ('DEMO-AIT-VEG','DEMO-AIT-TRANGAN','DEMO-AIT-TAMCOC','DEMO-AIT-NINH-HOTEL'))))
 OR (target_type='ATTRACTION' AND target_id IN (SELECT id FROM attraction WHERE supplier_id IN (SELECT id FROM supplier WHERE code IN ('DEMO-AIT-VEG','DEMO-AIT-TRANGAN','DEMO-AIT-TAMCOC','DEMO-AIT-NINH-HOTEL'))))
 OR (target_type='HOTEL' AND target_id IN (SELECT id FROM hotel WHERE supplier_id IN (SELECT id FROM supplier WHERE code IN ('DEMO-AIT-VEG','DEMO-AIT-TRANGAN','DEMO-AIT-TAMCOC','DEMO-AIT-NINH-HOTEL'))));
DELETE FROM service_price WHERE price_contract_id IN (SELECT id FROM price_contract WHERE supplier_id IN (SELECT id FROM supplier WHERE code IN ('DEMO-AIT-VEG','DEMO-AIT-TRANGAN','DEMO-AIT-TAMCOC','DEMO-AIT-NINH-HOTEL')));
DELETE FROM price_contract WHERE supplier_id IN (SELECT id FROM supplier WHERE code IN ('DEMO-AIT-VEG','DEMO-AIT-TRANGAN','DEMO-AIT-TAMCOC','DEMO-AIT-NINH-HOTEL'));
DELETE FROM menu_package WHERE restaurant_id IN (SELECT id FROM restaurant WHERE supplier_id IN (SELECT id FROM supplier WHERE code IN ('DEMO-AIT-VEG','DEMO-AIT-TRANGAN','DEMO-AIT-TAMCOC','DEMO-AIT-NINH-HOTEL')))
 AND NOT EXISTS (SELECT 1 FROM tour_item ti WHERE ti.menu_package_id = menu_package.id)
 AND NOT EXISTS (SELECT 1 FROM price_sheet_cell c WHERE c.menu_package_id = menu_package.id);
DELETE FROM restaurant WHERE supplier_id IN (SELECT id FROM supplier WHERE code IN ('DEMO-AIT-VEG','DEMO-AIT-TRANGAN','DEMO-AIT-TAMCOC','DEMO-AIT-NINH-HOTEL'))
 AND NOT EXISTS (SELECT 1 FROM menu_package mp WHERE mp.restaurant_id = restaurant.id)
 AND NOT EXISTS (SELECT 1 FROM partner_service_restriction x WHERE x.restaurant_id = restaurant.id);
DELETE FROM ticket_type WHERE attraction_id IN (SELECT id FROM attraction WHERE supplier_id IN (SELECT id FROM supplier WHERE code IN ('DEMO-AIT-VEG','DEMO-AIT-TRANGAN','DEMO-AIT-TAMCOC','DEMO-AIT-NINH-HOTEL')))
 AND NOT EXISTS (SELECT 1 FROM tour_item ti WHERE ti.ticket_type_id = ticket_type.id)
 AND NOT EXISTS (SELECT 1 FROM price_sheet_cell c WHERE c.ticket_type_id = ticket_type.id);
DELETE FROM attraction WHERE supplier_id IN (SELECT id FROM supplier WHERE code IN ('DEMO-AIT-VEG','DEMO-AIT-TRANGAN','DEMO-AIT-TAMCOC','DEMO-AIT-NINH-HOTEL'))
 AND NOT EXISTS (SELECT 1 FROM ticket_type tt WHERE tt.attraction_id = attraction.id);
DELETE FROM room_type WHERE hotel_id IN (SELECT id FROM hotel WHERE supplier_id IN (SELECT id FROM supplier WHERE code IN ('DEMO-AIT-VEG','DEMO-AIT-TRANGAN','DEMO-AIT-TAMCOC','DEMO-AIT-NINH-HOTEL')))
 AND NOT EXISTS (SELECT 1 FROM tour_item ti WHERE ti.room_type_id = room_type.id)
 AND NOT EXISTS (SELECT 1 FROM price_sheet_cell c WHERE c.room_type_id = room_type.id);
DELETE FROM hotel WHERE supplier_id IN (SELECT id FROM supplier WHERE code IN ('DEMO-AIT-VEG','DEMO-AIT-TRANGAN','DEMO-AIT-TAMCOC','DEMO-AIT-NINH-HOTEL'))
 AND NOT EXISTS (SELECT 1 FROM room_type rt WHERE rt.hotel_id = hotel.id);
UPDATE supplier SET status = 'INACTIVE' WHERE id IN (SELECT id FROM supplier WHERE code IN ('DEMO-AIT-VEG','DEMO-AIT-TRANGAN','DEMO-AIT-TAMCOC','DEMO-AIT-NINH-HOTEL'))
 AND (EXISTS (SELECT 1 FROM restaurant r WHERE r.supplier_id = supplier.id)
  OR EXISTS (SELECT 1 FROM attraction a WHERE a.supplier_id = supplier.id)
  OR EXISTS (SELECT 1 FROM hotel h WHERE h.supplier_id = supplier.id));
DELETE FROM supplier WHERE id IN (SELECT id FROM supplier WHERE code IN ('DEMO-AIT-VEG','DEMO-AIT-TRANGAN','DEMO-AIT-TAMCOC','DEMO-AIT-NINH-HOTEL'))
 AND NOT EXISTS (SELECT 1 FROM restaurant r WHERE r.supplier_id = supplier.id)
 AND NOT EXISTS (SELECT 1 FROM attraction a WHERE a.supplier_id = supplier.id)
 AND NOT EXISTS (SELECT 1 FROM hotel h WHERE h.supplier_id = supplier.id)
 AND NOT EXISTS (SELECT 1 FROM price_sheet ps WHERE ps.supplier_id = supplier.id)
 AND NOT EXISTS (SELECT 1 FROM pricing_rule pr WHERE pr.supplier_id = supplier.id);
COMMIT;
