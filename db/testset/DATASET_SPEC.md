# Bộ dữ liệu test chuẩn (testset) — đặc tả

> Trạng thái: **Bộ 0–5 và quy tắc giá đã làm** (27/11/2026). Chi tiết dữ liệu và kịch bản test: [README.md](README.md). Cách dùng: [README.md](README.md).
> Nhánh: `feat/test-dataset` (từ `origin/main`). Toàn bộ dữ liệu là **hư cấu**, không phải giá hay NCC thật của BBK.

## 1. Mục tiêu

- Một bộ dữ liệu chung để cả team test cùng một nền, kết quả so sánh được với nhau.
- Đủ trạng thái để test mọi luồng: nhập giá → gửi duyệt → duyệt/trả lại → phiên bản mới → seller tra giá → lập báo giá.
- Có file PDF (hợp đồng, bảng giá, phụ lục) đi kèm để test phần đính kèm tài liệu và đọc tài liệu bằng AI (`/ai/documents/to-markdown`).
- Nạp lại được, xoá được, quay về trạng thái cũ được.
- **Làm từng bộ một:** chỉ làm bộ tiếp theo sau khi bộ trước đã nạp, xoá, nạp lại thành công và đã được duyệt.

## 2. Thứ tự làm

| Bộ | Nội dung | Số NCC |
|---|---|---|
| **0** | Xoá dữ liệu hiện có + danh mục nền (mùa, phân khúc, tỷ giá, người dùng test) | — |
| **1** | Lưu trú ✅ | 7 khách sạn |
| **2** | Nhà hàng, Cảnh điểm ✅ | 5 + 5 |
| **3** | Xe ✅ | 5 nhà xe |
| **4+5** | Đối tác, yêu cầu tour, tour, báo giá, đoàn (qua API) ✅ | 5 đối tác, 6 yêu cầu, 5 tour, 10 báo giá |

- Quy mô **5–8 NCC cho mỗi loại** dịch vụ, tổng khoảng 22 NCC. Như vậy mỗi tour đều có đủ khách sạn, nhà hàng, cảnh điểm và xe ở đúng tỉnh.
- NCC tập trung ở **4 cụm điểm đến**: Đà Nẵng–Hội An, Hà Nội–Hạ Long, Nha Trang, Phú Quốc. Tour và báo giá đi qua đúng các cụm này.
- Không có Visa: visa đã đưa ra khỏi báo giá (UC-D09) và không còn quy tắc giá visa.

### Ma trận trạng thái bảng giá (áp dụng cho mọi loại dịch vụ)

Mỗi loại dịch vụ đều có đủ các trạng thái sau, để màn danh sách, màn duyệt và kho giá đều có dữ liệu:

| Trạng thái | Ý nghĩa khi test |
|---|---|
| `DRAFT` | Nhân viên đang nhập dở |
| `PENDING` | Chờ Quản lý duyệt (gồm 1 bảng là v2 của bảng đã duyệt, để test so sánh phiên bản) |
| `APPROVED` | Đã vào kho giá, seller tra được, dùng được trong tour/báo giá |
| `RETURNED` | Bị trả lại, có lý do (`wrong_price`, `missing_surcharge`, `wrong_segment`) và ghi chú |
| `EXPIRED` | Hết hiệu lực (mùa 2026), không còn hiện khi tra giá |

Thêm một số trường hợp biên:
- 1 giá bị ẩn (`is_active = false`).
- 1 bảng giá theo phụ lục offer.
- 1 NCC `INACTIVE`.
- 1 NCC đang đàm phán, chưa có bảng giá được duyệt.

## 3. Cấu trúc thư mục (gom trong 1 folder)

```
db/testset/
├─ DATASET_SPEC.md            ← file này
├─ README.md                  ← cách dùng + bảng tài khoản + kịch bản test (viết sau cùng)
├─ sql/
│  ├─ 00_wipe.sql             ← xoá dữ liệu nghiệp vụ (mục 5)
│  ├─ 10_base.sql             ← mùa, phân khúc, tỷ giá, tài khoản test
│  ├─ 20_accommodation.sql  + 20_accommodation_down.sql
│  ├─ 30_dining_attraction.sql + _down.sql
│  ├─ 40_transport.sql      + _down.sql
│  ├─ 50_tours.sql          + _down.sql
│  └─ 60_quotes.sql         + _down.sql
├─ tools/                     ← script sinh PDF (HTML → PDF bằng Chrome headless) + copy ra 2 nơi bên dưới
└─ docs/                      ← (A) BẢN GỐC — dùng để test luồng UPLOAD PDF
   ├─ accommodation/TS-KS-01/
   │  ├─ HD-TS-KS-01-2027.pdf         hợp đồng
   │  ├─ BG-TS-KS-01-2027-v1.pdf      bảng giá NCC gửi
   │  ├─ BG-TS-KS-01-2027-v2.pdf      bảng giá sửa (khớp bảng giá v2)
   │  └─ PL-TS-KS-01-OFFER-01.pdf     phụ lục offer (nếu có)
   ├─ dining/…  ├─ attraction/…  └─ transport/…
```

