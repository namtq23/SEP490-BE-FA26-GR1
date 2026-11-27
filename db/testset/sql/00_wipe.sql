-- TESTSET 00 — Xoá toàn bộ dữ liệu nghiệp vụ trên DB LOCAL để nạp bộ testset.
-- GIỮ: danh mục hệ thống do migration tạo (role, permission, department thật, star_tier, contract_kind,
--       country, 34 tỉnh, vehicle_region, vehicle_type, estimate_category, feedback_criterion,
--       survey_criteria, pricing_event + pricing_event_range, reference MARGIN_FLOOR_PCT)
--       và 10 tài khoản dev (db/seed).
-- XOÁ: mọi thứ còn lại, kể cả audit_log và dữ liệu AI (chạy `npm run ai:reindex` sau khi nạp).
-- KHÔNG chạy trên môi trường thật. Chụp snapshot trước: node scripts/db-testset.mjs snapshot
BEGIN;
SET LOCAL search_path = bbk_travel, public;

-- Chỉ TRUNCATE bảng đang có: DB ở nhánh khác có thể thiếu/thừa bảng (vd ai_conversation chỉ có khi đã
-- merge UC AI-02), nên bảng chưa tồn tại thì bỏ qua thay vì làm hỏng cả lệnh.
DO $$
DECLARE names TEXT;
BEGIN
  SELECT string_agg(format('bbk_travel.%I', t), ', ') INTO names
    FROM unnest(ARRAY[
    -- AI + nhật ký
    'ai_call_log',
    'ai_conversation',
    'ai_message',
    'ai_index_job',
    'knowledge_chunk',
    'audit_log',
    'notification',
    -- Báo giá, dự toán, phản hồi
    'quotation_feedback_score',
    'quotation_feedback',
    'feedback_form',
    'survey_scores',
    'surveys',
    'quotation_email_log',
    'quotation_approval',
    'quotation_collaborator',
    'quotation_draft',
    'quotation_status_history',
    'quotation_application',
    'quotation_term',
    'quotation_pax_tier',
    'quotation_option_item',
    'quotation_option',
    'quotation_item_adjustment',
    'quotation_item',
    'cost_estimate_line',
    'cost_estimate',
    'quotation',
    'reference_no',
    'reference_history',
    -- Đoàn
    'group_guest',
    'group_intake_content',
    'group_intake_document',
    'group_request_message',
    'group_service_request',
    'group_status_history',
    'travel_group',
    -- Tour, yêu cầu tour, đối tác
    'tour_item',
    'tour_day_area',
    'tour_day',
    'tour_request_suggestion',
    'tour_request_area',
    'tour',
    'tour_request',
    'partner_service_restriction',
    'partner_agent',
    -- Quy tắc giá (giữ pricing_event + pricing_event_range)
    'pricing_rule_application',
    'pricing_rule_condition',
    'pricing_rule',
    -- Giá, hợp đồng, NCC
    'service_price',
    'price_sheet_approval_history',
    'price_sheet_cell',
    'price_sheet',
    'contract_addendum',
    'price_contract',
    'internal_visa_rate_event',
    'internal_visa_rate',
    'visa_record',
    'visa_exemption',
    'visa_service',
    'visa_type',
    'ticket_type',
    'attraction',
    'menu_package',
    'restaurant',
    'vehicle_route',
    'room_type',
    'hotel',
    'supplier_contact',
    'supplier',
    -- Danh mục nghiệp vụ
    'season',
    'market_segment'
    ]) AS t
   WHERE to_regclass('bbk_travel.' || t) IS NOT NULL;
  EXECUTE 'TRUNCATE ' || names || ' RESTART IDENTITY';
END $$;

-- Tài khoản: chỉ giữ 10 tài khoản dev.
CREATE TEMP TABLE keep_user ON COMMIT DROP AS
  SELECT id FROM app_user WHERE employee_code IN
    ('QT-ADMIN','SALE-01','SALE-02','TQ-01','QL-LT','QL-XV','QL-NH','NV-LT','NV-XV','NV-NH');
DELETE FROM user_permission WHERE user_id NOT IN (SELECT id FROM keep_user);
DELETE FROM user_role       WHERE user_id NOT IN (SELECT id FROM keep_user);
DELETE FROM user_department WHERE user_id NOT IN (SELECT id FROM keep_user);
DELETE FROM app_user        WHERE id      NOT IN (SELECT id FROM keep_user);
UPDATE app_user SET address_id = NULL WHERE address_id IS NOT NULL;
DELETE FROM address;

-- Namespace DEMO-RP3 còn sót (role, bộ phận, tham số, địa bàn hư cấu).
DELETE FROM role_permission WHERE role_id IN (SELECT id FROM role WHERE code LIKE 'DEMO-%');
DELETE FROM role WHERE code LIKE 'DEMO-%';
DELETE FROM department WHERE code LIKE 'DEMO-%';
DELETE FROM reference WHERE code LIKE 'DEMO-%';
DELETE FROM administrative_area WHERE code LIKE 'DEMO-%' AND parent_id IS NOT NULL;
DELETE FROM administrative_area WHERE code LIKE 'DEMO-%';
DELETE FROM vehicle_type WHERE name LIKE 'DEMO-%';

-- Nhật ký của chính các lệnh DELETE trên.
TRUNCATE audit_log RESTART IDENTITY;

COMMIT;
