# BBK Travel — API (bbk-travel-api)

Backend cho báo giá tour BBK Travel: **Node.js 22 + Express 5 + TypeScript (ESM, strict) + Kysely + PostgreSQL 16**.
Không dùng framework DI/decorator: mỗi module là vài file TypeScript thuần, nối với nhau bằng hàm factory.

- Schema DB là **hợp đồng gốc**: `db/init/00_init.sql` (schema `bbk_travel`). Không thiết kế lại DB trong repo này.
- Quy tắc nghiệp vụ quan trọng nằm trong DB (trigger, function). API gọi chúng và trả lỗi tiếng Việt của DB về client.
- Không có luồng duyệt: Sale toàn quyền trên báo giá; giá nhập sai được ẩn bằng `is_active = false`; mọi thay đổi ghi `audit_log`.

## Specs & task (đọc trước khi code)

> Thư mục `docs/` nằm trong `.gitignore` — spec không có trên GitHub, lấy bản mới nhất từ Lead rồi đặt vào `docs/` ở máy mình.

- Yêu cầu từng task: [docs/specs/README.md](docs/specs/README.md) — 16 spec `BE-*`, quy ước ở [docs/specs/be/CONVENTIONS.md](docs/specs/be/CONVENTIONS.md), chi tiết task ở `docs/specs/be/tasks/*.json`, bảng chia việc [docs/specs/be/BBK-Travel-BE-Tasks.xlsx](docs/specs/be/BBK-Travel-BE-Tasks.xlsx).
- Dùng AI agent (Claude Code, Codex, Cursor…): hướng dẫn cho agent ở [AGENTS.md](AGENTS.md) (`CLAUDE.md` nạp file này). Chỉ cần nói "làm task BE-XXX-NN".

## Chạy nhanh (Docker)

```bash
cp .env.example .env
docker compose up --build
```

- Swagger UI: http://localhost:3000/docs — JSON: http://localhost:3000/docs-json
- Health: http://localhost:3000/health
- Tài khoản dev (mật khẩu chung `Dev@123456`, chỉ dùng cho dev):

| Đăng nhập (mã hoặc email)      | Vai trò       | Bộ phận            | Họ tên          |
| ------------------------------ | ------------- | ------------------ | --------------- |
| `QT-ADMIN` / `admin@bbk.local` | QUAN_TRI      | —                  | Đỗ Minh Quân    |
| `SALE-01` / `sale01@bbk.local` | SALE          | —                  | Trần Thu Hà     |
| `SALE-02` / `sale02@bbk.local` | SALE          | —                  | Lý Gia Bảo      |
| `TQ-01` / `tq-01@bbk.local`    | TONG_QUAN     | BAN_GIAM_DOC       | Nguyễn Văn Tuấn |
| `QL-LT` / `ql-lt@bbk.local`    | QUAN_LY       | LUU_TRU            | Lê Minh         |
| `NV-LT` / `nv-lt@bbk.local`    | NHAN_VIEN_GIA | LUU_TRU            | Phạm Ngọc Lan   |
| `QL-XV` / `ql-xv@bbk.local`    | QUAN_LY       | XE_VISA            | Vũ Quốc Hùng    |
| `NV-XV` / `nv-xv@bbk.local`    | NHAN_VIEN_GIA | XE_VISA            | Hoàng Minh Đức  |
| `QL-NH` / `ql-nh@bbk.local`    | QUAN_LY       | NHA_HANG_CANH_DIEM | Đặng Thu Hằng   |
| `NV-NH` / `nv-nh@bbk.local`    | NHAN_VIEN_GIA | NHA_HANG_CANH_DIEM | Bùi Thanh Mai   |

Seed ở `db/seed/01_dev_users.sql`, `db/seed/02_dev_department_users.sql`; họ tên đặt ở `db/seed/03_dev_user_names.sql`.

Trong Swagger: gọi `POST /api/v1/auth/login` → copy `accessToken` → bấm **Authorize**.

Postgres được map ra cổng host **5433** (đổi bằng `DB_HOST_PORT`) để không đụng Postgres khác trên máy.

