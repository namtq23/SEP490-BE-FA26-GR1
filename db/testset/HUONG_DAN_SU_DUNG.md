# Hướng dẫn sử dụng bộ dữ liệu test chuẩn (testset)

Bộ dữ liệu **hư cấu** dùng chung cho cả nhóm: mọi người test trên cùng một nền, báo lỗi thì chỉ cần nói mã (vd "bảng giá KS-04 mùa hè", "báo giá Q7") là ai cũng mở ra được.

- Dữ liệu có gì, từng kịch bản test: [README.md](README.md)
- Vì sao dựng như vậy: [DATASET_SPEC.md](DATASET_SPEC.md)

> Chỉ dùng trên **DB local** (Docker, cổng 5433). Lệnh `fresh` / `wipe` **xoá toàn bộ dữ liệu nghiệp vụ** trên DB local của bạn (có chụp snapshot trước). Script từ chối chạy khi `NODE_ENV=production`.

---

## 1. Chuẩn bị (làm một lần)

1. Lấy code mới nhất của **cả 2 repo** (BE và FE).
2. Chạy DB + API (repo BE):
   ```bash
   docker compose up -d --build
   ```
   API phải trả lời ở `http://localhost:3000/api/v1`, vì bước nạp báo giá gọi API thật.
3. Chạy FE ở **cổng 5174** (repo FE, cổng mặc định của `vite.config.ts`):
   ```bash
   npm run dev
   ```
   Link PDF trong dữ liệu trỏ tới `http://localhost:5174/testset/…`. FE chạy cổng khác thì link không mở được, các phần khác vẫn dùng bình thường.
4. Máy cần Node ≥ 22. Chỉ khi cần sinh lại PDF mới phải có thêm Chrome, Brave hoặc Edge.

## 2. Nạp dữ liệu

Chạy ở thư mục repo BE:

```bash
node scripts/db-testset.mjs fresh
```

Lệnh này lần lượt:
1. Chụp snapshot DB hiện tại vào `db/testset/.backups/` (thư mục này không được commit).
2. Xoá dữ liệu nghiệp vụ cũ. Giữ lại vai trò, quyền, 10 tài khoản dev, danh mục tỉnh, hạng sao, loại xe…
3. Nạp theo thứ tự: mùa, phân khúc → khách sạn → nhà hàng, cảnh điểm → xe → quy tắc giá → đối tác, yêu cầu tour, tour, báo giá.

Chạy mất khoảng 1 phút. Thấy dòng `Q10 … DRAFT, SALE-02 cùng sửa` ở cuối là xong.

Sau khi nạp, nếu cần test các chức năng AI (đọc tài liệu, hỏi đáp) thì chạy thêm:
```bash
npm run ai:reindex
```

## 3. Đăng nhập

Mật khẩu chung: `Dev@123456`. Ô đăng nhập nhận mã nhân viên hoặc email.

| Mã | Vai trò | Dùng để test |
|---|---|---|
| `NV-LT` / `QL-LT` | Nhân viên / Quản lý Lưu trú | Nhập, duyệt bảng giá khách sạn; quy tắc riêng khách sạn |
| `NV-NH` / `QL-NH` | Nhân viên / Quản lý Nhà hàng – Cảnh điểm | Bảng giá nhà hàng, giá vé cảnh điểm |
| `NV-XV` / `QL-XV` | Nhân viên / Quản lý Xe – Visa | Bảng giá xe |
| `SALE-01` | Sale | Tra giá, lập và gửi báo giá (gửi thẳng cho khách) |
| `SALE-02` | Sale **không có quyền gửi thẳng** | Báo giá phải qua Tổng quản duyệt |
| `TQ-01` | Tổng quản | Duyệt báo giá, quy tắc giá chung |
| `QT-ADMIN` | Quản trị | Danh mục, người dùng, phân quyền |

## 4. Test theo kịch bản

Mở [README.md](README.md). Mỗi bảng ở đó ghi sẵn: muốn test gì → đăng nhập ai → dùng dữ liệu nào. Ví dụ:

- **Duyệt bảng giá:** đăng nhập `QL-LT` → Duyệt giá. Có 3 bảng đang chờ duyệt, trong đó KS-01 là phiên bản 2 để so sánh với bản 1.
- **Sửa bảng giá bị trả lại:** `NV-LT` → Bảng giá → Bị trả về → KS-04 mùa hè. File PDF bảng giá đính kèm là giá **đúng** của NCC, đối chiếu với số đang nhập (nhập thấp hơn 5%).
- **Duyệt báo giá:** `TQ-01` → Báo giá → báo giá Hà Nội – Hạ Long đang "Chờ duyệt" (do SALE-02 gửi).
- **Quy tắc giá:** Q1, Q2, Q7 (Đà Nẵng) đang chịu phụ thu cuối tuần và giảm giá riêng của khách sạn Biển Ngọc. Mở báo giá → phần tính giá để xem quy tắc đã áp.

