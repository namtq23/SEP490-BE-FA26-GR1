# Bộ dữ liệu test chuẩn (testset)

Một bộ dữ liệu **hư cấu** chung để cả team test cùng một nền. Chỉ dùng trên DB local (Docker, cổng 5433).
Đặc tả và các quyết định: [DATASET_SPEC.md](DATASET_SPEC.md).
Hướng dẫn từng bước cho cả nhóm (cài đặt, nạp, test, quay về dữ liệu chuẩn, lỗi thường gặp): [HUONG_DAN_SU_DUNG.md](HUONG_DAN_SU_DUNG.md).

## Dùng nhanh

```bash
docker compose up -d db                     # cần container db đang chạy
node scripts/db-testset.mjs fresh           # snapshot → xoá dữ liệu cũ → nạp bộ chuẩn
node scripts/db-testset.mjs docs            # (tuỳ chọn) sinh lại PDF sau khi sửa dữ liệu
npm run ai:reindex                          # cho AI học lại từ dữ liệu mới
```

| Lệnh `node scripts/db-testset.mjs …` | Tác dụng |
|---|---|
| `snapshot` | `pg_dump` DB local → `db/testset/.backups/<thời điểm>.dump` (không commit) |
| `restore <file>` | Khôi phục DB từ một snapshot |
| `wipe` | Tự snapshot, rồi xoá mọi dữ liệu nghiệp vụ (giữ danh mục hệ thống + 10 tài khoản dev) |
| `up` | Nạp các bộ theo thứ tự. Bộ đã có thì bỏ qua |
| `down` | Gỡ các bộ theo thứ tự ngược, gồm cả dữ liệu team tạo thêm trên UI cho NCC `TS-*` |
| `reset` | `down` rồi `up`: test xong muốn về lại trạng thái chuẩn |
| `fresh` | `snapshot` + `wipe` + `up` |
| `docs` | Sinh lại PDF từ dữ liệu trong DB (cần Chrome, Brave hoặc Edge; có thể đặt `CHROME_PATH`) |

Script tự dùng `postgres://bbk:bbk_dev_password@localhost:5433/bbk_travel`. Muốn dùng DB khác thì đặt `DATABASE_URL`. Script từ chối chạy khi `NODE_ENV=production`.

## Tài khoản (mật khẩu `Dev@123456`)

| Mã | Vai trò | Dùng để |
|---|---|---|
| `NV-LT` | Nhân viên giá – Lưu trú | Nhập/sửa bảng giá khách sạn, gửi duyệt |
| `QL-LT` | Quản lý – Lưu trú | Duyệt / trả lại bảng giá khách sạn |
| `SALE-01`, `SALE-02` | Sale | Tra giá, lập báo giá |
| `TQ-01` | Tổng quản | Duyệt báo giá |
| `QT-ADMIN` | Quản trị | Danh mục, người dùng, phân quyền |
| `NV-NH`, `QL-NH` | Nhân viên / Quản lý Nhà hàng–Cảnh điểm | Bộ 2 |
| `NV-XV`, `QL-XV` | Nhân viên / Quản lý Xe–Visa | Bộ 3 |

## Đã có

| Bộ | File | Nội dung |
|---|---|---|
| 0 | `sql/10_base.sql` | 5 mùa (`TS-CUOI-26`, `TS-THAP-27`, `TS-TET-27`, `TS-HE-27`, `TS-THU-27`), 3 phân khúc (`TW`, `CN`, `HKMO`) |
| 1 | `sql/20_accommodation.sql` | 7 khách sạn `TS-KS-01..07`: 26 hạng phòng, 7 HĐ, 3 phụ lục, 15 bảng giá (VND) |
| 2 | `sql/30_dining_attraction.sql` | 5 nhà hàng `TS-NH-01..05` (12 suất ăn, bảng giá USD/khách, không chia phân khúc) + 5 cảnh điểm `TS-CD-01..05` (giá vé áp mọi thị trường nhập thẳng vào Kho giá: 3 theo HĐ + mùa, 2 quanh năm không HĐ) |
| 3 | `sql/40_transport.sql` | 5 nhà xe `TS-XE-01..05`: 17 tuyến (mỗi tuyến một cỡ xe 16/29/45 chỗ), 9 bảng giá VND/chuyến có km phát sinh |
| Quy tắc | `api/45_pricing_rules.mjs` (gọi API) | 9 quy tắc chung `QT-0001..0009` (Tổng quản) + 6 quy tắc riêng NCC `QT-0010..0015` (Quản lý từng bộ phận) |
| 4+5 | `api/50_sales.mjs` (gọi API) | 5 đối tác `TS-AG-01..05`, 6 yêu cầu tour `TS-YC-01..06`, 5 tour (+ bản sao app tự tạo khi lập báo giá), 10 báo giá (11 bản, Q7 có v2), 1 đoàn, 1 dự toán |
| Khảo sát | `api/60_surveys.mjs` (gọi API) | 11 phiếu đánh giá NCC của nhân viên giá cho 10 NCC: 8 đã được Quản lý nhận xét, 2 chờ nhận xét, 1 nháp |

