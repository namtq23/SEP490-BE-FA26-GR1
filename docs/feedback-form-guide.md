# Hướng dẫn dựng form feedback (UC-D04)

Một bộ câu hỏi chung cho **mọi tour**, dựng **một lần** trên hai nền tảng:

| Form | Dành cho | Vì sao |
|---|---|---|
| Google Form | Khách quốc tế | Miễn phí, không bắt đăng nhập nếu cài đúng (mục 2) |
| 问卷星 (Wenjuanxing) | Khách Trung Quốc | Google bị chặn ở Trung Quốc đại lục |

Hai form phải có **cùng câu hỏi, cùng thứ tự, cùng thang điểm**. Sau tour, Sale tải file CSV kết quả lên tab **Feedback** của báo giá (UC-D06).

## 1. Danh sách câu hỏi

Dán **nguyên văn** tiêu đề dưới đây. Hệ thống nhận cột theo mã trong ngoặc vuông (`[GUIDE]`, `[HOTEL]`…), nên:

- Không xoá hay sửa phần `[MÃ]` ở đầu tiêu đề.
- Phần chữ phía sau sửa được (ví dụ chỉnh câu chữ), import vẫn chạy.

Bảng dưới là bộ mặc định. Bộ đang dùng xem và sao chép ở **Cấu hình › Feedback** (mục 3), hoặc qua `GET /api/v1/feedback-questions`.

**Cách nhanh nhất:** ở Cấu hình › Feedback, bấm **Sao chép script** để lấy đoạn Google Apps Script. Chạy script này một lần là tạo xong Google Form, rồi dán 2 link vào mục 2 của trang đó. Riêng 问卷星 phải tạo tay theo danh sách sao chép từ cùng trang.

| # | Tiêu đề câu hỏi | Kiểu câu hỏi | Bắt buộc |
|---|---|---|---|
| 1 | `[TOUR_CODE] Mã tour / Tour code / 团号` | Trả lời ngắn | Có |
| 2 | `[NAME] Họ tên / Full name / 姓名` | Trả lời ngắn | Không |
| 3 | `[NATIONALITY] Quốc tịch / Nationality / 国籍` | Trả lời ngắn | Không |
| 4 | `[GUIDE] Hướng dẫn viên / Tour guide / 导游` | Thang 1–5 | Không |
| 5 | `[ITINERARY] Lịch trình / Itinerary / 行程安排` | Thang 1–5 | Không |
| 6 | `[HOTEL] Khách sạn / Hotel / 酒店` | Thang 1–5 | Không |
| 7 | `[MEAL] Ăn uống / Meals / 餐饮` | Thang 1–5 | Không |
| 8 | `[TRANSPORT] Phương tiện / Transport / 交通` | Thang 1–5 | Không |
| 9 | `[SAFETY] An toàn / Safety / 安全` | Thang 1–5 | Không |
| 10 | `[VALUE] Giá trị so với giá / Value for money / 性价比` | Thang 1–5 | Không |
| 11 | `[OVERALL] Hài lòng chung / Overall satisfaction / 总体满意度` | Thang 1–5 | Không |
| 12 | `[RECOMMEND] Bạn có giới thiệu chúng tôi cho người khác không? (0–10) / How likely are you to recommend us? (0–10) / 您向他人推荐我们的可能性有多大？(0–10)` | Thang 0–10 | Không |
| 13 | `[BEST] Điều bạn hài lòng nhất / What you liked most / 最满意的地方` | Đoạn văn | Không |
| 14 | `[IMPROVE] Điều cần cải thiện / What we should improve / 需要改进的地方` | Đoạn văn | Không |
| 15 | `[CONSENT] Đồng ý để chúng tôi liên hệ lại / May we contact you? / 是否同意我们与您联系` | Một lựa chọn: `Có / Yes / 是`, `Không / No / 否` | Không |

Quy tắc khi import:

- **Thang 1–5:** câu bỏ trống thì không tính vào điểm. Điểm ngoài khoảng 1–5 thì dòng đó bị báo lỗi.
- **Ô điểm:** hệ thống lấy số đầu tiên trong ô, nên `5`, `5分` hay `5 - Rất tốt` đều đọc được.
- **Câu `[CONSENT]`:** đọc được `Có / Yes / 是 / 同意` và `Không / No / 否 / 不同意`.

## 2. Google Form

1. Tạo form mới rồi thêm 15 câu hỏi theo bảng trên. Với câu thang điểm, dùng kiểu **Linear scale**: 1–5, riêng câu 12 là 0–10.
2. Vào **Settings → Responses** và chỉnh như sau:
   - **Tắt** "Restrict to users in … and its trusted organizations" (nếu có).
   - **Tắt** "Limit to 1 response". Tuỳ chọn này bắt khách đăng nhập Google.
   - **Không** dùng câu hỏi tải file lên. Loại câu hỏi này cũng bắt đăng nhập.
3. Lấy đường dẫn điền sẵn mã tour:
   - Vào menu ⋮ → **Get pre-filled link**, nhập `MATOUR` vào câu 1, rồi **Get link**.
   - Đường dẫn có dạng `…/viewform?usp=pp_url&entry.123456789=MATOUR`.
   - Gửi đường dẫn này cho người làm PDF cho HDV (UC-D05). Khi in, đổi `MATOUR` thành **số báo giá** (ví dụ `BG-0001`), rồi tạo mã QR từ đường dẫn đó.
4. Sau tour, lấy dữ liệu: tab **Responses** → ⋮ → **Download responses (.csv)**. Tải file đó lên tab Feedback và chọn nguồn **Google Form**.

## 3. 问卷星 (Wenjuanxing)

1. Tạo phiếu mới, thêm 15 câu với tiêu đề y hệt bảng trên. Câu thang điểm dùng kiểu thang điểm (量表题) hoặc một lựa chọn với các mức 1–5 (câu 12 là 0–10).
2. Mã tour:
   - Nếu tài khoản 问卷星 hỗ trợ truyền tham số qua đường dẫn, cấu hình để câu 1 nhận mã tour từ đường dẫn, giống cách làm với Google Form.
   - Nếu không hỗ trợ, để câu 1 cho khách tự nhập. Mã tour được in ngay dưới mã QR trên PDF cho HDV.
3. Sau tour, vào phần tải dữ liệu (下载答卷数据) và chọn tải **theo chữ của lựa chọn** (按选项文本), định dạng CSV.
   - Nếu chỉ tải được Excel, mở bằng Excel rồi **Save As → CSV UTF-8**.
   - File CSV mã GBK cũng tải lên được: màn hình import tự nhận mã ký tự.
4. Tải file lên tab Feedback và chọn nguồn **问卷星**. Các cột thừa của 问卷星 (序号, IP, 来源…) được bỏ qua.

## 4. Khi đổi bộ câu hỏi

- **Thêm, sửa tên, đổi thứ tự, bật hoặc tắt tiêu chí:** làm ở **Cấu hình › Feedback** (cần quyền danh mục). Sau đó sửa **cả hai form** cho khớp: tạo lại Google Form bằng script mới và lưu lại link.
- **Mã tiêu chí không đổi được.** Muốn bỏ một tiêu chí thì tắt nó đi; điểm cũ vẫn giữ, và file CSV cũ còn cột đó vẫn nhập được.
- **7 câu cố định** (mã tour, họ tên, quốc tịch, điểm giới thiệu, 2 câu nhận xét, đồng ý liên hệ) nằm trong code, `src/modules/feedback/feedback-criteria.ts`, vì việc import phụ thuộc vào chúng.
