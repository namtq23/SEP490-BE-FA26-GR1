# Kịch bản demo: AI lập lịch trình và đề xuất tour theo feedback từng thị trường

Dữ liệu: bộ **DEMOSET** (cách nạp xem [README.md](README.md)). Ngày "hôm nay" trong dữ liệu: **15/12/2026**.
Mọi số liệu dưới đây lấy từ lần chạy thật trên DB `bbk_demoset`. Chạy lại seed sẽ ra đúng dữ liệu này; điểm số có thể lệch ở
chữ số thứ 3 nếu đổi model.

Thông điệp chính của buổi demo:

> **Cùng một tour, khách Ấn chê mà khách Trung Quốc khen.** AI đọc 6.653 phản hồi của 508 đoàn cũ, tính điểm cho từng
> dịch vụ theo từng thị trường, rồi gợi ý tour, cảnh báo rủi ro, đề xuất đổi dịch vụ và lập lịch trình nháp **kèm lý do
> trích từ feedback thật**. Mọi kết luận đều đối chiếu được với 36 quy luật đã biết trước (82/82 phép kiểm đúng chiều).

---

## 0. Chuẩn bị (10 phút, làm trước buổi demo)

1. Nạp dữ liệu và nhúng RAG theo [README.md](README.md) (`seed.ts --fix-schema` → `ai:reindex` → `index-now.ts`).
2. Chạy API trên DB demo ở port 3100, với `AI_ENABLED=true AIT_ENABLED=true` và `AI_FAKE=true` (AI giả lập) hoặc model thật.
3. Chạy FE trỏ về API này (lệnh trong README). Mở trình duyệt, đăng nhập.
4. Mở sẵn `db/demoset/out/refs.json` (mã/id mọi thứ, token form feedback của các đoàn).

Tài khoản (mật khẩu chung `Dev@123456`):

| Vai trò | Đăng nhập | Dùng cho |
| --- | --- | --- |
| Sale chính | `SALE-01` | Yêu cầu tour, gợi ý AI, nháp lịch trình, báo giá, nhập feedback |
| Sale 2 | `SALE-02` | Một phần báo giá lịch sử |
| Quản lý nhà hàng | `QL-NH` | Duyệt nhãn ăn kiêng (chay/halal), xem phân tích thị trường của NCC |
| Quản trị | `QT-ADMIN` | Chỉ số AI, độ tương đồng thị trường, tách lại ý kiến |

**AI giả lập hay model thật?** AI giả lập (`AI_FAKE=true`) chạy đúng toàn bộ luồng: chấm điểm, rủi ro, đề xuất, ước giá
và kiểm tra lịch trình đều do **backend tính từ dữ liệu**, không phụ thuộc model. Phần do model viết (câu lý do, mô tả ngày,
tách ý kiến từ chữ, hỏi đáp tài liệu) sẽ có tiền tố `[AI giả lập]` và chỉ để chạy luồng. Muốn chứng minh chất lượng model,
xem mục 5.

---

## 1. Dữ liệu có gì (slide mở đầu, 1 phút)

| Hạng mục | Số lượng |
| --- | --- |
| Tỉnh/khu vực | 11 (Hà Nội, Quảng Ninh, Ninh Bình, Lào Cai, Huế, Đà Nẵng, Khánh Hòa, Lâm Đồng, TP.HCM, Cần Thơ, An Giang) |
| Nhà cung cấp | 139: 38 khách sạn, 45 nhà hàng, 52 điểm tham quan, 3 nhà xe (34 tuyến), visa |
| Giá dịch vụ | 790 dòng giá, 2 kỳ (2025–2026, 2027 +7%) |
| Tour mẫu | 36 |
| Thị trường / đại lý | 9 / 20 |
| Báo giá | 617 (508 đã chốt và đã đi, 90 huỷ hoặc lưu trữ, 19 đang xử lý) |
| Đoàn | 516: 508 đã xong, 3 chờ feedback, 1 đang chạy, 4 chuẩn bị |
| Phản hồi khách | **6.653** phản hồi (en, 中文, 繁體, 한국어, 日本語), 53 nghìn điểm 1–5 |
| Ý kiến AI dùng | 13.865 ý kiến chữ + 98 nghìn ý kiến từ điểm sao → 1.603 điểm sở thích thị trường |
| Yêu cầu tour đang mở | 35, trong đó 12 yêu cầu dựng riêng để trình diễn AI |

