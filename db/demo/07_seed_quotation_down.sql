-- Gỡ dữ liệu demo báo giá (namespace DEMO-BG-*). Xoá theo thứ tự ngược phụ thuộc.
-- Báo giá đã gửi bị trigger chặn sửa/xoá qua đường thường → tạm tắt trigger trong transaction.
--   docker compose exec -T db psql -U bbk -d bbk_travel -v ON_ERROR_STOP=1 < db/demo/07_seed_quotation_down.sql
BEGIN;
SET LOCAL search_path = bbk_travel, public;
SET LOCAL session_replication_role = replica;   -- bỏ qua trigger guard_*/audit trong lúc dọn

DO $down$
DECLARE
  qs BIGINT[];
  tours BIGINT[];
  sups BIGINT[];
BEGIN
  SELECT COALESCE(array_agg(id), '{}') INTO qs FROM quotation WHERE quotation_number LIKE 'DEMO-BG-%';
  SELECT COALESCE(array_agg(id), '{}') INTO tours FROM tour WHERE code LIKE 'DEMO-BG-%';
  SELECT COALESCE(array_agg(id), '{}') INTO sups FROM supplier WHERE code LIKE 'DEMO-BG-%';

  DELETE FROM cost_estimate_line WHERE cost_estimate_id IN (SELECT id FROM cost_estimate WHERE quotation_id = ANY(qs));
  DELETE FROM cost_estimate WHERE quotation_id = ANY(qs);
  DELETE FROM pricing_rule_application WHERE quotation_id = ANY(qs);
  DELETE FROM quotation_option_item WHERE quotation_option_id IN (SELECT id FROM quotation_option WHERE quotation_id = ANY(qs));
  DELETE FROM quotation_option WHERE quotation_id = ANY(qs);
  DELETE FROM quotation_term WHERE quotation_id = ANY(qs);
  DELETE FROM quotation_pax_tier WHERE quotation_id = ANY(qs);
  DELETE FROM quotation_item WHERE quotation_id = ANY(qs);
  DELETE FROM quotation_status_history WHERE quotation_id = ANY(qs);  -- FK ON DELETE RESTRICT
  DELETE FROM quotation WHERE id = ANY(qs);

  DELETE FROM tour_item WHERE tour_day_id IN (SELECT id FROM tour_day WHERE tour_id = ANY(tours));
  DELETE FROM tour_day WHERE tour_id = ANY(tours);
  DELETE FROM tour WHERE id = ANY(tours);
  DELETE FROM tour_request WHERE request_code LIKE 'DEMO-BG-%';

  DELETE FROM service_price WHERE
       room_type_id     IN (SELECT rt.id FROM room_type rt JOIN hotel h ON h.id = rt.hotel_id WHERE h.supplier_id = ANY(sups))
    OR vehicle_route_id IN (SELECT id FROM vehicle_route WHERE supplier_id = ANY(sups))
    OR visa_service_id  IN (SELECT id FROM visa_service WHERE supplier_id = ANY(sups))
    OR menu_package_id  IN (SELECT mp.id FROM menu_package mp JOIN restaurant r ON r.id = mp.restaurant_id WHERE r.supplier_id = ANY(sups))
    OR ticket_type_id   IN (SELECT tt.id FROM ticket_type tt JOIN attraction a ON a.id = tt.attraction_id WHERE a.supplier_id = ANY(sups));
  DELETE FROM contract_addendum WHERE price_contract_id IN (SELECT id FROM price_contract WHERE supplier_id = ANY(sups));
  DELETE FROM price_contract WHERE supplier_id = ANY(sups);

  DELETE FROM room_type WHERE hotel_id IN (SELECT id FROM hotel WHERE supplier_id = ANY(sups));
  DELETE FROM hotel WHERE supplier_id = ANY(sups);
  DELETE FROM vehicle_route WHERE supplier_id = ANY(sups);
  DELETE FROM vehicle_type WHERE name LIKE '%DEMO-BG%';
  DELETE FROM menu_package WHERE restaurant_id IN (SELECT id FROM restaurant WHERE supplier_id = ANY(sups));
  DELETE FROM restaurant WHERE supplier_id = ANY(sups);
  DELETE FROM ticket_type WHERE attraction_id IN (SELECT id FROM attraction WHERE supplier_id = ANY(sups));
  DELETE FROM attraction WHERE supplier_id = ANY(sups);
  DELETE FROM visa_service WHERE supplier_id = ANY(sups);
  DELETE FROM visa_type WHERE code LIKE 'DEMO-BG-%';
  DELETE FROM supplier_contact WHERE supplier_id = ANY(sups);
  DELETE FROM supplier WHERE id = ANY(sups);

  DELETE FROM partner_agent WHERE code LIKE 'DEMO-BG-%';
  DELETE FROM reference_history WHERE reference_id IN (SELECT id FROM reference WHERE code LIKE 'DEMO-BG-%');
  DELETE FROM reference WHERE code LIKE 'DEMO-BG-%';

  RAISE NOTICE 'Đã gỡ dữ liệu demo báo giá DEMO-BG-*.';
END
$down$;

COMMIT;