### PDF nằm ở 3 nơi, cùng một bộ file

| | Nơi đặt | Dùng để làm gì |
|---|---|---|
| **A** | `BE/db/testset/docs/` | Bản gốc. Khi test, chọn file ở đây để **upload** (ô tài liệu lúc nhập giá, đọc tài liệu bằng AI, hồ sơ đoàn). |
| **B** | `FE/public/testset/` (bản copy) | Cho các link `documentUrl` trong DB mở được: `http://localhost:5174/testset/accommodation/TS-KS-01/HD-…pdf`. |
| **C** | `do an/Testset_Hoi_dong/` (ngoài 2 repo) | Để **mở cho hội đồng xem**. File đánh số theo thứ tự trình bày, kèm `00_MUC_LUC.pdf` liệt kê NCC → hợp đồng → bảng giá → trạng thái trong hệ thống. |

- Chỉ sửa ở A. Script trong `tools/` sinh lại PDF và copy sang B và C.
- B nằm trong repo FE nên cần commit riêng bên FE.
- C không commit, vì chỉ dùng để trình bày.

Quy ước chung:
- Mọi mã NCC bắt đầu bằng `TS-` (`TS-KS-01`, `TS-NH-01`, `TS-CD-01`, `TS-XE-01`). Số hợp đồng là `HD-TS-…`. Số báo giá là `TS-Q…`.
- Danh mục (mùa, phân khúc) dùng mã cố định, được liệt kê sẵn trong file `_down` để xoá đúng.
- Không dùng id cố định. Mỗi file tự `BEGIN/COMMIT` và có guard: đã có thì bỏ qua, có một nửa thì báo lỗi.
- Mỗi file `_down.sql` xoá theo chiều ngược phụ thuộc, và xoá **cả dữ liệu team tự tạo trên UI** nếu gắn với NCC `TS-` (bảng giá, giá, báo giá…).
- Bộ testset **không** gắn vào `db:seed:demo`, vì e2e đang dùng bộ đó trên DB `_test` riêng.

## 4. Nội dung từng bộ

### Bộ 0 — Danh mục nền (`10_base.sql`)

- **Mùa 2027:** Thấp điểm (`TS-THAP-27`), Cao điểm hè (`TS-HE-27`), Lễ Tết (`TS-TET-27`, priority cao hơn, có % phụ thu mặc định).
- **Phân khúc thị trường:** Đài Loan (`TW`), Trung Quốc (`CN`), Hồng Kông–Macao (`HKMO`), mỗi phân khúc có biên lợi nhuận min/max và danh sách quốc gia.
- **Tham số:** tỷ giá USD/VND, thuế.
- **Tài khoản:** giữ các tài khoản dev đang có (`QT-ADMIN`, `TQ-01`, `QL-*`, `NV-*`, `SALE-*`, mật khẩu dev). Chỉ thêm tài khoản nếu thiếu role nào đó.

### Bộ 1 — Lưu trú (6 khách sạn)

Tỉnh theo danh mục 34 tỉnh/thành sau sáp nhập 2025: Hội An thuộc TP. Đà Nẵng, Phú Quốc thuộc An Giang.

