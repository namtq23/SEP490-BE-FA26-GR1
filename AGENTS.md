# Hướng dẫn cho AI agent (Claude Code, Codex, Cursor…) — erp-travel-api

Repo backend BBK Travel ERP: Express 5 + TypeScript (ESM) + Kysely + PostgreSQL 16. Trả lời người dùng bằng tiếng Việt; tên biến/hàm bằng tiếng Anh.

## Khi được giao một task (vd "làm BE-QUO-07")

1. Đọc [docs/specs/be/CONVENTIONS.md](docs/specs/be/CONVENTIONS.md), rồi tìm task trong `docs/specs/be/tasks/<MÃ SPEC>.json` theo `task_id`.
2. Đọc `docs/specs/spec-be-<mã>/SPEC.md` + `endpoints.md`. Đọc phần DB liên quan trong `db/init/00_init.sql` (bảng, CHECK, trigger, hàm, view).
3. Kiểm tra `depends_on` và `waiting_for`: task phụ thuộc chưa merge vào `main` → dừng, báo người dùng.
4. Câu hỏi mở đã được chốt (dòng **Đã chốt** dưới mỗi câu trong `SPEC.md`, tổng hợp ở `docs/specs/be/decisions.json`) — làm theo đó. Task phụ thuộc **BE-CORE-19** (gói schema) thì chỉ làm khi migration đó đã merge; **không tự thêm cột** ngoài `docs/specs/be/SCHEMA-CHANGES.md`. Gặp điểm chưa có trong spec → hỏi người dùng.
5. Tạo nhánh từ `main` đúng tên ở trường `branch` (mẫu `<loại>/<MÃ TASK>-<mô-tả>`).
6. Code theo mẫu module có sẵn gần nhất (vd `src/modules/accommodation/`, `src/modules/quotations/`).
7. Chạy `npm run lint && npm run typecheck && npm test && npm run build`. Có thay đổi API hoặc luồng DB thì chạy thêm `npm run test:e2e` (cần `docker compose up -d db`).
8. Commit: `feat(<module>): <MÃ TASK> <mô tả>`. Tiêu đề PR: `[<MÃ TASK>] <tên task>`. Mô tả PR liệt kê tiêu chí nghiệm thu (`acceptance`) đã đạt.

## Quy tắc code (bắt buộc)

- Mỗi module: `src/modules/<tên>/` gồm `*.routes.ts` (khai báo bằng `defineRoute`: validate zod + quyền + OpenAPI), `*.controller.ts` (mỏng), `*.service.ts` (nghiệp vụ), `*.repository.ts`, `*.schemas.ts`, `*.service.test.ts`. File ≲ 200 dòng.
- **Truy vấn DB chỉ trong `*.repository.ts`** (ESLint chặn chỗ khác).
- **Mọi thao tác ghi** đi qua `runInTx(actorId, async (trx) => …)` của service (bọc `withTransaction`, đặt `app.user_id`) để `audit_log` ghi đúng người; repository nhận `trx`. Không ghi bằng `ctx.db` ngoài transaction.
- **Không ghi cột sinh tự động**: `net_price`, `cost_total_amount`, `total_amount`. Tổng báo giá do trigger và `recalculate_quotation()` tính.
- Gửi, xác nhận, huỷ báo giá và sinh dự toán **dùng hàm DB** (`send_quotation`, `confirm_quotation`, `cancel_quotation`, `generate_cost_estimate`). Không tự cập nhật trạng thái bằng UPDATE.
- Lỗi nghiệp vụ từ DB (RAISE EXCEPTION) tự map sang 422 kèm câu tiếng Việt. Không bắt lỗi rồi nuốt mất.
- JSON trả về dạng camelCase; tiền là number; ngày là `YYYY-MM-DD`.
- Quyền dùng mã trong `src/shared/permissions.ts`. Không có luồng duyệt: Sale toàn quyền báo giá; giá ẩn bằng `is_active = false`.

## Không được tự sửa trong PR tính năng

`src/modules/index.ts`, `src/shared/permissions.ts`, migration đã merge trong `db/migrations/`, `package.json` / `package-lock.json`, `test/e2e/setup.ts`, `src/shared/errors/*`. Không đổi chữ ký hàm repository mà module khác đang gọi (vd `suppliersRepository.findById`); cần khác thì thêm hàm mới. Cần sửa các file trên → dừng và báo người dùng (làm PR riêng, báo cả nhóm).

## Đổi schema DB

Chỉ trong task BE-CORE-19 (hoặc task được Lead giao riêng), đúng danh sách ở `docs/specs/be/SCHEMA-CHANGES.md`. Thêm migration `npm run db:migrate:create <tên>` và đồng bộ ngược `db/init/00_init.sql`, chạy `npm run db:types` để sinh lại `src/db/generated/db.d.ts`, ghi rõ trong PR. Áp lên DB local: `docker compose up -d --build` (service migrate tự chạy).

## Lệnh hay dùng

| Việc             | Lệnh                                                             |
| ---------------- | ---------------------------------------------------------------- |
| Chạy DB + API    | `docker compose up --build` → http://localhost:3000/docs         |
| Dev hot reload   | `docker compose up -d db && npm run dev`                         |
| Kiểm tra         | `npm run lint && npm run typecheck && npm test && npm run build` |
| E2E              | `npm run test:e2e`                                               |
| Sinh lại type DB | `npm run db:types`                                               |

Tài khoản dev: `admin@bbk.local` / `sale01@bbk.local`, mật khẩu `Dev@123456` (chỉ dùng local).

Tài liệu thêm: [README.md](README.md), [CONTRIBUTING.md](CONTRIBUTING.md), [docs/specs/README.md](docs/specs/README.md).
