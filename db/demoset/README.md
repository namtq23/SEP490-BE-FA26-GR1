# DEMOSET — bộ dữ liệu demo lớn để chứng minh AI

Bộ seed **độc lập** (không dùng `db:seed:dev`/`db/testset`), dựng lại toàn bộ dữ liệu nghiệp vụ cho một DB demo:
11 tỉnh, 139 nhà cung cấp, 36 tour mẫu, 9 thị trường, 20 đại lý, **508 đoàn đã đi (01/2025–11/2026), 6.653 phản hồi
khách bằng 5 ngôn ngữ**, khoảng 112 nghìn ý kiến, 35 yêu cầu tour đang mở, báo giá ở mọi trạng thái, đoàn tháng 12 chờ
feedback kèm file CSV để nhập. Ngày "hôm nay" của bộ dữ liệu là **15/12/2026**.

Điểm khác biệt: feedback được **sinh từ 36 quy luật có chủ đích** (vd "khách Ấn ăn chay chê nhà hàng hải sản Vịnh Ngọc",
"khách Trung Quốc lại khen chính nhà hàng đó"). Vì biết trước sự thật nên có thể **chấm AI có tìm ra đúng không**.

Kịch bản trình diễn từng bước: [KICH-BAN-DEMO.md](KICH-BAN-DEMO.md).

## Chạy

```bash
docker compose up -d db
# DB riêng cho demo (một lần): tạo + migrate + dữ liệu hệ thống (tài khoản, quyền, danh mục)
docker compose exec -T db psql -U bbk -d postgres -c "CREATE DATABASE bbk_demoset OWNER bbk"
DATABASE_URL=postgres://bbk:bbk_dev_password@localhost:5433/bbk_demoset npm run db:migrate
DATABASE_URL=postgres://bbk:bbk_dev_password@localhost:5433/bbk_demoset npm run db:seed:dev

export DATABASE_URL=postgres://bbk:bbk_dev_password@localhost:5433/bbk_demoset
npx tsx db/demoset/seed.ts --fix-schema      # xoá dữ liệu nghiệp vụ + nạp demoset (~15 giây)
npm run ai:reindex                           # xếp việc nhúng (RAG)
AI_ENABLED=true AIT_ENABLED=true AI_FAKE=true npx tsx db/demoset/index-now.ts   # nhúng ngay (~1 phút)
npx tsx db/demoset/verify.ts                 # chấm: điểm thị trường có đúng các quy luật đã cài?
```

API cho demo (port 3100, AI giả lập — không tốn tiền):

```bash
DATABASE_URL=postgres://bbk:bbk_dev_password@localhost:5433/bbk_demoset PORT=3100 AI_ENABLED=true AIT_ENABLED=true AI_FAKE=true npx tsx src/server.ts
```

FE trỏ vào API này: `VITE_USE_MOCK=false VITE_API_BASE_URL=/api/v1 VITE_API_PROXY_TARGET=http://localhost:3100 npm run dev`
(trong repo FE). Muốn model thật: bỏ `AI_FAKE`, đặt `OPENAI_API_KEY` (+ `OPENAI_CHAT_MODEL`), chạy lại `index-now.ts`.

Seed **xoá sạch** dữ liệu nghiệp vụ của DB đích (giữ tài khoản, quyền, danh mục hệ thống), từ chối DB có chữ `prod` và đòi
`--yes` nếu là `bbk_travel`. Chạy lại bao nhiêu lần cũng ra cùng dữ liệu (PRNG có seed cố định).

## `--fix-schema` (lỗi schema thật cần báo Lead)

`feedback_opinion.target_type` và `market_preference_stat.target_type` là `VARCHAR(12)` (migration 0057) nhưng giá trị
`VEHICLE_ROUTE` dài 13 ký tự. Hậu quả trên code hiện tại: **mọi lần nhập feedback có chấm điểm "Xe" làm worker tách ý kiến
lỗi** `value too long for type character varying(12)` (đã tái hiện: 3/3 job FAILED sau khi nhập CSV). `--fix-schema` áp
[fix-target-type.sql](fix-target-type.sql) lên DB demo (nới lên 16, dựng lại trigger audit, chạy lại job lỗi). Bản sửa chính
thức phải là một migration mới. Không có cờ này seed vẫn chạy nhưng bỏ ý kiến về tuyến xe và in cảnh báo.