| Mã | Khách sạn (hư cấu) | Tỉnh | Hạng | Loại hợp đồng | Tiền |
|---|---|---|---|---|---|
| TS-KS-01 | Khách sạn Biển Ngọc | Đà Nẵng | 4★ STANDARD | Hợp đồng năm | VND |
| TS-KS-02 | Hội An Lantern Riverside | Đà Nẵng | 4★ STANDARD | Hợp đồng mùa (hè) | VND |
| TS-KS-03 | Hạ Long Pearl Bay | Quảng Ninh | 5★ INTERNATIONAL | Hợp đồng nguyên tắc + 2 phụ lục offer | USD |
| TS-KS-04 | Hanoi Old Quarter Lotus | Hà Nội | 3★ STANDARD | Hợp đồng năm | VND |
| TS-KS-05 | Nha Trang Coral Resort | Khánh Hòa | 5★ LOCAL | Hợp đồng năm + phụ lục ưu đãi | VND |
| TS-KS-06 | Phú Quốc Sunset Villa | An Giang | 5★ NEAR_THRESHOLD | Đang đàm phán (`negotiating`) | USD |
| TS-KS-07 | Khách sạn Hương Cau Huế | Huế | 3★ STANDARD | Hợp đồng năm 2026 — NCC `INACTIVE` | VND |

- Mỗi khách sạn có 3–4 hạng phòng (Superior / Deluxe / Suite / Family), có cả 1 phòng ROH, và tên đủ 3 thứ tiếng vi/en/zh.
- Giá theo mùa × phân khúc, có giá chung và giá offer, phụ thu phòng đơn, FOC (ví dụ 15+1).
- Trạng thái bảng giá phủ đủ mọi trường hợp:
  - KS-01: v1 APPROVED → v2 PENDING (test so sánh phiên bản).
  - KS-02: APPROVED.
  - KS-03: APPROVED theo phụ lục offer.
  - KS-04: Thấp điểm APPROVED; Hè RETURNED, lý do `wrong_price`.
  - KS-05: Cuối 2026 v1 EXPIRED → v2 APPROVED; Thấp điểm APPROVED; Hè PENDING (phụ lục ưu đãi); 1 giá bị ẩn; 1 hạng phòng ngừng bán.
  - KS-06: DRAFT.
  - KS-07: APPROVED (Cuối 2026), NCC đã ngừng hợp tác.
- Mỗi bảng giá có lịch sử duyệt (`price_sheet_approval_history`) khớp với trạng thái của nó.
- Có 1 người liên hệ chính cho mỗi NCC (số điện thoại/email hư cấu, đuôi `@example.com`).

### Bộ 2 — Nhà hàng (5) + Cảnh điểm (5)

Theo đúng cách app nhập giá: **nhà hàng** dùng bảng giá USD/khách, không chia phân khúc (một suất = một ô). **Cảnh điểm** nhập giá vé VND/khách **áp mọi thị trường** thẳng vào Kho giá (`attraction-prices`, không qua duyệt), gắn HĐ + mùa hoặc quanh năm không HĐ. Bảng giá vé chia phân khúc là mô hình cũ (trước `ed0e697`), không dựng.

| Mã | Cơ sở (hư cấu) | Tỉnh | Hợp đồng | Bảng giá |
|---|---|---|---|---|
| TS-NH-01 | Nhà hàng Hải sản Mây Biển | Đà Nẵng | Năm 2027, FOC 20+1 | Thấp điểm APPROVED · Hè PENDING |
| TS-NH-02 | Nhà hàng Phố Hội | Đà Nẵng (Hội An) | Mùa hè 2027 | Hè APPROVED |
| TS-NH-03 | Nhà hàng Kim Long (món Hoa) | Hà Nội | Năm 2027, FOC 15+1 | Thấp điểm APPROVED · Hè RETURNED (`other`) |
| TS-NH-04 | Buffet Vịnh Ngọc | Quảng Ninh | Năm 2027, FOC 10+1 theo quy tắc (bảng giá không ghi FOC) | Thấp điểm v1 EXPIRED → v2 APPROVED · Hè DRAFT |
| TS-NH-05 | Nhà hàng chay Tịnh Tâm | Khánh Hòa | 10/2026 – 09/2027 | Cuối 2026 APPROVED · Thấp điểm APPROVED |
| TS-CD-01 | Khu du lịch Đỉnh Mây (cáp treo) | Đà Nẵng | Năm 2027 | Giá vé mùa Thấp điểm + Hè |
| TS-CD-02 | Du thuyền Vịnh Ngọc | Quảng Ninh | Năm 2027 | Giá vé mùa Thấp điểm + Hè |
| TS-CD-03 | Show Ký Ức Phố Cổ | Hà Nội | Không HĐ | Giá trực tiếp 2027 |
| TS-CD-04 | Tour đảo San Hô Xanh | Khánh Hòa | 10/2026 – 09/2027 | Giá vé mùa Cuối 2026 + Thấp điểm |
| TS-CD-05 | Bảo tàng Gốm Cổ | Đà Nẵng | Không HĐ | Giá trực tiếp 2026 + 2027, 1 vé ngừng bán |

