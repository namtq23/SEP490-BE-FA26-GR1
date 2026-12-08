-- Remove only DEMO-AIT fixture rows; QF dependencies are intentionally retained.
BEGIN;
SET LOCAL search_path=bbk_travel,public;
DO $$ BEGIN
 IF current_database() !~ '(_test|_demo)$' THEN RAISE EXCEPTION 'AIT cleanup requires isolated test/demo database'; END IF;
END $$;
DELETE FROM ai_index_job WHERE source_type='FEEDBACK_OPINION'
 AND source_id IN (SELECT id FROM quotation WHERE quotation_number LIKE 'DEMO-AIT-Q%');
DELETE FROM travel_group WHERE quotation_id IN (SELECT id FROM quotation WHERE quotation_number LIKE 'DEMO-AIT-Q%');
DELETE FROM quotation WHERE quotation_number LIKE 'DEMO-AIT-Q%';
-- Drafts and AI-applied copies (DEMO-AIT-A-BS<n>) created from the fixture.
DELETE FROM itinerary_draft WHERE base_tour_id IN (SELECT id FROM tour WHERE code='DEMO-AIT-A' OR code LIKE 'DEMO-AIT-A-BS%')
 OR applied_tour_id IN (SELECT id FROM tour WHERE code LIKE 'DEMO-AIT-A-BS%');
DELETE FROM tour_item WHERE tour_day_id IN (SELECT id FROM tour_day WHERE tour_id IN
 (SELECT id FROM tour WHERE code='DEMO-AIT-A' OR code LIKE 'DEMO-AIT-A-BS%' OR code LIKE 'QG-%-DEMO-AIT-%'));
DELETE FROM tour_day WHERE tour_id IN (SELECT id FROM tour WHERE code='DEMO-AIT-A' OR code LIKE 'DEMO-AIT-A-BS%' OR code LIKE 'QG-%-DEMO-AIT-%');
DELETE FROM tour WHERE code LIKE 'QG-%-DEMO-AIT-%' OR code LIKE 'DEMO-AIT-A-BS%';
DELETE FROM tour WHERE code='DEMO-AIT-A';
DELETE FROM market_preference_stat WHERE market_segment_id IN (SELECT id FROM market_segment WHERE code IN ('DEMO-AIT-IN','DEMO-AIT-CN'));
DELETE FROM market_segment WHERE code IN ('DEMO-AIT-IN','DEMO-AIT-CN');
DELETE FROM service_tag WHERE target_type='RESTAURANT' AND target_id IN
 (SELECT id FROM restaurant WHERE supplier_id IN (SELECT id FROM supplier WHERE code='DEMO-AIT-VEG'));
DELETE FROM service_price WHERE price_contract_id IN (SELECT id FROM price_contract WHERE contract_number='DEMO-AIT-VEG-2027');
DELETE FROM price_contract WHERE contract_number='DEMO-AIT-VEG-2027';
DELETE FROM menu_package WHERE restaurant_id IN (SELECT id FROM restaurant WHERE supplier_id IN (SELECT id FROM supplier WHERE code='DEMO-AIT-VEG'));
DELETE FROM restaurant WHERE supplier_id IN (SELECT id FROM supplier WHERE code='DEMO-AIT-VEG');
DELETE FROM supplier WHERE code='DEMO-AIT-VEG';
DELETE FROM service_tag WHERE target_type='ATTRACTION' AND target_id IN
 (SELECT id FROM attraction WHERE supplier_id IN (SELECT id FROM supplier WHERE code IN ('DEMO-AIT-TRANGAN','DEMO-AIT-TAMCOC')));
DELETE FROM service_price WHERE price_contract_id IN
 (SELECT id FROM price_contract WHERE contract_number IN ('DEMO-AIT-TRANGAN-2027','DEMO-AIT-TAMCOC-2027','DEMO-AIT-NINH-HOTEL-2027'));
DELETE FROM price_contract WHERE contract_number IN ('DEMO-AIT-TRANGAN-2027','DEMO-AIT-TAMCOC-2027','DEMO-AIT-NINH-HOTEL-2027');
DELETE FROM ticket_type WHERE attraction_id IN
 (SELECT id FROM attraction WHERE supplier_id IN (SELECT id FROM supplier WHERE code IN ('DEMO-AIT-TRANGAN','DEMO-AIT-TAMCOC')));
DELETE FROM attraction WHERE supplier_id IN (SELECT id FROM supplier WHERE code IN ('DEMO-AIT-TRANGAN','DEMO-AIT-TAMCOC'));
DELETE FROM room_type WHERE hotel_id IN (SELECT id FROM hotel WHERE supplier_id IN (SELECT id FROM supplier WHERE code='DEMO-AIT-NINH-HOTEL'));
DELETE FROM hotel WHERE supplier_id IN (SELECT id FROM supplier WHERE code='DEMO-AIT-NINH-HOTEL');
DELETE FROM supplier WHERE code IN ('DEMO-AIT-TRANGAN','DEMO-AIT-TAMCOC','DEMO-AIT-NINH-HOTEL');
COMMIT;
