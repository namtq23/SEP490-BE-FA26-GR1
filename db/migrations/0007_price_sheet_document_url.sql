-- Up Migration
-- File bảng giá do NCC gửi về (PDF/ảnh trên Cloudinary) — người nhập mở cạnh ma trận giá để gõ theo.
-- Tách khỏi price_contract.document_url: cột đó giữ bản scan hợp đồng, mỗi mùa/phiên bản bảng giá có file riêng.
-- Nullable: bảng giá nhập tay không cần file; TEXT theo đúng price_contract.document_url.
ALTER TABLE bbk_travel.price_sheet
  ADD COLUMN IF NOT EXISTS document_url TEXT;

-- Down Migration
ALTER TABLE bbk_travel.price_sheet DROP COLUMN IF EXISTS document_url;
