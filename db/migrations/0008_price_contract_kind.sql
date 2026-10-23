-- Up Migration
-- Loại HĐ / cờ đàm phán / ghi chú cho hợp đồng giá (BE-PRC-27).
-- Trước đây FE có 3 ô này nhưng phải khoá lại (API_LIMITED) vì DB không có cột để lưu.
-- Bổ sung 2 loại nghiệp vụ Lưu trú yêu cầu: PRINCIPLE (hợp đồng nguyên tắc — khung,
-- chưa có giá cụ thể) và OFFER (hợp đồng offer — bảng giá NCC chào cho từng mùa).
-- Mặc định ANNUAL để HĐ cũ không phải backfill; CHECK thay vì enum type theo đúng
-- phong cách các bảng khác trong 0001_baseline.sql.
ALTER TABLE bbk_travel.price_contract
  ADD COLUMN IF NOT EXISTS kind VARCHAR(20) NOT NULL DEFAULT 'ANNUAL';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'price_contract_kind_check' AND conrelid = 'bbk_travel.price_contract'::regclass
  ) THEN
    ALTER TABLE bbk_travel.price_contract ADD CONSTRAINT price_contract_kind_check
      CHECK (kind IN ('ANNUAL', 'SEASONAL', 'PROMOTION', 'PRINCIPLE', 'OFFER'));
  END IF;
END $$;

-- Đang đàm phán: bảng giá theo HĐ này chỉ lưu nháp, chưa gửi duyệt được
-- (service price_sheets đã đọc cờ này trong canSubmit).
ALTER TABLE bbk_travel.price_contract
  ADD COLUMN IF NOT EXISTS negotiating BOOLEAN NOT NULL DEFAULT FALSE;

-- Ghi chú tự do của người nhập (FE giới hạn 300 ký tự) — nullable vì phần lớn HĐ không ghi.
ALTER TABLE bbk_travel.price_contract
  ADD COLUMN IF NOT EXISTS note TEXT;

-- Down Migration
ALTER TABLE bbk_travel.price_contract DROP CONSTRAINT IF EXISTS price_contract_kind_check;
ALTER TABLE bbk_travel.price_contract DROP COLUMN IF EXISTS kind;
ALTER TABLE bbk_travel.price_contract DROP COLUMN IF EXISTS negotiating;
ALTER TABLE bbk_travel.price_contract DROP COLUMN IF EXISTS note;