---

## 2. Kịch bản trình diễn (khoảng 35 phút)

Mỗi cảnh ghi rõ: **thao tác** → **AI trả gì** → **vì sao đúng** (đối chiếu dữ liệu). Mã yêu cầu bắt đầu bằng `DM-YC-`.

### Cảnh 1 — Cùng tour, hai thị trường, hai kết luận ngược nhau (cảnh chính, 7 phút)

Đăng nhập `SALE-01` → **Yêu cầu tour** → mở `DM-YC-IN-VEG`.

- Đại lý *Lotus Path Holidays (New Delhi)*: 18 khách ăn chay (6 khách ăn Jain), 6 khách trên 65 tuổi, không mua sắm, ngân
  sách 780 USD, Hà Nội – Hạ Long – Ninh Bình, 08–12/03/2027.
- Mục **Chuyến gợi ý**: lần đầu sau khi seed thì trống, bấm **Tìm chuyến giống** (nên bấm trước buổi demo cho cả 12
  yêu cầu `DM-YC-*`; nút "Ghép lịch trình từ ngày mẫu" của SG-CMP chỉ hiện sau bước này). Điểm hiện thang 0–100, các phần điểm và
  "Phản hồi khách" hiện dạng %, giá dạng "388,26 US$ / khách ước tính · 17 khách trả tiền + 1 FOC".

| Hạng | Tour | Điểm | Rủi ro với khách Ấn |
| --- | --- | --- | --- |
| 1 | T02 Hà Nội – Hạ Long – Ninh Bình 5N4Đ (thực đơn chay, Bái Đính) · 388,26 US$ | 82 | không có |
| 2 | T01 Hà Nội – Hạ Long – Ninh Bình 5N4Đ (hải sản, Hang Múa) · 419,44 US$ | 79 | **10 rủi ro đỏ** |
| 3 | T10 bản 6N5Đ có mua sắm · 522,49 US$ | 55 | 9 rủi ro |

Thẻ T01 liệt kê rủi ro màu đỏ, mỗi dòng dạng "tên · KHÍA CẠNH · N đoàn › câu trích":

- *Nhà hàng Hải Sản Vịnh Ngọc*, ăn kiêng, điểm −0,81 (12 đoàn): "Ở Nhà hàng Hải Sản Vịnh Ngọc gần như không có món chay".
- *Hang Múa*, nhịp độ, −0,81: "Quá nhiều bậc ở Hang Múa, vài người phải ở lại dưới".
- *Trung tâm ngọc trai Hạ Long*, mua sắm, −0,56: "cảm giác bị ép mua sắm".
- *Chặng xe Hạ Long – Ninh Bình*, vận chuyển, −0,58: "Chặng xe … quá dài".

Thẻ ghi "Nên dùng bản đã chỉnh · điểm sau chỉnh 80". Bấm **Xem bản đã chỉnh** để thấy các **đề xuất đổi** (backend tìm dịch vụ
cùng khu vực, đúng nhãn ăn kiêng đã duyệt, được thị trường Ấn khen):

- Vịnh Ngọc → *Nhà hàng Ấn Độ Masala Hạ Long* (nhãn INDIAN_CUISINE, VEGETARIAN_OK, JAIN_OK).
- Hang Múa → *Chùa Bái Đính* (ELDERLY_FRIENDLY).
- Trung tâm ngọc trai → *Du thuyền vịnh Hạ Long*.
- Nhà hàng Dê Núi → *Nhà hàng Chay Bái Đính Viên*.

Sau đó mở `DM-YC-CN-HL`: đại lý *Hoa Hạ (Quảng Châu)*, 26 khách, **cùng tuyến, cùng số ngày**.

- Lần này **T01 đứng đầu** (86 điểm, 405,25 US$; khách Trung Quốc đại lục 88 đoàn).
- *Nhà hàng Hải Sản Vịnh Ngọc* chuyển thành **thế mạnh** (khẩu vị +0,81, 45 đoàn): "玉湾海鲜餐厅海鲜大餐太棒了".
- Hang Múa: +0,70 (khách Trung Quốc thích cảnh). Điểm mua sắm: +0,42 (đoàn Trung Quốc chấp nhận mua sắm).
- Tour chay T02 xuống hạng 2 và bị cảnh báo ngược lại: khách Trung Quốc chê món chay **nhạt** (−0,43 đến −0,53).