### Bộ 3 — Xe (5 nhà xe)

Bảng giá VND/chuyến × 3 phân khúc, có giá km phát sinh. Một bảng giá chỉ có một ô cho mỗi tuyến × phân khúc, nên **mỗi tuyến ứng với một cỡ xe** (ví dụ "Đón/tiễn sân bay Đà Nẵng – xe 16 chỗ" và "– xe 29 chỗ"). Ô giá gắn `vehicle_type`, để báo giá gợi ý xe đủ chỗ.

| Mã | Nhà xe (hư cấu) | Tỉnh / vùng | Tuyến | Bảng giá |
|---|---|---|---|---|
| TS-XE-01 | Xe du lịch Sông Hàn | Đà Nẵng / Trung | 6 (sân bay 16/29/45, ĐN–Hội An 29/45, ĐN–Đỉnh Mây 29) | Thấp điểm + Hè APPROVED |
| TS-XE-02 | Vận tải Hồng Hà | Hà Nội / Bắc | 5 (Nội Bài 16/29, HN–Hạ Long 29/45, city tour 29) | Thấp điểm APPROVED · Hè PENDING |
| TS-XE-03 | Vận chuyển Biển Xanh | Khánh Hòa / Trung | 3 (Cam Ranh 16/29, city tour 29) | Cuối 2026 APPROVED · Thấp điểm v1 APPROVED → v2 PENDING |
| TS-XE-04 | Lữ hành Đảo Ngọc | An Giang (Phú Quốc) / Nam | 2 | HĐ đang đàm phán · Thấp điểm DRAFT |
| TS-XE-05 | Hạ Long Limousine | Quảng Ninh / Bắc | 1 | NCC `INACTIVE` · Cuối 2026 APPROVED |

### Bộ 4+5 — Đối tác, yêu cầu tour, tour, báo giá ✅

**Cách nạp: gọi API thật**, không viết SQL, qua script `db/testset/api/50_sales.mjs`, đăng nhập bằng tài khoản dev.
- Lý do: báo giá có hàng chục cột do app tính (số lượng giá vốn/giá bán, FOC, phụ thu phòng đơn, điều chỉnh theo quy tắc giá, tổng do trigger tính). Mọi chuyển trạng thái đều qua hàm DB. Gọi API thì dữ liệu giống hệt khi người dùng bấm trên UI, `audit_log` ghi đúng người.
- Cần API đang chạy (mặc định `http://localhost:3000`, đổi bằng `TESTSET_API_URL`).
- Mã tour (`TM-xxxx`) và số báo giá do app tự sinh. Dữ liệu testset được nhận diện qua **đối tác `TS-AG-*`** và **yêu cầu tour `TS-YC-*`**. Mọi tour đều tạo từ một yêu cầu `TS-YC-*`.
- Ngày tạo/gửi/chốt sẽ là thời điểm chạy script. Không chỉnh lùi ngày.
- Gỡ: `50_sales_down.sql` xoá báo giá, đoàn, tour, yêu cầu, đối tác gắn với `TS-AG-*` và `TS-YC-*`.

#### Đối tác đại lý (5)

| Mã | Đối tác (hư cấu) | Quốc gia | Ghi chú test |
|---|---|---|---|
| TS-AG-01 | Hoa Mỹ Lữ Hành (華美旅行社) | Đài Loan | Đối tác chính, nhiều báo giá nhất |
| TS-AG-02 | Đài Trung Tinh Quang Travel | Đài Loan | 1 yêu cầu, 1 báo giá đã chốt |
| TS-AG-03 | Quảng Châu Thiên Hành Quốc Lữ | Trung Quốc | Báo giá bị huỷ |
| TS-AG-04 | Hương Giang Hoàn Cầu Tours | Hồng Kông | Báo giá chờ duyệt / bị trả về |
| TS-AG-05 | Áo Môn Kim Liên Lữ Du | Macao | **Không có giao dịch**, để test xoá đối tác |

Hạn chế dịch vụ theo đối tác (`partner_service_restriction`) gắn với nhà hàng, nên để sang bộ 2.

#### Yêu cầu tour (6)