Tổng: 22 NCC, 20 hợp đồng, 34 bảng giá, 211 giá trong kho, 67 PDF. Quy tắc giá, bộ 4+5 và khảo sát tạo **qua API thật** nên cần API chạy (mặc định `http://localhost:3000/api/v1`, đổi bằng `TESTSET_API_URL`); số báo giá và mã tour do app tự sinh. `_helpers.sql` chứa các hàm dùng chung (tạo NCC, bảng giá, duyệt như app, gỡ NCC), được script tự nạp.

### Kịch bản test

| Muốn test | Đăng nhập | Dữ liệu |
|---|---|---|
| Duyệt bảng giá | `QL-LT` / `QL-NH` / `QL-XV` → Duyệt giá | Lưu trú 3 bảng (KS-01 **v2**, KS-03 phụ lục offer, KS-05 phụ lục ưu đãi) · Nhà hàng 1 bảng (NH-01 Hè) · Xe 2 bảng (XE-02 Hè, XE-03 **v2** tăng 6%) |
| Sửa bảng bị trả lại | `NV-LT` / `NV-NH` → Bảng giá → Bị trả về | KS-04 Hè (`wrong_price`, nhập thấp 5%) · NH-03 Hè (`other`). PDF đính kèm là bản **đúng** của NCC để đối chiếu |
| Nhập tiếp bảng nháp | `NV-*` | KS-01 Tết, KS-06 (HĐ đang đàm phán), NH-04 Hè, XE-04 (HĐ đang đàm phán) |
| Phiên bản / hết hiệu lực | `NV-LT`, `NV-NH` | KS-05 Cuối 2026 v1 → v2 · NH-04 Thấp điểm v1 → v2 (giảm 5%) |
| Giá vé cảnh điểm (không qua duyệt) | `NV-NH` → Bảng giá → chọn NCC cảnh điểm | CD-01 / CD-02 (HĐ 2027, mùa Thấp điểm + Hè) · CD-04 (HĐ 10/2026–09/2027, mùa Cuối 2026 + Thấp điểm) · CD-03 quanh năm 2027 · CD-05 quanh năm 2026 + 2027, 1 vé ngừng bán |
| Tra giá hôm nay (12/2026) | `SALE-01` | KS-05, KS-07, NH-05, CD-04, CD-05 (2026), XE-03, XE-05 |
| Giá bị ẩn | `QL-LT` → Kho giá | KS-05 Premier × HKMO × Thấp điểm (`is_active = false`) |
| NCC ngừng hợp tác | bất kỳ | KS-07 Hương Cau Huế, XE-05 Hạ Long Limousine (`INACTIVE`) |
| Mục ngừng bán | `NV-LT` | KS-05 "Bungalow vườn (ngừng bán)". **Lỗi đã biết:** vẫn bị tính vào tiến độ (12/15) |
| Chọn xe theo số chỗ | `SALE-01` (khi làm báo giá) | Mỗi tuyến có loại xe 16/29/45 chỗ |
| Upload PDF | `NV-*` → bảng giá → Tài liệu giá → Thêm tài liệu | Chọn file trong `db/testset/docs/<loại>/…` |

### Kịch bản test quy tắc giá

Quy tắc nạp **trước** báo giá, nên app đã tự áp quy tắc khi tạo các báo giá mẫu. Mã `QT-…` do app sinh.

