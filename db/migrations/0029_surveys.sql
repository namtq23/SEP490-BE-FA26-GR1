-- Up Migration
-- Migration 0029: Bảng khảo sát & đánh giá nhà cung cấp (surveys, survey_scores, survey_criteria)
SET LOCAL search_path = bbk_travel, public;

CREATE TABLE IF NOT EXISTS bbk_travel.survey_criteria (
  id SERIAL PRIMARY KEY,
  code VARCHAR(50) NOT NULL UNIQUE,
  name VARCHAR(200) NOT NULL,
  detail TEXT,
  weight INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true
);

INSERT INTO bbk_travel.survey_criteria (code, name, weight, sort_order) VALUES
  ('LOCATION', 'Vị trí', 15, 1),
  ('ROOM', 'Phòng', 20, 2),
  ('CLEAN', 'Vệ sinh', 15, 3),
  ('SERVICE', 'Dịch vụ', 15, 4),
  ('BREAKFAST', 'Ăn sáng', 10, 5),
  ('FACILITY', 'Tiện ích', 10, 6),
  ('SAFETY', 'An toàn', 5, 7),
  ('VALUE', 'Giá/chất lượng', 10, 8)
ON CONFLICT (code) DO NOTHING;

CREATE TABLE IF NOT EXISTS bbk_travel.surveys (
  id SERIAL PRIMARY KEY,
  supplier_id BIGINT NOT NULL REFERENCES bbk_travel.supplier(id) ON DELETE CASCADE,
  survey_date DATE NOT NULL,
  surveyor_id BIGINT NOT NULL REFERENCES bbk_travel.app_user(id),
  status VARCHAR(20) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'submitted', 'reviewed')),
  general_note TEXT,
  submitted_at TIMESTAMPTZ,
  reviewer_id BIGINT REFERENCES bbk_travel.app_user(id),
  reviewed_at TIMESTAMPTZ,
  review_comment TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_surveys_supplier_date ON bbk_travel.surveys(supplier_id, survey_date DESC);

CREATE TABLE IF NOT EXISTS bbk_travel.survey_scores (
  id SERIAL PRIMARY KEY,
  survey_id INTEGER NOT NULL REFERENCES bbk_travel.surveys(id) ON DELETE CASCADE,
  criterion_id VARCHAR(100) NOT NULL,
  criterion_name VARCHAR(200),
  criterion_detail TEXT,
  is_custom BOOLEAN NOT NULL DEFAULT false,
  score SMALLINT CHECK (score IS NULL OR (score >= 1 AND score <= 5)),
  note TEXT,
  UNIQUE (survey_id, criterion_id)
);

-- Down Migration
DROP TABLE IF EXISTS bbk_travel.survey_scores;
DROP TABLE IF EXISTS bbk_travel.surveys;
DROP TABLE IF EXISTS bbk_travel.survey_criteria;
