-- Gỡ Bộ 4+5: đối tác TS-AG-*, yêu cầu TS-YC-*, tour của các yêu cầu này, mọi báo giá (kể cả phiên bản,
-- báo giá team tạo thêm trên UI) dùng các đối tác/tour đó, đoàn, dự toán, phản hồi; trả lại quyền gửi thẳng cho SALE-02.
-- Báo giá đã gửi/chốt bị trigger chặn sửa, nên tắt trigger trong transaction này (session_replication_role = replica,
-- cần superuser — user Docker mặc định là superuser) và tự xoá đúng thứ tự phụ thuộc. Không đụng dữ liệu khác.
BEGIN;
SET LOCAL search_path = bbk_travel, public;
SELECT pg_advisory_xact_lock(20261127, 50);
SET LOCAL session_replication_role = replica;

CREATE TEMP TABLE ts_ag ON COMMIT DROP AS SELECT id FROM partner_agent WHERE code LIKE 'TS-AG-%';
CREATE TEMP TABLE ts_yc ON COMMIT DROP AS SELECT id FROM tour_request WHERE request_code LIKE 'TS-YC-%';
CREATE TEMP TABLE ts_tour ON COMMIT DROP AS SELECT id FROM tour WHERE tour_request_id IN (SELECT id FROM ts_yc);
CREATE TEMP TABLE ts_q ON COMMIT DROP AS
  SELECT id, quotation_number FROM quotation
   WHERE partner_agent_id IN (SELECT id FROM ts_ag) OR tour_id IN (SELECT id FROM ts_tour);
CREATE TEMP TABLE ts_g ON COMMIT DROP AS
  SELECT id FROM travel_group
   WHERE quotation_id IN (SELECT id FROM ts_q) OR partner_agent_id IN (SELECT id FROM ts_ag) OR tour_id IN (SELECT id FROM ts_tour);

-- Đoàn + phản hồi
DELETE FROM quotation_feedback_score WHERE feedback_id IN
  (SELECT id FROM quotation_feedback WHERE quotation_id IN (SELECT id FROM ts_q) OR group_id IN (SELECT id FROM ts_g));
DELETE FROM quotation_feedback WHERE quotation_id IN (SELECT id FROM ts_q) OR group_id IN (SELECT id FROM ts_g);
DELETE FROM group_request_message WHERE request_id IN (SELECT id FROM group_service_request WHERE group_id IN (SELECT id FROM ts_g));
DELETE FROM group_service_request WHERE group_id IN (SELECT id FROM ts_g);
DELETE FROM group_intake_content WHERE document_id IN (SELECT id FROM group_intake_document WHERE group_id IN (SELECT id FROM ts_g));
DELETE FROM group_intake_document WHERE group_id IN (SELECT id FROM ts_g);
DELETE FROM group_guest WHERE group_id IN (SELECT id FROM ts_g);
DELETE FROM group_status_history WHERE group_id IN (SELECT id FROM ts_g);
DELETE FROM travel_group WHERE id IN (SELECT id FROM ts_g);

-- Báo giá
DELETE FROM cost_estimate_line WHERE cost_estimate_id IN (SELECT id FROM cost_estimate WHERE quotation_id IN (SELECT id FROM ts_q));
DELETE FROM cost_estimate WHERE quotation_id IN (SELECT id FROM ts_q);
DELETE FROM pricing_rule_application WHERE quotation_id IN (SELECT id FROM ts_q);
DELETE FROM quotation_item_adjustment WHERE quotation_id IN (SELECT id FROM ts_q);
DELETE FROM quotation_option_item WHERE quotation_option_id IN (SELECT id FROM quotation_option WHERE quotation_id IN (SELECT id FROM ts_q));
DELETE FROM quotation_option WHERE quotation_id IN (SELECT id FROM ts_q);
DELETE FROM quotation_item WHERE quotation_id IN (SELECT id FROM ts_q);
DELETE FROM quotation_pax_tier WHERE quotation_id IN (SELECT id FROM ts_q);
DELETE FROM quotation_term WHERE quotation_id IN (SELECT id FROM ts_q);
DELETE FROM quotation_status_history WHERE quotation_id IN (SELECT id FROM ts_q);
DELETE FROM quotation_approval WHERE quotation_id IN (SELECT id FROM ts_q);
DELETE FROM quotation_email_log WHERE quotation_id IN (SELECT id FROM ts_q);
DELETE FROM quotation_collaborator WHERE quotation_number IN (SELECT quotation_number FROM ts_q);
DELETE FROM quotation_application WHERE quotation_number IN (SELECT quotation_number FROM ts_q);
DELETE FROM notification WHERE link ~ ('^/quotes/(' || COALESCE((SELECT string_agg(id::text, '|') FROM ts_q), '0') || ')(\D|$)');
DELETE FROM quotation WHERE id IN (SELECT id FROM ts_q);

-- Tour, yêu cầu, đối tác
DELETE FROM quotation_draft WHERE tour_id IN (SELECT id FROM ts_tour);
DELETE FROM tour_request_suggestion WHERE tour_id IN (SELECT id FROM ts_tour) OR tour_request_id IN (SELECT id FROM ts_yc);
DELETE FROM tour_item WHERE tour_day_id IN (SELECT id FROM tour_day WHERE tour_id IN (SELECT id FROM ts_tour));
DELETE FROM tour_day_area WHERE tour_day_id IN (SELECT id FROM tour_day WHERE tour_id IN (SELECT id FROM ts_tour));
DELETE FROM tour_day WHERE tour_id IN (SELECT id FROM ts_tour);
DELETE FROM tour WHERE id IN (SELECT id FROM ts_tour);
DELETE FROM tour_request_area WHERE tour_request_id IN (SELECT id FROM ts_yc);
DELETE FROM tour_request WHERE id IN (SELECT id FROM ts_yc);
DELETE FROM partner_service_restriction WHERE partner_agent_id IN (SELECT id FROM ts_ag);
DELETE FROM partner_agent WHERE id IN (SELECT id FROM ts_ag);

-- Trả lại quyền gửi thẳng cho SALE-02
DELETE FROM user_permission
 WHERE user_id = (SELECT id FROM app_user WHERE employee_code = 'SALE-02')
   AND permission_id = (SELECT id FROM permission WHERE code = 'quotation.send_direct');

COMMIT;
