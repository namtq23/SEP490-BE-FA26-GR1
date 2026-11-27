# Bộ dữ liệu test chuẩn (testset)

Một bộ dữ liệu **hư cấu** chung để cả team test cùng một nền. Chỉ dùng trên DB local (Docker, cổng 5433).
Đặc tả và các quyết định: [DATASET_SPEC.md](DATASET_SPEC.md).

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
| `NV-NH`, `QL-NH`, `NV-XV`, `QL-XV` | Nhà hàng–Cảnh điểm, Xe | Dùng từ bộ 2, 3 |

## Đã có

| Bộ | File | Nội dung |
|---|---|---|
| 0 | `sql/10_base.sql` | 5 mùa (`TS-CUOI-26`, `TS-THAP-27`, `TS-TET-27`, `TS-HE-27`, `TS-THU-27`), 3 phân khúc (`TW`, `CN`, `HKMO`) |
| 1 | `sql/20_accommodation.sql` | 7 khách sạn `TS-KS-01..07`, 26 hạng phòng, 7 hợp đồng, 3 phụ lục, 15 bảng giá, 25 PDF |

### Kịch bản test bộ 1

| Muốn test | Đăng nhập | Dữ liệu |
|---|---|---|
| Duyệt bảng giá | `QL-LT` → Duyệt giá | 3 bảng chờ duyệt: KS-01 Thấp điểm **v2** (so với v1), KS-03 Hè (phụ lục offer), KS-05 Hè (phụ lục ưu đãi) |
| Sửa bảng bị trả lại | `NV-LT` → Bảng giá → Bị trả về | KS-04 Thấp điểm: nhập thấp hơn 5%. PDF `BG-TS-KS-04-THAP27-v1.pdf` là giá **đúng** để đối chiếu |
| Nhập tiếp bảng nháp | `NV-LT` | KS-01 Tết (nháp), KS-06 Thấp điểm (nháp, HĐ đang đàm phán, USD) |
| Phiên bản / hết hiệu lực | `NV-LT` | KS-05 Cuối năm 2026: v1 **Hết hiệu lực** → v2 Đã duyệt |
| Tra giá hôm nay | `SALE-01` | Giá hiệu lực 10–12/2026: KS-05 (v2), KS-07 |
| Giá bị ẩn | `QL-LT` → Kho giá | KS-05 Premier × HKMO × Thấp điểm (`is_active = false`) |
| NCC ngừng hợp tác | bất kỳ | KS-07 Hương Cau Huế (`INACTIVE`) |
| Hạng phòng ngừng bán | `NV-LT` | KS-05 "Bungalow vườn (ngừng bán)" không có trong bảng giá |
| Upload PDF | `NV-LT` → bảng giá → Tài liệu giá → Thêm tài liệu | Chọn file trong `db/testset/docs/accommodation/…` |

## PDF ở 3 nơi

| | Đường dẫn | Dùng để |
|---|---|---|
| A | `db/testset/docs/` | Bản gốc. Chọn file ở đây khi test **upload** |
| B | `<FE>/public/testset/` | Link `documentUrl` trong DB mở được: `http://localhost:5174/testset/…` (FE chạy cổng 5174) |
| C | `do an/Testset_Hoi_dong/` (ngoài repo) | Mở cho hội đồng xem: file đánh số + `00_MUC_LUC.pdf` |

Không sửa PDF bằng tay. Sửa dữ liệu trong SQL, nạp lại, rồi chạy `docs`.