### Dữ liệu DEMO (tuỳ chọn)

```bash
docker compose --profile demo run --rm seed-demo
```

Nạp `db/demo/02_seed_demo.sql` (NCC, giá, tour 3 ngày, báo giá `DEMO-RP3-Q001` có 2 phương án, dự toán). Chạy lại an toàn. Tài khoản DEMO bị `LOCKED`, không đăng nhập được.

Hoặc `npm run db:seed:demo` để nạp tất cả file trong `db/demo/` — gồm `06_seed_restaurant.sql`: NCC nhà hàng `NH-002` (có địa chỉ chi nhánh riêng với địa chỉ trên hợp đồng), 2 suất ăn `Set 10 USD` / `Set 15 USD` kèm danh sách món trong `menu_package.menu_items` (jsonb), HĐ năm và một bảng giá nhà hàng đã duyệt (giá/pax, không chia phân khúc thị trường). Mỗi file có bản `_down.sql` để xoá lại.

`db/demo/07_seed_quote_features.sql` (dữ liệu **giả**, mã NCC `DEMO-QF-*`) **không** nằm trong `db:seed:demo` (e2e dùng profile đó) — chạy riêng khi cần thử lọc hạng sao, khách sạn tương đương và bữa ăn trong báo giá: Hà Nội và Quảng Ninh mỗi nơi 3 khách sạn 4★ + 1 khách sạn 5★ (giá NET gần nhau) và 2 nhà hàng có suất trưa / tối, giá mùa Đông 2026–2027, áp mọi thị trường.

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/demo/07_seed_quote_features.sql      # nạp (chạy lại an toàn)
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/demo/07_seed_quote_features_down.sql # gỡ
```

`db/demo/08_seed_phu_quoc.sql` (mã NCC `DEMO-PQ-*`, tên theo brochure của đại lý, **giá giả định**) cũng chạy riêng — dữ liệu cho kịch bản demo báo giá tour Phú Quốc 5N4D (An Giang): Wyndham Grand + Sonaga (5★ quốc tế, có giá), Best Western Premier Sonasea (có hợp đồng, **cố ý chưa có giá** để nhập bảng giá khi demo), vé Sun World Hòn Thơm, 3 nhà hàng, xe 29/45 chỗ cho 3 tuyến. Giá mùa Đông 2026–2027 (`DONG2627`), áp mọi thị trường.

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/demo/08_seed_phu_quoc.sql      # nạp (chạy lại an toàn)
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/demo/08_seed_phu_quoc_down.sql # gỡ
```

### Migration (tự chạy khi `docker compose up`)

Service `migrate` chạy trước `api`: áp các file mới trong `db/migrations/` (node-pg-migrate, bảng `public.pgmigrations`), rồi nạp tài khoản dev `db/seed/*.sql`. `api` chỉ khởi động khi bước này thành công. Có migration mới → chỉ cần `docker compose up -d --build`, dữ liệu cũ giữ nguyên.

- DB cũ dựng từ `00_init.sql` (trước khi có migration): lần đầu `migrate` tự đánh dấu `0001_baseline` là đã chạy.
- `SEED_DEV_USERS=false` để bỏ tài khoản dev (bắt buộc ở môi trường thật).
- Xoá sạch dữ liệu và dựng lại từ đầu: `docker compose down -v && docker compose up -d --build`.

### Hot reload trong Docker

```bash
docker compose --profile dev up db api-dev     # tsx watch, mount ./src, cổng 3001
```

## Chạy không cần Docker cho API

Cần Node 22 (`nvm use`) và một Postgres có schema `bbk_travel` (cách đơn giản nhất: `docker compose up -d db`).

```bash
npm install
cp .env.example .env        # DATABASE_URL trỏ localhost:5433
npm run dev                 # http://localhost:3000/docs
```

## Scripts

