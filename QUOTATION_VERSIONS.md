# Phiên bản báo giá và bản đang áp dụng

- GET `/api/v1/quotations/:id/versions`: các phiên bản cùng mã, bản mới nhất và bản đang áp dụng.
- POST `/api/v1/quotations/:id/versions`: sao chép đúng bản đang xem sang Nháp mới, số tiếp theo trong nhóm. Không thay bản áp dụng, không sửa bản nguồn.
- POST `/api/v1/quotations/:id/apply`: chọn trực tiếp một bản CONFIRMED chưa lưu trữ/xoá; không sao chép hay đổi giá, nội dung, mốc gửi/chốt. Chọn lại cùng bản không tạo audit thay đổi giả.
- Xác nhận một bản sẽ chọn bản đó làm bản áp dụng, kể cả số phiên bản thấp hơn. Bản nháp/đã gửi không thay bản áp dụng. Lưu trữ bản áp dụng không tự quay về bản cũ.
- Chỉ người tạo được tạo/chọn phiên bản. Khoá theo mã báo giá trong transaction; giữ các quyền và luồng trạng thái chung.

## Migration

Migration chính thức là `0021_quotation_application.sql`; số 0020 đã được main dùng cho phân quyền. Áp migration BE trước khi dùng FE mới. Bảng riêng lưu số phiên bản, người và thời điểm chọn, có FK, guard và audit.

DB mới hoặc DB đang theo main: chạy migration bình thường. Khi nâng cấp, chọn ban đầu theo bản CONFIRMED số cao nhất đã từng chốt và còn hoạt động. Nếu đã có lựa chọn thì giữ nguyên.

Riêng DB local từng chạy bản thử chưa commit `0020_quotation_application`: giữ nguyên bảng và dữ liệu lựa chọn. Trước lần chạy migration từ main, đối chiếu `public.pgmigrations`; nếu có bản ghi tên chính xác `0020_quotation_application`, bỏ riêng bản ghi theo dõi tên cũ đó, rồi chạy migration bình thường (0020_user_permission, 0021_quotation_application). Không xoá bảng quotation_application. Bản 0021 hỗ trợ bảng thử đã tồn tại và giữ lựa chọn hiện tại. Không áp bước xử lý tên cũ trên DB không có bản thử.

## Kiểm chứng tích hợp

- BE: lint, typecheck, build, 369 unit test và 73 E2E đạt. E2E dùng DB hậu tố `_test` riêng.
- Kiểm tra khởi tạo bằng 00_init.sql trên DB tạm trống thành công; chạy phần up 0021 khi bảng đã tồn tại không thay lựa chọn.
- FE: build, lint phần thay đổi và 9 test danh sách đạt. Trình duyệt kiểm tra lịch sử 7 bản, chuyển v3/v2, chọn lại dùng `/apply`, tạo bản mới dùng `/versions` ở chương trình đoàn; request ghi của lượt thử UI bị chặn.
- Phạm vi không gồm đổi NCC của dòng báo giá hoặc gộp Bản nháp vào Báo giá.