| Mã | Quy tắc | Loại | Khớp báo giá mẫu? | Để test |
|---|---|---|---|---|
| QT-0001 | Phụ thu cuối tuần KS 4–5★ (+10%, đêm T6/T7) | Chung | Có: Q1, Q2, Q7, Q9, Q10 | Phụ thu theo thứ trong tuần + hạng sao |
| QT-0002 | Phụ thu Tết (+25%, sự kiện `tet`) | Chung | Không | Lập báo giá đi 04–11/02/2027 để thấy áp |
| QT-0003 | Phụ thu Giáng sinh – Năm mới (+15%) | Chung | Không | Báo giá đi 24/12/2026 – 01/01/2027 |
| QT-0004 | Giảm 5% ăn uống đoàn từ 25 khách | Chung | Có: Q8, Q9 | Điều kiện số khách |
| QT-0005 | FOC vé tham quan 15+1 | Chung | Có: mọi báo giá có vé | FOC theo quy tắc |
| QT-0006 | Markup thị trường Trung Quốc 10% | Chung | Có: Q9 | Markup theo phân khúc |
| QT-0007 | Ở tối thiểu 2 đêm KS 5★ cận chuẩn mùa hè | Chung | Không | MIN_STAY |
| QT-0008 | Phụ thu DIFF +20% | Chung, **tạm tắt** | Không | Bật lại rồi tính lại báo giá |
| QT-0009 | Khuyến mãi hè 2026 −8% | Chung, **hết hạn** | Không | Quy tắc hết hiệu lực |
| QT-0010 | Biển Ngọc giảm 10% đoàn từ 20 khách | Riêng KS-01 | Có: Q1, Q2, Q7, Q9 | Quy tắc riêng + chung cộng dồn |
| QT-0011 | Pearl Bay phụ thu tối thứ Bảy +300.000đ | Riêng KS-03 | Không | Phụ thu số tiền cố định |
| QT-0012 | Coral Resort ở tối thiểu 2 đêm cuối năm | Riêng KS-05 | Không (Q8 ở 3 đêm) | Báo giá ở 1 đêm để thấy cảnh báo |
| QT-0013 | Buffet Vịnh Ngọc FOC 10+1 | Riêng NH-04 | Có: Q3, Q4, Q5, Q6, Q10 | Bảng giá NH-04 **không ghi FOC** nên quy tắc FOC được áp. Ô giá có FOC thì FOC của ô được ưu tiên (`pricing-engine/price-item.ts`) |
| QT-0014 | Đỉnh Mây giảm 5% đoàn từ 20 khách | Riêng CD-01 | Có: Q1, Q2, Q7 | Giảm giá vé |
| QT-0015 | Sông Hàn phụ thu đặt gấp dưới 7 ngày | Riêng XE-01 | Không | Điều kiện `days_before` |

Quản lý chỉ tạo/sửa được quy tắc thuộc bộ phận mình (`QL-LT` lưu trú, `QL-NH` nhà hàng–cảnh điểm, `QL-XV` xe). Tổng quản không bị giới hạn.

### Kịch bản test báo giá (bộ 4+5)

| # | Đăng nhập | Báo giá | Trạng thái | Để test |
|---|---|---|---|---|
| Q1 | `SALE-01` | Đà Nẵng – Hội An – Đỉnh Mây, 10/03/2027, 20+1 | Nháp | Sửa, gửi khách |
| Q2 | `SALE-01` | như Q1, 17/03/2027 | Nháp | 3 mức số khách (10–14/15–19/20–25), 2 phương án KS (A Deluxe / B Junior Suite) |
| Q3 | `SALE-02` → `TQ-01` | Hà Nội – Hạ Long 4N3Đ, HKMO | Chờ Tổng quản duyệt | Tổng quản duyệt / trả về |
| Q4 | `SALE-02` | như Q3, 05/04/2027 | Tổng quản trả về (có lý do) | Sale sửa rồi gửi duyệt lại |
| Q5 | `SALE-02` | Hà Nội – Hạ Long 5N4Đ | Đã duyệt, chưa gửi | Sale gửi khách sau khi được duyệt |
| Q6 | `SALE-01` | Hà Nội – Hạ Long 5N4Đ | Đã gửi | Khách xác nhận / thương lượng / huỷ |
| Q7 | `SALE-01` | Đà Nẵng – Hội An, 07/04/2027 | v1 khách thương lượng → **v2** markup 12% | So sánh phiên bản, lãi gộp dưới sàn 12% |
| Q8 | `SALE-01` | Nha Trang biển đảo, 15/12/2026, 30+2 | **Đã xác nhận** + dự toán + đoàn | Ai cũng xem được; vận hành đoàn |
| Q9 | `SALE-01` | Đà Nẵng tiết kiệm 3N2Đ, khách CN | Huỷ (có lý do) | Chịu markup thị trường CN 10% (QT-0006) và giảm giá đoàn đông |
| Q10 | `SALE-01` (+ `SALE-02` cùng sửa) | Hà Nội – Hạ Long 5N4Đ | Nháp | Người cộng tác |

