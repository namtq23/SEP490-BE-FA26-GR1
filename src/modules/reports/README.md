# UC-Q10 — Việc của tôi cho Sale

`GET /api/v1/me/work` cần JWT và `quotation.view` hoặc `quotation.manage`.
API luôn lấy `created_by` từ người đăng nhập; không nhận mã Sale/chủ sở hữu từ client.
Không có thay đổi schema trong tính năng này.

## Phân trang và phản hồi

Query: `draftPage=1&waitingPage=1&pendingPage=1&rulePage=1&pageSize=10`. Bốn số trang độc lập, tối đa 100000;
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

Transaction chỉ đọc ở mức repeatable read giữ dữ liệu/trang/tổng số/đoàn/cảnh báo/tài chính cùng một snapshot đọc. Không ghi
DB, không gọi công cụ gửi email hoặc đổi trạng thái báo giá.

## Chờ giá, quy tắc, tài chính và nhắc việc

- `pendingPrices`: phân trang theo dòng, từ các nháp mới nhất của người tạo. Bao gồm
  REQUESTED chưa có giá và chưa cộng tổng, hoặc dòng đang tính thiếu giá nguồn/tiền tệ/tỷ giá.
  Giá 0 có đủ nguồn và tỷ giá là giá hợp lệ. Không lấy bản nháp cũ hay dữ liệu của người khác.
- `ruleAlerts`: phân trang theo báo giá, gom chi tiết từng cảnh báo. Kiểm tra giá Kho giá
  không khớp ngữ cảnh và chạy lại cùng pricing-engine/storedResult/driftOf với màn báo giá.
  Chỉ cảnh báo dòng được tính theo phương án đang chọn; không tự áp lại giá hoặc thay quyết định
  tắt quy tắc. Kiểm tra toàn bộ nháp liên quan, không chỉ trang đang tải; tối đa 4 phép đánh giá
  đồng thời, dùng một lần đọc theo lô cho thông tin dòng. Lỗi engine làm API báo lỗi, không giả vờ
  không có cảnh báo. Với nhiều bản nháp, chi phí đọc tăng theo số bản cần đánh giá.
- `monthlyFinance`: ngày đầu/cuối tháng, số báo giá đã chốt, các nhóm tiền tệ. Chỉ lấy
  CONFIRMED đúng con trỏ Đang áp dụng và ngày xác nhận trong tháng Việt Nam. Doanh thu là tổng
  bán; lãi gộp = tổng bán − tổng vốn, tỷ lệ tính trên doanh thu. Tổng dùng số đã lưu của bản chốt.
  Không cộng mọi phiên bản đã xác nhận, không dùng ngày chọn lại bản cũ làm ngày xác nhận mới,
  không quy đổi tiền tệ bằng tỷ giá giả. Đây là chỉ số dự kiến theo báo giá, chưa phải thu tiền
  hoặc lợi nhuận thực tế sau vận hành. Không có doanh thu thì marginPct null.
- `reminders`: số báo giá chờ đã hết hạn/còn 0–3 ngày, nháp đã qua ngày khởi hành, và đoàn
  đang áp dụng khởi hành trong 7 ngày (gồm hôm nay). Là lời nhắc tự động trong màn Việc của tôi;
  không phải lịch nhắc cá nhân, thông báo gửi ngoài hệ thống hoặc hệ thống ghi nhận đã đọc.
- Liên kết công việc tới đúng `/quotes/:id?item=:id`; FE mở ngày chứa dòng và focus/tô dòng
  một lần khi vào từ công việc, không giành lại vị trí sau mỗi lần cập nhật báo giá.

Manager/Admin giữ nguồn dữ liệu hiện tại, chỉ nhánh Sale của FE dùng hợp đồng mới.