| Mã | Đối tác | Nội dung | Điểm cần test |
|---|---|---|---|
| TS-YC-01 | AG-01 | Đà Nẵng – Hội An 4N3Đ, 20 khách + 1 HDV, 4★, phân khúc TW | Có `source_text` (email gốc tiếng Trung) để test AI đọc yêu cầu |
| TS-YC-02 | AG-01 | Hà Nội – Hạ Long 5N4Đ, 15 khách, 5★ | Có ngân sách/khách |
| TS-YC-03 | AG-02 | Nha Trang 4N3Đ, 30 khách | Dẫn tới báo giá đã chốt + đoàn |
| TS-YC-04 | AG-03 | Đà Nẵng 3N2Đ, 25 khách, phân khúc CN | Dẫn tới báo giá bị huỷ |
| TS-YC-05 | AG-04 | Hà Nội – Hạ Long 4N3Đ, 18 khách, phân khúc HKMO | Dẫn tới báo giá chờ duyệt / bị trả về |
| TS-YC-06 | AG-01 | Phú Quốc 4N3Đ, 12 khách | **Chưa có tour**, để test tạo tour từ yêu cầu |

#### Tour (5, mỗi tour gắn một yêu cầu)

Tour 01 → YC-01, 02 → YC-02, 03 → YC-03, 04 → YC-04, 05 → YC-05. Mỗi ngày có tỉnh, số đêm, tiêu đề. Khi lập báo giá, app tự tạo bản sao tour (gắn cùng yêu cầu) nên tổng số tour trong DB lớn hơn 5.
- **Phòng khách sạn** gắn với giá APPROVED của bộ 1.
- **Ăn, xe, vé** gắn với giá APPROVED của bộ 2–3 (nhà hàng, cảnh điểm, xe ở cùng tỉnh).

#### Báo giá (10, tạo qua API)

| # | Sale | Đối tác / tour | Trạng thái | Điểm cần test |
|---|---|---|---|---|
| Q1 | SALE-01 | AG-01 / T01 | `DRAFT` | Nháp đơn giản, 20+1 khách |
| Q2 | SALE-01 | AG-01 / T01 | `DRAFT` | 2 phương án (KS 4★ vs 5★) + 3 mức số khách 10–14 / 15–19 / 20–25 |
| Q3 | SALE-02 | AG-04 / T05 | `DRAFT`, duyệt `PENDING` | Chờ Tổng quản duyệt |
| Q4 | SALE-02 | AG-04 / T05 | `DRAFT`, duyệt `REJECTED` | Bị Tổng quản trả về, có lý do |
| Q5 | SALE-02 | AG-01 / T02 | `DRAFT`, duyệt `APPROVED` | Đã duyệt, chờ sale gửi khách |
| Q6 | SALE-01 | AG-01 / T02 | `SENT` | Đã gửi khách |
| Q7 | SALE-01 | AG-01 / T01 | `UNDER_REVIEW`, **v1 → v2** | Khách thương lượng, có phiên bản 2 kèm lý do |
| Q8 | SALE-01 | AG-02 / T03 | `CONFIRMED` + dự toán + 1 đoàn `PREPARING` | Báo giá chốt, ai cũng xem được |
| Q9 | SALE-01 | AG-03 / T04 | `CANCELLED` | Lý do huỷ "khách chuyển sang công ty khác" |
| Q10 | SALE-01 | AG-01 / T02 | `DRAFT`, chia sẻ cho SALE-02 | Người cộng tác |

- Báo giá tính bằng USD (API chỉ nhận USD); tỷ giá lấy theo kỳ tỷ giá do Tổng quản cấu hình (DB dev mẫu: 25.400 VND/USD, `db/seed/05_dev_exchange_rate.sql`), markup 12–18% theo phân khúc.
- Không có trạng thái `READY`, vì app không còn luồng nào dùng tới.
- **Để có báo giá chờ duyệt:** SALE có quyền gửi thẳng (`quotation.send_direct`). Script sẽ thêm một override REVOKE quyền này cho **SALE-02** (`user_permission`), để SALE-02 phải gửi Tổng quản (`TQ-01`) duyệt. SALE-01 vẫn gửi thẳng như bình thường. File down sẽ gỡ override này.
- Không gửi email thật (`/emails` cần SMTP). Gửi khách dùng `POST /quotations/:id/send`.

#### Cần chốt

1. ✅ Làm bộ 2–3 trước (đã xong 27/11/2026).
2. ✅ Thu quyền gửi thẳng của SALE-02 (đã làm).
3. ✅ Quy tắc giá: `api/45_pricing_rules.mjs`, nạp trước báo giá (15 quy tắc, xem README).