- **SALE-02 bị thu quyền gửi thẳng** (`quotation.send_direct` REVOKE): báo giá của SALE-02 phải qua Tổng quản. File down trả lại quyền.
- Yêu cầu **TS-YC-01** có email gốc tiếng Trung (`sourceText`), để test AI đọc yêu cầu. **TS-YC-06** (Phú Quốc) chưa có tour, để test tạo tour từ yêu cầu.
- Đối tác **TS-AG-05** (Macao) không có giao dịch, để test xoá đối tác.
- **Giá vé cảnh điểm** theo mô hình hiện tại của app (từ commit `ed0e697`): giá áp **mọi thị trường**, nhập thẳng vào Kho giá, có thể gắn HĐ + mùa, không qua duyệt. Bảng giá vé chia phân khúc là mô hình cũ, FE không còn tạo, lập báo giá không dùng, nên testset không dựng.

### Kịch bản test khảo sát & đánh giá NCC

Người khảo sát là nhân viên giá của bộ phận phụ trách (`NV-LT` lưu trú, `NV-NH` nhà hàng + cảnh điểm, `NV-XV` xe), người nhận xét là Quản lý bộ phận đó. Điểm có trọng số và kết luận do app tự tính.

| NCC | Ngày | Trạng thái | Kết luận (app tính) | Để test |
|---|---|---|---|---|
| `TS-KS-01` Biển Ngọc | 14/10/2025 → 08/10/2026 | 2 phiếu đã nhận xét | Có điều kiện → Đề xuất | Lịch sử khảo sát, xu hướng điểm tăng |
| `TS-KS-03` Ngọc Trai Vịnh | 20/09/2026 | Đã nhận xét | Đề xuất (4,8) | Tiêu chí riêng "Bãi đỗ xe 45 chỗ" |
| `TS-KS-04` Sen Phố Cổ | 20/11/2026 | **Chờ Quản lý** (`QL-LT`) | Có điều kiện | Quản lý nhận xét phiếu |
| `TS-KS-05` Coral | 25/11/2026 | **Nháp** (`NV-LT`) | — | Nhân viên làm tiếp, nộp phiếu |
| `TS-KS-07` Hương Cau (ngừng hợp tác) | 15/08/2026 | Đã nhận xét | Không đề xuất | Lý do ngừng hợp tác |
| `TS-NH-04` Vịnh Ngọc | 05/10/2026 | Đã nhận xét | Có điều kiện | Tiêu chí Phòng / Ăn sáng để trống (không áp dụng) |
| `TS-NH-01` Mây Biển | 18/11/2026 | **Chờ Quản lý** (`QL-NH`) | Đề xuất | Quản lý nhà hàng nhận xét |
| `TS-CD-02` Du thuyền Ngọc Vịnh | 28/09/2026 | Đã nhận xét | Đề xuất | Cảnh điểm có tiêu chí riêng |
| `TS-XE-01` Sông Hàn | 20/10/2026 | Đã nhận xét | Đề xuất | Tiêu chí riêng "Đời xe", "Tài xế" |
| `TS-XE-05` Hạ Long Limousine (ngừng hợp tác) | 30/07/2026 | Đã nhận xét | Không đề xuất | Lý do ngừng hợp tác |

Phiếu đã nộp được xếp việc index cho AI hỏi tài liệu (nguồn "Khảo sát"), nên hỏi được kiểu "Hương Cau bị đánh giá thế nào?".

## PDF ở 3 nơi

| | Đường dẫn | Dùng để |
|---|---|---|
| A | `db/testset/docs/` | Bản gốc. Chọn file ở đây khi test **upload** |
| B | `<FE>/public/testset/` | Link `documentUrl` trong DB mở được: `http://localhost:5174/testset/…` (FE chạy cổng 5174) |
| C | `do an/Testset_Hoi_dong/` (ngoài repo) | Mở cho hội đồng xem: file đánh số + `00_MUC_LUC.pdf` |

Không sửa PDF bằng tay. Sửa dữ liệu trong SQL, nạp lại, rồi chạy `docs`.
