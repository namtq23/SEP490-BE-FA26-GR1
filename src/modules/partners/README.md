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
- Từ 0056, sale chỉ thấy mã khách mình phụ trách (xem cuối file). Đây không phải CRM hoặc cổng cho đối tác.
- Input: `code`, `name` bắt buộc; `country`, `contactName`, `phone`, `email` có thể null.
- Mã chuẩn hoá viết hoa, duy nhất; PATCH chỉ thay các trường được gửi. Không nhận trường ngoài schema.
- List: `search` tìm mã/tên/người liên hệ; `country` khớp chính xác; `page`/`pageSize` theo pagination dùng chung.
- Output có `quotationCount`, `requestCount`, `restrictionCount`; đếm cả lịch sử đã lưu.
- Xoá bị chặn nếu có quotation, tour request hoặc partner service restriction. FK bảo vệ bổ sung ở DB.
- Ghi trong transaction có audit actor, khoá đối tác khi sửa/xoá. Không sửa các bảng nghiệp vụ liên kết.
- Chưa có trạng thái active/inactive vì bảng `partner_agent` không có cột đó. Cần một đợt schema riêng nếu triển khai.

Kiểm chứng: `test/e2e/partners.e2e.test.ts` dùng DB dev thật, tạo rồi dọn đối tác/request kiểm thử. Tài khoản staff thử nghiệm được khoá sau test và giữ lại để bảo toàn audit login; không xoá lịch sử audit.

## Sale phụ trách mã khách (0056, specs/truong-bp-sale)

| Method | Path                                   | Quyền            |
| ------ | -------------------------------------- | ---------------- |
| PUT    | `/api/v1/partners/:id/owner`           | `partner.assign` |
| GET    | `/api/v1/partners/:id/owner-history`   | `partner.assign` |
| POST   | `/api/v1/partners/owner/bulk-transfer` | `partner.assign` |
| GET    | `/api/v1/partners/owner/candidates`    | `partner.assign` |

- Output đối tác có thêm `owner { id, fullName } | null` (null = chưa phân công).
- Chỉ giao cho tài khoản SALE đang ACTIVE. Gán lần đầu không cần lý do; chuyển giao bắt buộc lý do (DB cũng CHECK).
- Chuyển giao: ghi `partner_agent_owner_history` (audit), thông báo `partner_owner_assigned` / `partner_owner_revoked`.
  Quyền với báo giá đi theo mã khách (`quotations/quotation-access.ts`): sale mới tiếp quản mọi báo giá, sale cũ mất
  quyền; `created_by` giữ nguyên. Đã bỏ chia sẻ báo giá (collaborator) giữa các sale.
- Sale (có `quotation.manage`, không có `partner.view_all`) chỉ thấy mã mình phụ trách: list bị lọc, GET/PATCH mã
  của người khác → 404. Người xem tất cả lọc được bằng `?owner=me|unassigned|<id>`.
- Sale tạo mã khách mới → tự phụ trách (có dòng lịch sử). Quản trị tạo → chưa phân công.
- Tạo yêu cầu tour / báo giá mới (tạo, nhân bản, lập từ tour mẫu) cho mã khách không do mình phụ trách → 403
  (`partners/partner-access.ts`). Mọi thao tác trên báo giá có sẵn: chỉ sale đang phụ trách mã khách.