> **Câu chốt:** "Cùng nhà hàng Vịnh Ngọc: khách Ấn −0,81, khách Trung Quốc +0,81. AI không đánh giá dịch vụ tốt hay xấu
> chung chung mà tốt hay xấu **với thị trường nào**, có số đoàn và câu trích làm bằng chứng."

Cách đọc điểm (nói nếu bị hỏi):

- Điểm gợi ý gồm 6 phần: khu vực 30%, số ngày 15%, hạng KS 10%, lịch sử chốt của thị trường 10%, nội dung (RAG) 20%,
  phản hồi khách 15%.
- Điểm thị trường được làm mượt theo prior của toàn bộ thị trường. Feedback cũ giảm một nửa trọng số sau 365 ngày.
- Từ 3 đoàn trở lên thì độ tin cậy là STRONG.

### Cảnh 2 — "Xem bản đã chỉnh": nháp có lý do (5 phút)

Vẫn ở `DM-YC-IN-VEG` → thẻ **#2 T01** → **Xem bản đã chỉnh** → khung **Nháp lịch trình AI** (chế độ `FROM_TEMPLATE`).

- Nháp 5 ngày, **Đánh giá 90/100**, ước 349,64 USD/khách, "2 dòng thiếu giá · chưa kết luận ngân sách", 24 thao tác so với
  T01. Bữa ăn chỉ dùng nhà hàng có nhãn chay đã duyệt (Spice Route, Masala, Chay Bái Đính Viên).