### Khảo sát & đánh giá NCC (`api/60_surveys.mjs`) ✅

11 phiếu cho 10 NCC, tạo qua API (`POST /surveys` → `/submit` → `/review`) bằng nhân viên giá và Quản lý của bộ phận phụ trách. Đủ 3 trạng thái (nháp / chờ Quản lý / đã nhận xét), đủ 3 kết luận (đề xuất / có điều kiện / không đề xuất), một NCC có 2 lần khảo sát để thấy xu hướng. Nhà hàng, cảnh điểm, xe để trống tiêu chí không áp dụng (Phòng, Ăn sáng; xe bỏ cả Vị trí) và thêm tiêu chí riêng. Gỡ: `sql/60_surveys_down.sql`. Chi tiết từng phiếu ở README.

## 5. Xoá dữ liệu hiện có (`00_wipe.sql`)

**Trước khi xoá:** chụp snapshot DB local bằng `pg_dump -Fc`, lưu vào `db/testset/.backups/<ngày>.dump` (thư mục này đưa vào `.gitignore`). Muốn quay lại thì `pg_restore --clean`.

**Giữ lại** (danh mục hệ thống do migration hoặc seed dev tạo ra):
role, permission, role_permission, department (5 bộ phận thật), app_user + user_role + user_department của tài khoản dev, star_tier, contract_kind, country VN, administrative_area (34 tỉnh), vehicle_region, vehicle_type, estimate_category, feedback_criterion, survey_criteria, pricing_event (Noel, Tết, 30/4, 2/9, DIFF), reference `MARGIN_FLOOR_PCT`, pgmigrations.

**Xoá hết** (dữ liệu nghiệp vụ và demo hiện có trên DB local, hiện khoảng 7 NCC, 16 báo giá, 20 tour, 8 đoàn):
- NCC và mọi thứ gắn với NCC: supplier, contact, hotel, room_type, restaurant, menu_package, attraction, ticket_type, vehicle_route, visa_*, internal_visa_rate*.
- Hợp đồng và giá: price_contract, contract_addendum, price_sheet*, service_price.
- Danh mục nghiệp vụ: season, market_segment.
- Quy tắc giá: pricing_rule*, pricing_event_range.
- Đối tác và tour: partner_agent*, tour_request*, tour, tour_day*, tour_item.
- Báo giá: quotation* (mọi bảng con), cost_estimate*, reference_no, reference_history.
- Đoàn: travel_group, group_*.
- Phản hồi và khảo sát: feedback_form, quotation_feedback*, surveys, survey_scores.
- Thông báo: notification.
- AI: ai_call_log, ai_conversation, ai_message, ai_index_job, knowledge_chunk. Sau khi nạp bộ mới sẽ chạy `npm run ai:reindex`.
- audit_log.
- Toàn bộ namespace `DEMO-RP3-*`: user, role, department, reference.

**Phạm vi:** việc xoá chỉ tác động lên **DB local của bạn** (Docker volume, cổng 5433). Không đụng tới DB `_test` của e2e. Các file `db/demo/*.sql` trong repo **vẫn giữ**, vì e2e cần chúng.

## 6. Lệnh

Xem [README.md](README.md). Các lệnh chạy qua `node scripts/db-testset.mjs <snapshot|restore|wipe|up|down|reset|fresh|docs>`. AGENTS.md cấm sửa `package.json` trong PR tính năng, nên muốn có alias `npm run` thì làm một PR riêng.

## 7. Kiểm tra mỗi bộ

1. Nạp trên DB đã wipe, sau đó nạp lần 2 và kiểm tra nó tự bỏ qua.
2. Chạy `_down`, rồi nạp lại.
3. Đăng nhập FE bằng từng role, kiểm tra màn tương ứng có dữ liệu và mở được PDF.
4. Chạy `npm run test:e2e`, phải vẫn xanh.

## 8. Đã chốt / còn mở

- ✅ PDF đặt ở 3 nơi A/B/C (mục 3). Script sinh PDF giữ trong `db/testset/tools/`.
- ✅ Quy mô 5–8 NCC mỗi loại, có tour, bảng giá đủ trạng thái.
- ⏳ Có xoá `audit_log` và dữ liệu AI (mục 5) không? Đề xuất: **xoá**, rồi chạy `ai:reindex` sau khi nạp.
