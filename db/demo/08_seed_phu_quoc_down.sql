-- Gỡ dữ liệu demo Phú Quốc của 08_seed_phu_quoc.sql (mã NCC DEMO-PQ-*).
-- Báo giá / bảng giá đã dùng các NCC này sẽ chặn xoá (khoá ngoại) → xoá báo giá demo trước, hoặc giữ lại.
-- Không xoá mùa DONG2627 (07_seed_quote_features.sql cũng dùng).
SET search_path = bbk_travel;

BEGIN;

DELETE FROM service_price p
 USING price_contract c, supplier s
 WHERE p.price_contract_id = c.id AND c.supplier_id = s.id AND s.code LIKE 'DEMO-PQ-%';

DELETE FROM price_sheet ps USING supplier s WHERE ps.supplier_id = s.id AND s.code LIKE 'DEMO-PQ-%';
DELETE FROM price_contract c USING supplier s WHERE c.supplier_id = s.id AND s.code LIKE 'DEMO-PQ-%';

DELETE FROM room_type rt USING hotel h, supplier s
 WHERE rt.hotel_id = h.id AND h.supplier_id = s.id AND s.code LIKE 'DEMO-PQ-%';
DELETE FROM hotel h USING supplier s WHERE h.supplier_id = s.id AND s.code LIKE 'DEMO-PQ-%';

DELETE FROM ticket_type t USING attraction a, supplier s
 WHERE t.attraction_id = a.id AND a.supplier_id = s.id AND s.code LIKE 'DEMO-PQ-%';
DELETE FROM attraction a USING supplier s WHERE a.supplier_id = s.id AND s.code LIKE 'DEMO-PQ-%';

DELETE FROM menu_package mp USING restaurant r, supplier s
 WHERE mp.restaurant_id = r.id AND r.supplier_id = s.id AND s.code LIKE 'DEMO-PQ-%';
DELETE FROM restaurant r USING supplier s WHERE r.supplier_id = s.id AND s.code LIKE 'DEMO-PQ-%';

DELETE FROM vehicle_route vr USING supplier s WHERE vr.supplier_id = s.id AND s.code LIKE 'DEMO-PQ-%';

DELETE FROM supplier WHERE code LIKE 'DEMO-PQ-%';

COMMIT;
