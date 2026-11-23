-- Up Migration
-- Tên EN / 中文 của tài nguyên dịch vụ, dùng cho bản gửi khách song ngữ (UC-Q01).
-- Cột nullable: thiếu tên thì bản in dùng tên tiếng Việt và báo "chưa có bản dịch".
ALTER TABLE bbk_travel.supplier     ADD COLUMN IF NOT EXISTS name_en VARCHAR(255);
ALTER TABLE bbk_travel.hotel        ADD COLUMN IF NOT EXISTS name_en VARCHAR(255), ADD COLUMN IF NOT EXISTS name_zh VARCHAR(255);
ALTER TABLE bbk_travel.room_type    ADD COLUMN IF NOT EXISTS name_en VARCHAR(100), ADD COLUMN IF NOT EXISTS name_zh VARCHAR(100);
ALTER TABLE bbk_travel.restaurant   ADD COLUMN IF NOT EXISTS name_en VARCHAR(255), ADD COLUMN IF NOT EXISTS name_zh VARCHAR(255);
ALTER TABLE bbk_travel.menu_package ADD COLUMN IF NOT EXISTS name_en VARCHAR(255), ADD COLUMN IF NOT EXISTS name_zh VARCHAR(255);
ALTER TABLE bbk_travel.attraction   ADD COLUMN IF NOT EXISTS name_en VARCHAR(255), ADD COLUMN IF NOT EXISTS name_zh VARCHAR(255);
ALTER TABLE bbk_travel.ticket_type  ADD COLUMN IF NOT EXISTS name_en VARCHAR(100), ADD COLUMN IF NOT EXISTS name_zh VARCHAR(100);
ALTER TABLE bbk_travel.vehicle_route ADD COLUMN IF NOT EXISTS name_en VARCHAR(200), ADD COLUMN IF NOT EXISTS name_zh VARCHAR(200);
ALTER TABLE bbk_travel.visa_service ADD COLUMN IF NOT EXISTS name_en VARCHAR(200), ADD COLUMN IF NOT EXISTS name_zh VARCHAR(200);

-- Down Migration
ALTER TABLE bbk_travel.visa_service DROP COLUMN IF EXISTS name_en, DROP COLUMN IF EXISTS name_zh;
ALTER TABLE bbk_travel.vehicle_route DROP COLUMN IF EXISTS name_en, DROP COLUMN IF EXISTS name_zh;
ALTER TABLE bbk_travel.ticket_type  DROP COLUMN IF EXISTS name_en, DROP COLUMN IF EXISTS name_zh;
ALTER TABLE bbk_travel.attraction   DROP COLUMN IF EXISTS name_en, DROP COLUMN IF EXISTS name_zh;
ALTER TABLE bbk_travel.menu_package DROP COLUMN IF EXISTS name_en, DROP COLUMN IF EXISTS name_zh;
ALTER TABLE bbk_travel.restaurant   DROP COLUMN IF EXISTS name_en, DROP COLUMN IF EXISTS name_zh;
ALTER TABLE bbk_travel.room_type    DROP COLUMN IF EXISTS name_en, DROP COLUMN IF EXISTS name_zh;
ALTER TABLE bbk_travel.hotel        DROP COLUMN IF EXISTS name_en, DROP COLUMN IF EXISTS name_zh;
ALTER TABLE bbk_travel.supplier     DROP COLUMN IF EXISTS name_en;