| Lệnh                     | Việc                                                                                              |
| ------------------------ | ------------------------------------------------------------------------------------------------- |
| `npm run dev`            | Chạy dev (tsx watch, log đẹp)                                                                     |
| `npm run build`          | Biên dịch `src` → `dist` (tsc)                                                                    |
| `npm start`              | Chạy bản build (`node dist/server.js`)                                                            |
| `npm run lint`           | ESLint (flat config + typescript-eslint)                                                          |
| `npm run format`         | Prettier ghi đè; `format:check` chỉ kiểm tra                                                      |
| `npm run typecheck`      | `tsc --noEmit`                                                                                    |
| `npm test`               | Unit test (Vitest, không cần DB)                                                                  |
| `npm run test:e2e`       | E2E qua HTTP với DB riêng `<tên>_test` (tự tạo + migrate + seed; `docker compose up -d db` trước) |
| `npm run db:types`       | Sinh lại `src/db/generated/db.d.ts` từ DB đang chạy (kysely-codegen)                              |
| `npm run db:types:check` | Kiểm tra type đã khớp DB chưa                                                                     |
| `npm run test:coverage`  | Unit test kèm báo cáo coverage (v8); xem `coverage/index.html` sau khi chạy                      |
| `npm run check`          | lint + format:check + typecheck + unit test (chạy trước khi mở PR)                                |

## Chạy test và đo coverage

- `npm test` — unit test (Vitest, không cần DB).
- `npm run test:e2e` — e2e qua HTTP với DB test riêng (`docker compose up -d db` trước).
- `npm run test:coverage` — unit test kèm đo coverage (v8): in bảng tóm tắt statements/branches/functions/lines ra console, đồng thời ghi báo cáo chi tiết vào `coverage/` — mở `coverage/index.html` bằng trình duyệt để xem theo từng file.

## Cấu trúc thư mục

```
bbk-travel-api/
├─ db/
│  ├─ migrations/      0001_baseline.sql (= init/00_init.sql), 0002_reference_data.sql (quyền + 5 vai trò + bộ phận), 0003_…
│  ├─ init/            00_init.sql — schema đầy đủ để đọc (đồng bộ ngược sau mỗi migration)
│  ├─ seed/            tài khoản dev (npm run db:seed:dev, từ chối khi NODE_ENV=production)
│  └─ demo/            02_seed_demo.sql, 05_seed_svd.sql, 06_seed_restaurant.sql, 07_seed_quote_features.sql (07 chạy riêng; profile "demo", npm run db:seed:demo)
├─ src/
│  ├─ server.ts        khởi động + graceful shutdown (đóng HTTP server rồi pool pg)
│  ├─ app.ts           createApp(ctx): middleware, router các module, /docs, error handler (dùng cho supertest)
│  ├─ app-context.ts   AppContext { env, db, runInTx, logger } — truyền tay vào module
│  ├─ config/env.ts    biến môi trường, validate bằng zod
│  ├─ db/              Kysely + pool, withTransaction/TxRunner, generated/db.d.ts (sinh tự động, commit)
│  ├─ docs/            zod có .openapi(), registry OpenAPI, schema dùng chung (ErrorResponse…)
│  ├─ shared/
│  │  ├─ errors/       AppError (NotFound, Conflict, BusinessRule, Unauthorized, Forbidden…) + map lỗi pg
│  │  ├─ middlewares/  requestId, authenticate, requirePermission, validate, notFound, errorHandler
│  │  ├─ http/         defineRoute/mountRoutes (route + validate + quyền + OpenAPI), phân trang
│  │  └─ permissions.ts  mã quyền
│  └─ modules/
│     ├─ index.ts      danh sách module (thêm module = thêm 1 dòng)
│     └─ <feature>/    *.routes.ts · *.controller.ts · *.service.ts · *.repository.ts · *.schemas.ts · *.test.ts
└─ test/
   ├─ e2e/             test HTTP end-to-end với DB thật
   └─ helpers/         fake TxRunner, AppContext giả
```

Module hiện có: `health`, `auth`, `users`, `catalog` (bộ phận, vai trò/quyền, mùa, phân khúc), `suppliers` (+ liên hệ),
`accommodation` (khách sạn, hạng phòng), `prices` (hợp đồng, giá dịch vụ, kho giá), `quotations`.

## Vòng đời một request