Mọi mã dữ liệu testset đều bắt đầu bằng `TS-`: NCC `TS-KS-01`, đối tác `TS-AG-01`, yêu cầu `TS-YC-01`… Số báo giá (`BG-…`) và mã tour (`TM-…`) do app tự sinh, nên mỗi lần nạp lại sẽ khác.

## 5. Tài liệu PDF

Một bộ PDF (hợp đồng, phụ lục, bảng giá), đặt ở 3 nơi:

| Ở đâu | Dùng để |
|---|---|
| `BE/db/testset/docs/<loại>/<mã NCC>/` | **Chọn file ở đây khi test upload** (ô Tài liệu giá khi nhập bảng giá, đọc tài liệu bằng AI) |
| `FE/public/testset/…` | Bản copy, để link tài liệu trong hệ thống mở được |
| `do an/Testset_Hoi_dong/` (ngoài 2 repo) | Mở cho hội đồng xem: thư mục đánh số theo loại, kèm `00_MUC_LUC.pdf` |

Thư mục cho hội đồng **không** nằm trong git. Muốn có thì chạy:
```bash
node scripts/db-testset.mjs docs
```
Lệnh này sinh lại cả 3 nơi từ dữ liệu đang có trong DB, mất khoảng 2–3 phút.

## 6. Test xong, muốn quay về dữ liệu chuẩn

| Tình huống | Lệnh (repo BE) |
|---|---|
| Đã sửa / thêm / xoá linh tinh, muốn về bộ chuẩn | `node scripts/db-testset.mjs reset` |
| Muốn xoá sạch mọi thứ (kể cả dữ liệu không thuộc testset) rồi nạp lại | `node scripts/db-testset.mjs fresh` |
| Muốn gỡ testset, giữ dữ liệu khác | `node scripts/db-testset.mjs down` |
| Muốn quay về đúng DB trước khi nạp testset | `node scripts/db-testset.mjs restore db/testset/.backups/<file>.dump` |
| Chỉ chụp lại DB hiện tại | `node scripts/db-testset.mjs snapshot` |

Lệnh `reset` và `down` gỡ luôn cả dữ liệu bạn tạo thêm trên giao diện nếu nó gắn với NCC hoặc đối tác `TS-`. Ví dụ báo giá bạn tự lập cho đối tác `TS-AG-01` cũng bị xoá.

## 7. Muốn sửa hoặc thêm dữ liệu

- NCC, hợp đồng, bảng giá: sửa file SQL trong `db/testset/sql/` (`20_` khách sạn, `30_` nhà hàng và cảnh điểm, `40_` xe). Các hàm dùng chung nằm ở `_helpers.sql`.
- Quy tắc giá, đối tác, yêu cầu tour, tour, báo giá: sửa script gọi API trong `db/testset/api/` (`45_`, `50_`).
- Sửa xong thì chạy `reset` để nạp lại, rồi `docs` nếu dữ liệu có liên quan tới PDF.
- Mỗi bộ có một file `_down.sql` tương ứng. Thêm loại dữ liệu mới thì nhớ thêm phần gỡ vào đó.
- Không sửa tay file PDF: chúng được sinh từ dữ liệu trong DB.

## 8. Lỗi thường gặp

| Thông báo | Cách xử lý |
|---|---|
| `Đăng nhập … thất bại — API … có chạy không?` | Bật API: `docker compose up -d`. Dùng API ở cổng khác thì đặt `TESTSET_API_URL=http://localhost:3001/api/v1`. |
| `… dở dang … chạy …_down.sql trước` | Lần nạp trước bị lỗi giữa chừng. Chạy `node scripts/db-testset.mjs reset` (hoặc `fresh`). |
| `pg_dump thất bại` | Container DB chưa chạy: `docker compose up -d db`. |
| `Unknown completed migration: 00xx_…` khi `docker compose up` | DB local từng áp migration của một nhánh khác. Xoá DB rồi dựng lại: `docker compose down -v && docker compose up -d --build`, sau đó `fresh`. |
| `Không tìm thấy Chrome/Brave/Edge` (lệnh `docs`) | Đặt đường dẫn trình duyệt: `CHROME_PATH="/đường/dẫn/tới/chrome" node scripts/db-testset.mjs docs`. |
| Bấm link PDF trong hệ thống không mở được | FE phải chạy ở cổng 5174 và đang ở nhánh có thư mục `public/testset`. |
| `Còn N ô chưa có giá` khi gửi duyệt bảng giá có hạng phòng/suất ăn ngừng bán | Lỗi cũ, đã sửa ở nhánh `fix/price-sheet-inactive-items`. Cần nhánh đó được merge. |

Bộ e2e (`npm run test:e2e`) chạy trên DB riêng `<tên DB>_test`, nên testset không ảnh hưởng tới e2e.