- Mỗi ngày có mục **Vì sao chọn**, ví dụ "Tránh Hang Múa: 12 đoàn thị trường này chê nhịp độ", kèm mã [Phản hồi #id].
- Bộ kiểm tra lịch trình chạy trước khi ước giá. Nó chặn nhà hàng thiếu nhãn CONFIRMED khi khách ăn chay, điểm mua sắm khi
  khách yêu cầu "không mua sắm", chặng xe quá 6 tiếng, dịch vụ không có giá ở ngày đi, và điểm bị lặp.
- **Không bấm "Tạo lịch trình từ bản này" với nháp này**: lỗi backend hiện tại trả 409 cho mọi nháp `FROM_TEMPLATE` mà model
  dời điểm sang ngày khác (thiếu thao tác xoá mục cũ). Bấm **Đóng nháp**. Muốn trình diễn bước tạo tour, dùng cảnh 3–4.

### Cảnh 3 — Khách gửi sẵn lịch trình (3 phút)

Mở `DM-YC-IN-CUS` (*Saffron Global Tours*). Email khách liệt kê từng ngày bằng tiếng Anh, ví dụ "Day 3 Ninh Binh: Trang An
Boat Tour, Mua Cave".

- **Nháp lịch trình AI** → **Dựng lịch trình bằng AI** (`FROM_CUSTOMER`) → nháp giữ đủ 8/8 điểm khách xin (khớp tên tiếng
  Anh với điểm trong kho), **Đánh giá 89/100**, 356,72 USD/khách.
- Vì khách xin Hang Múa nên AI **giữ lại** nhưng rủi ro nhịp độ vẫn hiện đỏ ở Chuyến gợi ý: khách yêu cầu thì giữ, AI chỉ
  cảnh báo.
- Bấm **Tạo lịch trình từ bản này** → sang trang tour mới (26 dịch vụ, 26/26 gắn NCC) → tạo báo giá.

### Cảnh 4 — Ghép từ ngày mẫu và halal (4 phút)

- `DM-YC-SG-CMP` (Singapore, 14 khách, Đà Nẵng – Nha Trang – Đà Lạt 7N6Đ): không chương trình mẫu nào phủ cả ba nơi, chuyến
  gợi ý #1 (T22 Nha Trang – Đà Lạt) chỉ 49 điểm, dưới ngưỡng 55, nên hiện nút **Ghép lịch trình từ ngày mẫu** (`COMPOSE`).
  - Nháp 7 ngày, **Đánh giá 84/100**, 536,52 USD/khách, không thiếu giá. Có nhà hàng halal Bismillah ở Đà Nẵng vì khoảng 1/3
    đoàn Singapore trong lịch sử có khách Malaysia đi ghép và chê nhà hàng không halal (AI học từ dữ liệu, không cài tay).
  - **Tạo lịch trình từ bản này** → tour mới.
- `DM-YC-MY-HALAL` (Malaysia, 20 khách Hồi giáo, Đà Nẵng): T16 halal đứng đầu (84 điểm, 434,29 US$).
  - Thế mạnh: *Nhà hàng Halal Bismillah Đà Nẵng* (+82%, 9 đoàn).
  - Không có rủi ro đỏ nên thẻ **không** có nút "Xem bản đã chỉnh": AI xác nhận lựa chọn đã đúng, Sale bấm thẳng **Tạo báo
    giá từ tour này →**.

### Cảnh 5 — Khách lớn tuổi (3 phút)

`DM-YC-TW-SAPA` (Đài Loan, tuổi trung bình 62, Hà Nội – Sa Pa – Hạ Long).

- T06 vẫn hợp nhất về tuyến, nhưng có rủi ro:
  - *Bản Cát Cát* −0,81 ("quá nhiều bậc thang");
  - *Cáp treo Fansipan* −0,75;
  - chặng xe Hà Nội – Sa Pa −0,47 (21 đoàn);
  - "Lịch trình quá gấp".
- Đề xuất: đổi sang *Thung lũng Mường Hoa* (khách Đài Loan khen +0,79 vì đi nhẹ nhàng).
- Nháp từ tour mẫu ghi lý do "Tránh Cáp treo Fansipan…", "Tránh Bản Cát Cát…".

### Cảnh 6 — Đổi khách sạn kém (2 phút)

`DM-YC-CN-NT` (Trung Quốc, Nha Trang, tắm bùn và 3 đảo).

- T18 đứng đầu vì đúng dịch vụ khách hỏi.
- Rủi ro cho **mọi thị trường**: *Khách sạn Sea Pearl Nha Trang* −0,33, "phòng cũ, điều hòa ồn".
- Đề xuất đổi sang *Khách sạn Trần Phú Seaview* (+0,79, 38 đoàn khen), cho cả 3 đêm.

### Cảnh 7 — Hàn Quốc ở Đà Nẵng (2 phút)

`DM-YC-KR-DN`: T11 đứng đầu, kèm hai rủi ro:

- *Buffet Hoa Hạ* −0,65 với khách Hàn ("không hợp khẩu vị"). Đề xuất đổi sang *BBQ Seoul Garden* (+0,84).
- Điểm mua sắm *Làng đá Non Nước* −0,68. Đề xuất thay bằng *Phố cổ Hội An*.

Cùng nhà hàng Buffet Hoa Hạ đó, khách Trung Quốc lại khen +0,71 (thể hiện thêm "mỗi thị trường một khẩu vị").

### Cảnh 8 — Ít dữ liệu: AI biết mình không chắc (3 phút)

| Yêu cầu | Thị trường | AI thể hiện |
| --- | --- | --- |
| `DM-YC-JP-HL` | Nhật (chỉ vài đoàn) | Độ tin cậy **MODERATE**, không đưa rủi ro mạnh. Vẫn gợi ý theo tuyến và ngữ nghĩa ("du thuyền, múa rối nước") |
| `DM-YC-US-TREK` | Âu – Mỹ (0 đoàn) | **WEAK**: khởi động lạnh. Gợi ý thuần theo tuyến, số ngày và ngữ nghĩa: T33 "Sa Pa trekking" đứng đầu |
| `DM-YC-HK-NTDL` | Hồng Kông (2 đoàn) | **MODERATE**. Dịch vụ nào Hồng Kông chưa có dữ liệu thì backend mượn điểm Đài Loan theo **độ tương đồng thị trường** (TW–HKMO 0,7, chỉnh ở Quản trị → Độ tương đồng thị trường) |

> **Câu chốt:** "AI không bịa ra rủi ro khi thiếu dữ liệu. Độ tin cậy hiện rõ cho Sale biết khi nào nên tự kiểm tra lại."

### Cảnh 9 — Ngân sách (1 phút)

`DM-YC-KR-BUDGET` (28 khách, 3 sao, 360 USD/khách):

- Tour đầu ước khoảng 402 USD/khách, gắn cờ **Vượt ngân sách** kèm số tiền chênh.
- Tour chay T02 (khoảng 371 USD) gần ngân sách hơn.
- Giá ước tính dùng **engine giá thật** của hệ thống, không do model đoán.

### Cảnh 10 — Dữ liệu mới thắng dữ liệu cũ (2 phút)

NCC → *Nhà hàng Hải Sản Biển Xanh Mỹ Khê* → tab **Khách nói gì** (`?tab=market`).

- Trước 04/2026 nhà hàng này bị chê chất lượng. Từ 04/2026 đổi bếp và được khen.
- FOOD_QUALITY hiện dương nhưng thấp ở mọi thị trường (Trung Quốc 20%, Hàn 10%, Đài Loan 17%…), vì feedback cũ giảm một
  nửa trọng số sau 365 ngày.
- Trong yêu cầu `DM-YC-KR-DN`, nhà hàng không còn bị gắn rủi ro.

### Cảnh 11 — Vòng khép kín: khách gửi feedback, AI học thêm (5 phút)

FE đã bỏ hộp thoại nhập CSV; khách tự điền form web `<FE>/f/<token>` (không cần đăng nhập, 3 ngôn ngữ). Token của các đoàn
đang mở nằm trong `out/refs.json` → `liveGroups`, hoặc trên trang **Báo giá → Feedback** (nút **Sao chép link** / **Mở form**, có QR).

| Đoàn | Thị trường | Trạng thái |
| --- | --- | --- |
| `BG-20260916-H0H1` | Ấn Độ | Chờ feedback |
| `BG-20261021-H0H2` | Trung Quốc | Chờ feedback |
| `BG-20261021-H0H3` | Hàn Quốc | Chờ feedback |
| `BG-20261104-H0H4` | Đài Loan | Đang chạy (form vẫn mở) |
| `BG-20261019-H0H5` | Singapore | Chuẩn bị (form đóng) |

Thao tác:

1. `SALE-01` → **Báo giá** → `BG-20260916-H0H1` → **Feedback** → **Mở form**.
2. Chọn English, chấm Ăn uống 2★, còn lại 4★, giới thiệu 7/10.
   - Hài lòng nhất: `The Ha Long Bay cruise was beautiful and the guide was very patient with our elderly guests.`
   - Cần cải thiện: `Hang Mua had too many stairs for our seniors. Vinh Ngoc Seafood Restaurant had almost no vegetarian dishes.`
   - Họ tên `Neha Gupta`, quốc tịch `India`, tích đồng ý → **Gửi đánh giá**.
3. Phản hồi lưu với nguồn `WEB_FORM`. Sau khoảng 10 giây, mục **Ý kiến** hiện:
   - điểm sao thành ý kiến gắn dịch vụ: Ăn uống 2★ → 6 nhà hàng × 0,083 (chê); Khách sạn 4★ → 3 khách sạn × 0,167; Xe 4★ → 5 tuyến
     xe × 0,1 (`VEHICLE_ROUTE`, cần migration 0064); các tiêu chí khác → cả tour × 0,5;
   - mỗi câu chữ thành 1 ý kiến trọng số 1,0 (AI giả lập chỉ gắn chung; model thật gắn đúng Hang Múa / Vĩnh Ngọc).
4. Điểm sở thích thị trường được tính lại hằng đêm lúc 02:00.

CSV (Google Form / 问卷星) chỉ còn qua API `POST /quotations/:id/feedback/preview` → `/import`; 3 file mẫu vẫn sinh trong
`out/feedback-csv/` để kiểm API (nhập lại cùng file → trùng toàn bộ nhờ mã băm từng dòng).

### Cảnh 12 — Nhãn ăn kiêng do AI đề xuất, người duyệt (2 phút)

Đăng nhập `QL-NH` → NCC → *Nhà hàng Buffet Sen Vàng* (Hà Nội).

- Tab **Khách nói gì** → mục **Nhãn dịch vụ** đang trống, nhưng ẩm thực ghi "có quầy chay riêng". Bấm **Gợi ý nhãn từ menu**
  → chạy nền, chờ 10–20 giây rồi tải lại → `VEGETARIAN_OK` ở trạng thái SUGGESTED (nguồn AI).
- Người quản lý bấm **Duyệt nhãn** hoặc **Loại nhãn**.
- Chỉ nhãn CONFIRMED mới được bộ kiểm tra lịch trình chấp nhận khi khách ăn chay hoặc halal. AI đề xuất, con người chịu
  trách nhiệm.
- Trong dữ liệu có sẵn 118 nhãn đã duyệt và 3 nhãn AI đang chờ duyệt.

---

> Kịch bản các **luồng nghiệp vụ chính** (M1–M6: cấu hình, NCC → bảng giá, đối tác → yêu cầu, chương trình → báo giá,
> duyệt → gửi → chốt, đoàn/dự toán/visa) có nội dung bấm-để-chép và giải thích output nằm trong `kich-ban-demo.html`.

### Cảnh 13 — Hỏi tài liệu, RAG có trích nguồn (3 phút)

Nút **Hỏi tài liệu** có ở trang yêu cầu và đầu hồ sơ NCC (hỏi từ hồ sơ NCC thì chỉ tìm trong tài liệu của NCC đó).

| Hỏi ở đâu | Câu hỏi | Loại | Nguồn trích |
| --- | --- | --- | --- |
| NCC Vịnh Ngọc | Đoàn dưới 10 khách có bị phụ thu không? | PRICE_FACT | điều kiện dịch vụ Vịnh Ngọc |
| NCC Sea Pearl | Huỷ phòng trước mấy ngày thì không mất phí? | POLICY | điều kiện huỷ Sea Pearl |
| Yêu cầu `DM-YC-IN-VEG` | E-visa cho khách Ấn Độ cần hồ sơ gì, nộp trước mấy ngày? | VISA | ghi chú visa Ấn Độ |
| Yêu cầu `DM-YC-IN-VEG` | Khách sạn Sea Pearl có vấn đề gì trong các khảo sát gần đây? | QUALITY | phản hồi khách BG-20250303-H096 |

- Tìm lai vector + full-text, gộp bằng RRF (k = 60); câu trích và số tiền trong câu trả lời phải có nguyên văn trong nguồn.
- Với AI giả lập, câu hỏi không có phạm vi có thể trích sai nguồn (vd visa Hàn Quốc ra ghi chú Trung Quốc): chỉ dùng 4 câu
  trên. Seed chưa có tài liệu hợp đồng/khảo sát dạng file.

## 3. Hướng dẫn nhập liệu tay (nếu muốn demo "từ con số 0")

### 3.1 Tạo yêu cầu tour bằng cách dán email

**Yêu cầu tour** → **Tạo** → **Dán nội dung yêu cầu** → dán một trong các email dưới đây → AI trích xuất (đại lý, ngày,
số khách, tỉnh, hạng sao, ngân sách, ăn kiêng, không mua sắm) → Sale soát lại từng trường → Lưu.

Với AI giả lập, phần trích xuất chỉ để chạy luồng: hãy tự điền các trường theo bảng "Cần điền" dưới đây. Với model thật,
so kết quả trích xuất với bảng này.

**Email A — khách Ấn ăn chay** (đại lý *Lotus Path Holidays*, thị trường Ấn Độ):

```
Dear team,
Lotus Path Holidays would like a quotation for a group of 18 adults + 1 tour leader from New Delhi.
Travel: 08 Mar 2027 – 12 Mar 2027 (5 days 4 nights): Hanoi – Ha Long Bay – Ninh Binh.
Hotels 4 star. All 18 guests are strict vegetarian (6 of them follow Jain diet), please arrange vegetarian or Indian restaurants for every meal.
6 senior guests (above 65) - please avoid long climbing or too many stairs.
No shopping stops please. Budget around USD 780 per person.
Best regards, Arjun Mehta
```

Cần điền:

- Đại lý: Lotus Path Holidays (New Delhi). Thị trường: Ấn Độ.
- Ngày đi 08/03/2027, 4 đêm. 18 người lớn, 1 hướng dẫn viên.
- Tỉnh: Hà Nội, Quảng Ninh, Ninh Bình. Khách sạn 4 sao. Ngân sách 780 USD.
- Ăn kiêng: chay ×18, ghi chú "6 khách ăn Jain". Không mua sắm. (Đừng tạo mục riêng loại "Khác" cho Jain: hệ thống không ánh xạ được ra nhãn, nháp sẽ để trống mọi bữa ăn.)

**Email B — cùng tuyến, khách Trung Quốc** (đại lý *Hoa Hạ International Travel*):

```
您好！
华夏国际旅行社（广州）询价：2027年3月15日出发，河内—下龙湾—宁平 5天4晚，成人26位+领队1位。
酒店要求四星，下龙湾安排海鲜餐，想坐游船，可以安排珍珠店购物。
预算每人约620美元。请尽快报价，谢谢！李明
```

Cần điền:

- Ngày đi 15/03/2027, 4 đêm, 26 người lớn, 1 hướng dẫn viên.
- Tỉnh: Hà Nội, Quảng Ninh, Ninh Bình. Khách sạn 4 sao. Ngân sách 620 USD. Không có ăn kiêng.

**Email C — khách gửi lịch từng ngày** (đại lý *Saffron Global Tours*):

```
Saffron Global Tours - proposed itinerary for 15 pax (vegetarian), 29 Mar - 02 Apr 2027:
Day 1 Hanoi: Hoan Kiem Lake, Temple of Literature. Hotel 4*.
Day 2 Ha Long: Ha Long Bay Cruise, Sung Sot Cave.
Day 3 Ninh Binh: Trang An Boat Tour, Mua Cave.
Day 4 Hanoi: Ho Chi Minh Mausoleum, Old Quarter Cyclo Tour.
Day 5 Hanoi: departure.
Vegetarian meals for all. Budget USD 820.
```

Cần điền:

- 15 người lớn, ăn chay ×15, ngân sách 820 USD.
- **Lịch trình của khách:** ngày 1 Hà Nội (Hoan Kiem Lake, Temple of Literature), ngày 2 Quảng Ninh (Ha Long Bay Cruise,
  Sung Sot Cave), ngày 3 Ninh Bình (Trang An Boat Tour, Mua Cave), ngày 4 Hà Nội (Ho Chi Minh Mausoleum, Old Quarter Cyclo
  Tour), ngày 5 Hà Nội.
- Tên điểm phải giữ đúng tiếng Anh như trên để khớp với kho.

Email gốc của 9 yêu cầu trình diễn còn lại (Hàn, Nhật, Malaysia, Đài Loan, Hồng Kông, Mỹ, Singapore) nằm trong
`data/current.ts` (trường `sourceText`) và đã có sẵn trong yêu cầu `DM-YC-*` tương ứng.

### 3.2 Từ gợi ý đến báo giá

1. Trong yêu cầu → mục **Chuyến gợi ý** → thẻ tour → **Tạo báo giá từ tour này →** (hệ thống ghi nhận Sale chọn gợi ý nào để
   đo chất lượng). Hoặc dựng nháp ở khung **Nháp lịch trình AI** → **Tạo lịch trình từ bản này** → trang tour → tạo báo giá.
2. Tạo báo giá từ tour: hệ thống tự lấy giá kỳ 2027 trong kho, tỷ giá 25.400, markup theo thị trường (Ấn 10–15%, Trung
   Quốc 12–18%, Âu – Mỹ 18–25%, …). Kiểm tra mức lợi nhuận.
3. **Gửi khách** → khách đồng ý → **Xác nhận** → hệ thống tự tạo đoàn ở trạng thái Chuẩn bị.

### 3.3 Nhập feedback đoàn

Xem cảnh 11 (form web). Nếu kiểm API nhập CSV, file có đủ cột:

- Dấu thời gian, mã tour, họ tên, quốc tịch;
- 8 tiêu chí 1–5: Hướng dẫn viên, Lịch trình, Khách sạn, Ăn uống, Xe, An toàn, Giá trị, Tổng thể;
- điểm giới thiệu 0–10, điều hài lòng nhất, điều cần cải thiện, đồng ý liên hệ.

Quốc tịch ghi tự do ("Indian", "中国", "대한민국", …). Hệ thống tự quy về quốc gia và thị trường.

---

## 4. Các báo giá và đoàn có sẵn để bấm thử nghiệp vụ thường

18 yêu cầu `DM-YC-27xx` (khởi hành 2027) có báo giá ở mọi trạng thái:

- Nháp ×3;
- Chờ duyệt ×1 (Sale gửi duyệt vì lợi nhuận 12%);
- Đã gửi ×4;
- Khách đang xem xét ×2 ("xin giảm 5% và đổi khách sạn ngày 2");
- Đã xác nhận ×3, mỗi báo giá đã tự sinh đoàn Chuẩn bị;
- Đã huỷ ×1;
- và 4 yêu cầu chưa báo giá.

Ngoài ra còn 508 báo giá lịch sử đã đi xong và 90 báo giá không thành (huỷ hoặc hết hạn, có lý do) để xem báo cáo.

---

## 5. Chứng minh AI hoạt động đúng (dành cho hội đồng/giảng viên)

**Ý tưởng:** dữ liệu sinh từ 36 quy luật biết trước, nên kết quả của AI được chấm như bài thi có đáp án.

1. `npx tsx db/demoset/verify.ts` (kết quả lưu ở `out/kiem-chung-quy-luat.txt`) so mỗi quy luật với điểm thị trường AI tính
   được. **Kết quả: 82/82 đúng chiều.** Ví dụ:

   | Quy luật | Thị trường | Dịch vụ | Kỳ vọng | AI tính được |
   | --- | --- | --- | --- | --- |
   | Khách Ấn chê nhà hàng hải sản (ăn kiêng) | Ấn Độ | Hải Sản Vịnh Ngọc | − | −0,81 · STRONG · 12 đoàn |
   | Khách Trung Quốc thích hải sản | Trung Quốc | Hải Sản Vịnh Ngọc | + | +0,81 · STRONG · 45 đoàn |
   | Khách lớn tuổi Đài Loan ngại leo | Đài Loan | Bản Cát Cát | − | −0,81 · STRONG |
   | Khách Hàn không hợp buffet Trung Hoa | Hàn Quốc | Buffet Hoa Hạ | − | −0,65 · STRONG |
   | Khách sạn xuống cấp (mọi thị trường) | Tất cả | Sea Pearl Nha Trang | − | −0,33 · STRONG |
   | Nhà hàng đổi bếp từ 04/2026 | Tất cả | Biển Xanh Mỹ Khê | + (hiện tại) | +0,16 |

2. **Chấm model thật khi tách ý kiến:** bật model thật → Quản trị → **Tách lại ý kiến** (`POST /ai/admin/opinions/reextract`)
   → `npx tsx db/demoset/verify.ts --opinions` in Precision/Recall/F1 so với `out/answer-key.json` (đáp án cho từng phản
   hồi: khía cạnh, chiều, dịch vụ).
3. **Chấm gợi ý:** `npx tsx db/demoset/probe.ts` gọi API gợi ý cho 12 yêu cầu và in xếp hạng, rủi ro, đề xuất. So với
   `out/ket-qua-goi-y.txt` để thấy kết quả lặp lại được.

Nói rõ phần nào do model, phần nào do backend:

| Phần | Do ai làm | Có phụ thuộc model? |
| --- | --- | --- |
| Điểm thị trường, độ tin cậy, rủi ro/thế mạnh | Backend (công thức, làm mượt, suy giảm theo thời gian) | Không, chỉ phụ thuộc ý kiến đầu vào |
| Đề xuất đổi dịch vụ | Backend (cùng khu vực, đúng nhãn, được thị trường khen) | Không |
| Ước giá, kiểm tra lịch trình | Engine giá + bộ luật | Không |
| Tách ý kiến từ câu chữ feedback | Model | **Có**, đo bằng `verify.ts --opinions` |
| Câu lý do, mô tả ngày, chọn dịch vụ trong nháp | Model (bị bộ kiểm tra chặn lại nếu sai luật) | **Có** |
| Trích xuất email yêu cầu, hỏi đáp tài liệu NCC | Model + RAG | **Có** |

---

## 6. Lưu ý và giới hạn đã biết

- **Lỗi schema (cần migration):** `target_type VARCHAR(12)` không chứa được `VEHICLE_ROUTE`, nên nhập feedback có chấm điểm
  "Xe" làm worker tách ý kiến lỗi. DB demo đã vá bằng `--fix-schema`. **Nếu demo trên DB chưa vá, cảnh 11 sẽ không ra ý
  kiến.**
- **AI giả lập** chọn trùng nhà hàng cho mọi bữa và trích xuất email đơn giản. Hỏi đáp tài liệu dùng vector giả nên trích
  nguồn không sát câu hỏi. Đây là giới hạn của bộ giả lập, không phải dữ liệu.
- Vé trẻ em đang để ẩn: bộ giả lập chọn trùng vé người lớn và vé trẻ em của cùng một điểm.
- Chạy lại `seed.ts` sẽ **xoá** mọi thứ đã bấm trong buổi demo (nháp, báo giá mới, feedback đã nhập). Sau đó phải chạy lại
  `ai:reindex` và `index-now.ts`.