```
HTTP → requestId → pino-http → helmet/cors/json
     → [middleware riêng của route, vd rate-limit login]
     → authenticate (JWT → tải user ACTIVE + quyền từ DB)
     → requirePermission(...mã quyền)            403 nếu thiếu
     → validate({ params, query, body }) bằng zod  400 nếu sai
     → controller (mỏng: lấy input đã parse → gọi service)
     → service (nghiệp vụ, mở transaction qua runInTx(userId, …))
     → repository (NƠI DUY NHẤT có truy vấn Kysely/SQL)
     → PostgreSQL (trigger/function kiểm tra quy tắc)
     ← JSON (status theo khai báo route)  |  lỗi → errorHandler → ErrorResponse
```

Mỗi endpoint được khai báo **một lần** bằng `defineRoute({...})` trong `*.routes.ts`: cùng một khai báo sinh ra route Express,
middleware xác thực/quyền/validate và tài liệu OpenAPI. Schema zod vừa để validate vừa để sinh tài liệu → tài liệu không lệch code.

## Xác thực & phân quyền

- `POST /api/v1/auth/login` nhận `login` (mã nhân viên hoặc email) + `password` → JWT HS256 (`JWT_EXPIRES_IN`, mặc định 8h).
  Tài khoản `LOCKED`/`INACTIVE` bị từ chối (403). Đăng nhập sai bị giới hạn (`LOGIN_RATE_LIMIT_*`).
- Mỗi request có token sẽ tải lại user + quyền (`user_role → role_permission → permission`), nên khoá tài khoản/đổi quyền có hiệu lực ngay.
- `requirePermission(a, b)` cho qua nếu có **ít nhất một** quyền. Mã quyền ở `src/shared/permissions.ts`, dữ liệu ở `db/migrations/0002_reference_data.sql` (quyền mới → migration mới).

| Vai trò         | Quyền mặc định                                                               |
| --------------- | ---------------------------------------------------------------------------- |
| `TONG_QUAN`     | quotation.view, price.view, supplier.view, catalog.view                      |
| `QUAN_LY`       | quotation.view, price.manage/view, supplier.manage/view, catalog.manage/view |
| `NHAN_VIEN_GIA` | price.manage/view, supplier.manage/view, catalog.view                        |
| `SALE`          | quotation.manage/view, price.view, supplier.view, catalog.view               |
| `QUAN_TRI`      | user.admin, catalog.manage/view                                              |

## Audit log & `app.user_id`

Mọi bảng có trigger `audit_change` ghi `audit_log`. Người thao tác lấy từ `current_setting('app.user_id')`.
**Mọi thao tác ghi phải đi qua transaction của service**:

```ts
return runInTx(actorId, async (trx) => {   // = withTransaction: BEGIN; SELECT set_config('app.user_id', '<id>', true)
  await repo.insert(trx, {...});            // repository nhận trx
  return repo.findById(trx, id);
});                                         // COMMIT — trigger DEFERRED (vd kiểm tra tổng báo giá) chạy ở đây
```

Không ghi DB bằng `ctx.db` trực tiếp ngoài transaction — audit_log sẽ mất người thao tác.

## Quy ước dữ liệu

- JSON API dùng **camelCase** (Kysely `CamelCasePlugin`); DB dùng snake_case. Cả JSON lồng nhau (vd `export_snapshot`) cũng được trả camelCase.
- `BIGINT` và `NUMERIC` trả về dạng `number`; cột `DATE` trả chuỗi `YYYY-MM-DD` (không lệch múi giờ); `TIMESTAMPTZ` trả ISO-8601.
- **Không bao giờ ghi cột sinh tự động** (`service_price.net_price`, `quotation_item.cost_total_amount`, `quotation_item.total_amount`,
  `cost_estimate_line.total_amount`). Type sinh ra đã khoá các cột này (`ColumnType<…, never, never>`) nên ghi nhầm sẽ lỗi biên dịch.
- Phân trang: `?page=1&pageSize=20` (tối đa 100) → `{ data: [...], meta: { page, pageSize, total, totalPages } }`.

## Định dạng lỗi

```json
{
  "statusCode": 422,
  "code": "BUSINESS_RULE",
  "message": "Hiệu lực giá … vượt hiệu lực hợp đồng …",
  "requestId": "…"
}
```