## Thành phần

| File | Vai trò |
| --- | --- |
| `data/catalog.ts` | 11 khu vực, 38 khách sạn, 45 nhà hàng (có nhãn ăn kiêng), 52 điểm tham quan, 34 tuyến xe |
| `data/markets.ts` | 9 thị trường, độ tương đồng giữa thị trường, 20 đại lý, tên khách theo quốc tịch |
| `data/templates.ts` | 36 tour mẫu (T01 tour "hải sản – Hang Múa", T02 bản chay, …) |
| `data/history.ts` | Khối lượng đoàn theo tour × thị trường + **36 quy luật** sinh feedback (sự thật cần chứng minh) |
| `data/phrases.ts` | Câu feedback theo khía cạnh × chiều × ngôn ngữ (en, zh, zh-TW, ko, ja) kèm bản dịch |
| `data/current.ts` | 12 yêu cầu trình diễn (email gốc nhiều thứ tiếng), 18 yêu cầu thường, 5 đoàn tháng 12 |
| `gen/feedback.ts` | Sinh phản hồi từng khách: điểm 1–5, giới thiệu 0–10, BEST/IMPROVE, ý kiến đáp án |
| `steps/*.ts` | Xoá + nạp danh mục, tour mẫu, lịch sử (đi đúng vòng DRAFT→SENT→CONFIRMED), dữ liệu hiện tại |
| `verify.ts` | So điểm sở thích thị trường với quy luật (`--opinions`: so ý kiến model tách với đáp án) |
| `probe.ts` | Gọi API gợi ý/nháp cho 12 yêu cầu trình diễn, in tóm tắt (`--drafts` để thử 3 chế độ nháp) |
| `index-now.ts` | Nhúng ngay toàn bộ hàng đợi (worker API chỉ 20 việc/10 giây) |

Kết quả phụ trong `out/` (sinh lại mỗi lần seed, không commit):

- `answer-key.json`: ý kiến đúng của từng phản hồi lịch sử, khớp theo `response_hash`. Dùng để chấm model thật.
- `answer-key-csv.json`: ý kiến đúng của các file CSV chờ nhập.
- `truths.json`, `refs.json`: danh sách quy luật và mã/id của tour, dịch vụ, yêu cầu, đoàn.
- `feedback-csv/*.csv`: file Google Form/问卷星 để nhập cho 3 đoàn chờ feedback.
- `kiem-chung-quy-luat.txt`, `ket-qua-goi-y.txt`: kết quả `verify.ts` và `probe.ts` của lần chạy gần nhất.

## Cách dữ liệu được làm ra (để giải thích khi bị hỏi)

- Giá: mỗi dịch vụ có đúng 2 kỳ giá (2025–2026 và 2027, +7%), VND, hợp đồng năm. Báo giá lịch sử tính đúng công thức của app
  (`cost = net/25400`, `unit = cost × (1 + markup)`) rồi `recalculate_quotation`, gửi bằng `snapshot_quotation` nên trigger
  kiểm giá vẫn chạy.
- Lịch sử: báo giá DRAFT → SENT → CONFIRMED với mốc thời gian trong quá khứ; tắt trigger `log_quotation_status` trong lúc nạp và ghi
  lịch sử trạng thái thủ công đúng ngày. Báo giá trong tháng 12 dùng đúng hàm DB (`send_quotation`, `confirm_quotation`, …).
- Ý kiến TEXT ghi sẵn với `extraction_version = DEMOSET_GOLD_V1` (đáp án). AI giả lập không gắn được đích cho ý kiến chữ nên
  thiếu đáp án thì điểm thị trường chỉ còn phần chấm sao. Muốn đo model thật: chạy
  `POST /ai/admin/opinions/reextract` rồi `npx tsx db/demoset/verify.ts --opinions`.
- Vé trẻ em tạo ở trạng thái ẩn: AI giả lập (`src/modules/ai/fake/fake-plan.ts`) chọn cả vé người lớn lẫn vé trẻ em của cùng
  một điểm nên nháp bị lỗi DUPLICATE và không ước được giá. Đây là lỗi của bộ giả lập, không phải của dữ liệu.
