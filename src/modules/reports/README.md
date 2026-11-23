# UC-Q10 — Việc của tôi cho Sale

`GET /api/v1/me/work` cần JWT và `quotation.view` hoặc `quotation.manage`.
API luôn lấy `created_by` từ người đăng nhập; không nhận mã Sale/chủ sở hữu từ client.
Không có thay đổi schema trong tính năng này.

## Phân trang và phản hồi

Query: `draftPage=1&waitingPage=1&pageSize=10`. Hai số trang độc lập, tối đa 100000;
pageSize từ 1 đến 50. Tham số không khai báo bị từ chối 400.

Phản hồi có `asOf` (ngày Việt Nam), `soonExpiringDays=3`, `monthlyQuotationCount`,
`drafts`, `waiting` và `departures`. Hai nhóm đầu dùng `{data, meta}` theo chuẩn API.
Số mục và tổng số trang tính từ toàn bộ nhóm, kể cả khi yêu cầu trang vượt phạm vi.

Mỗi mục trả ID/số báo giá/số phiên bản/trạng thái, tên đối tác/tour, ngày khởi hành,
số khách/FOC, giá mỗi khách và tiền tệ gốc, ngày tạo/gửi/hạn báo giá, phiên bản đang
áp dụng (nếu có), `daysToExpiry`, `expiry` và `waitingDays`.

## Quy tắc chọn phiên bản

- Loại báo giá đã xoá mềm, lưu trữ hoặc ARCHIVED khỏi các nhóm việc.
- Nháp: lấy phiên bản mới nhất còn hoạt động mỗi số báo giá, chỉ hiện nếu DRAFT/READY
  và chưa gửi. Không lấy lại nháp cũ phía dưới một bản đã gửi/chốt mới hơn.
- Bản cũ đang áp dụng không che nháp mới: v2 đang áp dụng và v7 nháp vẫn có việc v7.
- Chờ phản hồi: lấy phiên bản mới nhất trong các trạng thái ngoài DRAFT/READY, chỉ
  hiện nếu SENT. Nháp mới không che bản đã gửi; bản xác nhận/huỷ mới hơn đóng việc chờ cũ.
  Backend hiện chưa có trạng thái UNDER_REVIEW; không tự thêm trạng thái này.
- Đoàn sắp khởi hành: chỉ bản CONFIRMED đúng con trỏ Đang áp dụng, khởi hành từ hôm nay
  đến 30 ngày tới (gồm hai đầu). Không lấy mọi phiên bản đã chốt cùng một đoàn.
- Số báo giá tháng: đếm số mã có ngày tạo đầu tiên trong tháng Việt Nam, không đếm
  mỗi phiên bản là một báo giá mới. Loại bản đã xoá mềm.

`expiry`: expired khi hạn trước hôm nay, today nếu đúng hôm nay, soon khi còn 1–3 ngày,
valid nếu còn trên 3 ngày. Hạn có hiệu lực đến hết ngày ghi nhận. `waitingDays` tính
riêng theo ngày gửi ở Việt Nam, null nếu dữ liệu cũ chưa ghi ngày gửi; chờ lâu không tự
được xem là hết hạn. DB chưa có updatedAt cho báo giá nên API không dựng ngày sửa giả.

Transaction chỉ đọc ở mức repeatable read giữ dữ liệu/trang/tổng số/đoàn cùng một snapshot đọc. Không ghi
DB, không gọi công cụ gửi email hoặc đổi trạng thái báo giá.

## Phần tiếp theo

Dòng chờ giá NCC, cảnh báo quy tắc, tài chính tháng và nhắc mốc tự động được bổ sung ở đợt tiếp theo.
