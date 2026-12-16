# Partner Agent directory

API DB thật, không đổi schema. Các route đã đăng ký qua module partners hiện có:

| Method | Path                   | Quyền                                                          |
| ------ | ---------------------- | -------------------------------------------------------------- |
| GET    | `/api/v1/partners`     | Xem báo giá, quản lý báo giá, xem giá hoặc quản trị người dùng |
| GET    | `/api/v1/partners/:id` | Như trên                                                       |
| POST   | `/api/v1/partners`     | Quản lý báo giá (Sale) hoặc quản trị người dùng                |
| PATCH  | `/api/v1/partners/:id` | Như trên                                                       |
| DELETE | `/api/v1/partners/:id` | Quản trị người dùng; chỉ bản ghi chưa sử dụng                  |

- Dùng các permission code sẵn có; chưa bổ sung permission riêng cho Partner.
- Danh bạ dùng chung giữa Sale, không giới hạn theo người tạo. Đây không phải CRM hoặc cổng cho đối tác.
- Input: `code`, `name` bắt buộc; `country`, `contactName`, `phone`, `email` có thể null.
- Mã chuẩn hoá viết hoa, duy nhất; PATCH chỉ thay các trường được gửi. Không nhận trường ngoài schema.
- List: `search` tìm mã/tên/người liên hệ; `country` khớp chính xác; `marketSegmentId` lọc đối tác có quốc gia thuộc
  `market_segment.countries` (khớp mã, tên trong `country` hoặc tên tiếng Việt ở `partner-country.ts`, không phân biệt hoa
  thường; phân khúc không tồn tại → trang rỗng); `page`/`pageSize` theo pagination dùng chung.
- Output có `quotationCount`, `requestCount`, `restrictionCount`; đếm cả lịch sử đã lưu.
- Xoá bị chặn nếu có quotation, tour request hoặc partner service restriction. FK bảo vệ bổ sung ở DB.
- Ghi trong transaction có audit actor, khoá đối tác khi sửa/xoá. Không sửa các bảng nghiệp vụ liên kết.
- Chưa có trạng thái active/inactive vì bảng `partner_agent` không có cột đó. Cần một đợt schema riêng nếu triển khai.

Kiểm chứng: `test/e2e/partners.e2e.test.ts` dùng DB dev thật, tạo rồi dọn đối tác/request kiểm thử. Tài khoản staff thử nghiệm được khoá sau test và giữ lại để bảo toàn audit login; không xoá lịch sử audit.
