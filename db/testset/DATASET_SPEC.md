# Bộ dữ liệu test chuẩn (testset) — đặc tả

> Trạng thái: **Bộ 0 + Bộ 1 đã làm** (27/11/2026). Bộ 2–5 chưa làm. Cách dùng: [README.md](README.md).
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
| **2** | Nhà hàng, Cảnh điểm | 5 + 5 |
| **3** | Xe | 5 nhà xe |
| **4** | Tour mẫu (lịch trình theo ngày, gắn dịch vụ của bộ 1–3) | 6 tour |
| **5** | Quy tắc giá, đối tác, yêu cầu tour, báo giá, đoàn | dùng dữ liệu bộ 1–4 |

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
  - KS-04: RETURNED, lý do `wrong_price`.
  - KS-05: Cuối 2026 v1 EXPIRED → v2 APPROVED; Thấp điểm APPROVED; Hè PENDING (phụ lục ưu đãi); 1 giá bị ẩn; 1 hạng phòng ngừng bán.
  - KS-06: DRAFT.
  - KS-07: APPROVED (Cuối 2026), NCC đã ngừng hợp tác.
- Mỗi bảng giá có lịch sử duyệt (`price_sheet_approval_history`) khớp với trạng thái của nó.
- Có 1 người liên hệ chính cho mỗi NCC (số điện thoại/email hư cấu, đuôi `@example.com`).

### Bộ 2 — Nhà hàng (5) + Cảnh điểm (5)

- **Nhà hàng:** nhiều kiểu ẩm thực (Việt, Hoa, hải sản, buffet, chay). Mỗi nhà hàng có 2–3 suất ăn (`menu_package` kèm danh sách món), có số khách tối thiểu, giá/pax, và 1 suất đã ngừng bán.
- **Cảnh điểm:** Bà Nà (hư cấu hoá), vịnh, bảo tàng, show diễn, cáp treo. Vé người lớn / trẻ em / người cao tuổi, có điều kiện áp dụng.
- Trạng thái bảng giá trộn như bộ 1.

### Bộ 3 — Xe (5 nhà xe)

- Mỗi nhà xe thuộc một vùng (Bắc / Trung / Nam), có tuyến (đón sân bay, city tour, liên tỉnh) với số km và số giờ chuẩn.
- Giá theo loại xe (dùng loại xe đang có: 4/7/16/29/45 chỗ), có giá km phát sinh.

### Bộ 4 — Tour mẫu (6 tour)

| Mã | Tour | Ngày/đêm | Trạng thái |
|---|---|---|---|
| TS-T01 | Đà Nẵng – Hội An – Bà Nà | 4N3Đ | ACTIVE |
| TS-T02 | Hà Nội – Hạ Long | 5N4Đ | ACTIVE |
| TS-T03 | Nha Trang biển đảo | 4N3Đ | ACTIVE |
| TS-T04 | Phú Quốc nghỉ dưỡng | 4N3Đ | DRAFT |
| TS-T05 | Xuyên Việt Hà Nội – Đà Nẵng – Hội An | 7N6Đ | ACTIVE (tour dài, nhiều tỉnh) |
| TS-T06 | Hạ Long 2N1Đ (bản cũ) | 2N1Đ | ARCHIVED |

- Mỗi ngày có tỉnh (`tour_day_area`), số đêm và tiêu đề.
- Mỗi ngày gắn các dịch vụ (`tour_item`): phòng, suất ăn, vé, tuyến xe, đều lấy từ bảng giá đã **APPROVED** của bộ 1–3.
- Mô tả tour có đủ 3 thứ tiếng.

### Bộ 5 — Nghiệp vụ báo giá (đặc tả chi tiết khi tới bước này)

- Quy tắc giá (FOC, phụ thu, sự kiện giá), 3 đối tác (agent Đài Loan, Trung Quốc, Hồng Kông), 3 yêu cầu tour.
- Báo giá phủ đủ trạng thái: `DRAFT`, `READY`, chờ Tổng quản duyệt (`approval_status = PENDING`), `REJECTED`, `SENT`, `UNDER_REVIEW`, `CONFIRMED`, `CANCELLED`.
- Báo giá còn có: nhiều phiên bản, người cộng tác, nhiều mức số khách (pax tier).
- 1 đoàn sinh từ báo giá đã chốt.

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
