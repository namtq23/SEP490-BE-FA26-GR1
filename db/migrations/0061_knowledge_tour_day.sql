-- Up Migration
-- BE-AIT-11 (§9.6): nguồn RAG TOUR_DAY — mỗi ngày của tour mẫu ACTIVE là một đoạn (source_id = id tour),
-- dùng làm gợi ý cấu trúc khi COMPOSE ghép lịch trình từ nhiều tour.
SET LOCAL search_path = bbk_travel, public;
ALTER TABLE bbk_travel.knowledge_chunk DROP CONSTRAINT IF EXISTS knowledge_chunk_source_type_check;
ALTER TABLE bbk_travel.knowledge_chunk ADD CONSTRAINT knowledge_chunk_source_type_check CHECK (source_type IN
  ('TOUR_TEMPLATE','QUOTATION_PROGRAM','CONTRACT_DOC','ADDENDUM_DOC','PRICE_SHEET_DOC',
   'SERVICE_CONDITION','SURVEY_NOTE','FEEDBACK_COMMENT','VISA_NOTE','TOUR_DAY'));

-- Down Migration
DELETE FROM bbk_travel.knowledge_chunk WHERE source_type = 'TOUR_DAY';
DELETE FROM bbk_travel.ai_index_job WHERE source_type = 'TOUR_DAY';
ALTER TABLE bbk_travel.knowledge_chunk DROP CONSTRAINT IF EXISTS knowledge_chunk_source_type_check;
ALTER TABLE bbk_travel.knowledge_chunk ADD CONSTRAINT knowledge_chunk_source_type_check CHECK (source_type IN
  ('TOUR_TEMPLATE','QUOTATION_PROGRAM','CONTRACT_DOC','ADDENDUM_DOC','PRICE_SHEET_DOC',
   'SERVICE_CONDITION','SURVEY_NOTE','FEEDBACK_COMMENT','VISA_NOTE'));