| Nguồn                                      | HTTP | code                                     |
| ------------------------------------------ | ---- | ---------------------------------------- |
| zod validate / JSON hỏng                   | 400  | VALIDATION_ERROR                         |
| Thiếu/sai token                            | 401  | UNAUTHORIZED                             |
| Thiếu quyền, tài khoản bị khoá khi login   | 403  | FORBIDDEN                                |
| Không tìm thấy                             | 404  | NOT_FOUND                                |
| pg `P0001` (RAISE EXCEPTION trong trigger) | 422  | BUSINESS_RULE (thông điệp của DB)        |
| pg `23505` trùng / `23503` khoá ngoại      | 409  | UNIQUE_VIOLATION / FOREIGN_KEY_VIOLATION |
| pg `23514` CHECK / `23502` NOT NULL        | 422  | CONSTRAINT_VIOLATION                     |
| pg lớp `22` (định dạng/tràn số)            | 400  | INVALID_INPUT                            |
| Khác                                       | 500  | INTERNAL_ERROR (không lộ SQL)            |

`requestId` lấy từ header `x-request-id` (nếu client gửi) hoặc tự sinh, có trong log và response header.

## Khi schema DB thay đổi

1. `npm run db:migrate:create <tên>` → `db/migrations/NNNN_<tên>.sql`; viết SQL dưới `-- Up Migration` (và `-- Down Migration` nếu lùi được). Không sửa migration đã merge.
2. Đồng bộ ngược `db/init/00_init.sql`. Bảng mới: tự `CREATE TRIGGER audit_change` và index khoá ngoại.
3. Áp lên DB dev: `docker compose up -d --build` (hoặc `DATABASE_URL=… npm run db:migrate`). Lùi 1 bước: `npm run db:migrate:down`.
4. `npm run db:types` → commit `src/db/generated/db.d.ts` (cấu hình ở `.kysely-codegenrc.json`).
5. `npm run typecheck` — TypeScript chỉ ra mọi chỗ cần sửa.

## Biến môi trường

Xem `.env.example`. Bắt buộc: `DATABASE_URL`, `JWT_SECRET` (≥ 32 ký tự). Sai cấu hình → API dừng ngay khi khởi động với danh sách lỗi.

Trợ lý AI (spec BE-AIR/BE-AQA) — mặc định tắt, mọi `/ai/*` trả 503:

| Biến | Mặc định | Ghi chú |
| --- | --- | --- |
| `AI_ENABLED` | `false` | Bật thì bắt buộc có `OPENAI_API_KEY` và `OPENAI_CHAT_MODEL` (trừ khi `AI_FAKE=true`) |
| `AI_FAKE` | `false` | Chỉ local: dùng AI giả lập để bấm thử luồng AI không cần khoá OpenAI; kết quả không phản ánh chất lượng model; cấm khi `NODE_ENV=production` |
| `OPENAI_API_KEY` | — | Không log, không trả về client |
| `OPENAI_CHAT_MODEL` | — | Model hỗ trợ Structured Outputs + function calling |
| `OPENAI_EMBEDDING_MODEL` | `text-embedding-3-small` | 1536 chiều; đổi model thì phải nhúng lại toàn bộ |
| `AI_MAX_INPUT_CHARS` | `12000` | Giới hạn văn bản dán vào |
| `OPENAI_VISION_MODEL` | `gpt-4o` | Đọc chữ trong trang ảnh của PDF (OCR → Markdown) |
| `AI_PDF_OCR_MAX_PAGES` | `15` | Số trang ảnh tối đa OCR cho mỗi file PDF |
| `AI_DAILY_TOKEN_BUDGET` | `2000000` | Vượt trong ngày → 429; cảnh báo ở 80% |
| `AI_WORKER_ENABLED` | `true` | Worker nhúng chạy trong tiến trình API |

DB cần extension `vector` → image `pgvector/pgvector:pg16` (đã đổi trong `docker-compose.yml`).

Xem thêm quy trình làm việc nhóm trong [CONTRIBUTING.md](CONTRIBUTING.md).
