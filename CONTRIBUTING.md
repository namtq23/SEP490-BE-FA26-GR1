# Hướng dẫn đóng góp (nhóm 3–4 người)

## 1. Thêm một module mới — checklist

Lấy **`src/modules/accommodation/`** làm mẫu (nhỏ, đủ 5 lớp). Ví dụ thêm module `transport` (tuyến xe):

1. **Copy thư mục mẫu** → `src/modules/transport/` và đổi tên file: `transport.routes.ts`, `transport.controller.ts`,
   `transport.service.ts`, `transport.repository.ts`, `transport.schemas.ts`, `transport.service.test.ts`.
2. **Schema (`*.schemas.ts`)**: khai báo zod cho body/query/params và response. Import `z` từ `src/docs/zod.ts`
   (để có `.openapi()`), đặt tên component bằng `.openapi('VehicleRoute')`, thêm `example` cho field quan trọng.
   Export `type XxxBody = z.output<typeof XxxBodySchema>`.
3. **Repository (`*.repository.ts`)**: object các hàm, tham số đầu luôn là `db: Executor` (Kysely hoặc transaction).
   **Đây là nơi duy nhất có `selectFrom/insertInto/updateTable/deleteFrom/sql`** — ESLint chặn truy vấn ở file khác trong `modules/`.
   PATCH dùng `compact()` để bỏ field `undefined`. Không ghi cột sinh tự động (type đã chặn).
4. **Service (`*.service.ts`)**: `createXxxService({ db, runInTx, repo, ... })`. Mọi thao tác ghi bọc trong
   `runInTx(actorId, async (trx) => …)` để audit_log có người thao tác. Ném `NotFoundError`, `BusinessRuleError`… từ `shared/errors`.
   Cần dữ liệu module khác → nhận repository/service đó qua deps (xem `accommodation` dùng `suppliersRepository.findById`).
5. **Controller (`*.controller.ts`)**: hàm mỏng `({ params, query, body, user }) => service.xxx(...)`. Không có logic.
6. **Routes (`*.routes.ts`)**: export `xxxModule: AppModule` gồm `tag`, `basePath: API_PREFIX`, `routes(ctx)` trả mảng
   `defineRoute({ method, path, summary, permissions, request, response, handler })`. Route tự có validate + quyền + tài liệu.
7. **Quyền**: dùng mã có sẵn trong `src/shared/permissions.ts`. Cần mã mới → thêm vào `permissions.ts` **và**
   một migration mới trong `db/migrations/` (INSERT permission + role_permission), ghi rõ trong PR.
8. **Đăng ký**: thêm 1 dòng vào `src/modules/index.ts`.
9. **Test**: unit test service với repository giả (`test/helpers/fakes.ts`: `fakeDb`, `fakeTxRunner`). Luồng quan trọng có
   ràng buộc DB → thêm case vào `test/e2e/`.
10. Chạy `npm run check` và `npm run test:e2e`, mở `/docs` kiểm tra tài liệu hiển thị đúng.

## 2. Quy ước đặt tên

| Thứ                   | Quy ước                                                     | Ví dụ                        |
| --------------------- | ----------------------------------------------------------- | ---------------------------- |
| Thư mục/file          | kebab-case, hậu tố theo lớp                                 | `quotation-items.service.ts` |
| Biến/hàm/field JSON   | camelCase (DB snake_case được CamelCasePlugin tự đổi)       | `servicePriceId`             |
| Type/interface/schema | PascalCase; schema zod kết thúc `Schema`                    | `CreateSupplierBodySchema`   |
| Factory               | `createXxxService`, `createXxxController`                   |                              |
| Repository            | `xxxRepository` (object), type `XxxRepository`              | `suppliersRepository`        |
| URL                   | danh từ số nhiều, kebab-case; hành động là POST `/:id/verb` | `POST /quotations/:id/send`  |
| Mã quyền              | `<khu vực>.<view/manage/admin>`                             | `price.manage`               |
| Identifier            | tiếng Anh; comment ngắn bằng tiếng Việt khi cần             |                              |

Import nội bộ dùng đuôi `.js` (ESM + `moduleResolution: NodeNext`), kể cả khi file nguồn là `.ts`.

## 3. Nhánh, PR, commit

Quy ước đầy đủ: [docs/specs/be/CONVENTIONS.md](docs/specs/be/CONVENTIONS.md). Mọi việc đều gắn **mã task** (vd `BE-QUO-07`) lấy từ `docs/specs/be/tasks/*.json` hoặc file Excel `docs/specs/be/BBK-Travel-BE-Tasks.xlsx`.

- `main` luôn build được và pass test. Không push thẳng lên `main`.
- Nhánh: `<loại>/<MÃ TASK>-<mô-tả-ngắn>` — loại `feat` · `fix` · `refactor` · `test` · `docs` · `chore`. Ví dụ `feat/BE-QUO-07-send-quotation`.
- Commit (Conventional Commits, scope = thư mục module, có mã task): `feat(quotations): BE-QUO-07 send quotation via send_quotation()`.
- Tiêu đề PR: `[BE-QUO-07] Gửi báo giá`; mô tả liệt kê tiêu chí nghiệm thu đã đạt. 1 PR = 1 task, ≥ 1 review, squash merge.
- Đổi schema DB → PR riêng, kèm `db:types` đã sinh lại. Đổi `db/` (migration, seed), `shared/` hoặc `docs/` → tag cả nhóm review.
- **Không sửa trong PR tính năng**: `src/modules/index.ts`, `src/shared/permissions.ts`, `db/migrations/0001_baseline.sql` / `0002_reference_data.sql` (migration đã merge), `package.json`/lock, `test/e2e/setup.ts`, `src/shared/errors/*`. Các file này được dựng sẵn ở Sprint 0 (BE-CORE-18); cần đổi thì làm PR riêng và báo cả nhóm.
- Không đổi chữ ký hàm repository mà module khác đang gọi (vd `suppliersRepository.findById`) — cần khác thì thêm hàm mới.

### Phân công sở hữu module (giảm xung đột)

| Người | Spec / module chính                                                                                                            |
| ----- | ------------------------------------------------------------------------------------------------------------------------------ |
| BE1   | BE-CORE, BE-AUTH, BE-USR, BE-CAT (`shared/`, hạ tầng Docker/CI, `auth`, `users`, `catalog`) + Sprint 0 (BE-CORE-18, BE-SUP-14) |
| BE2   | BE-SUP, BE-ACC, BE-TRN, BE-PRC (`suppliers`, `accommodation`, `transport`, `prices`)                                           |
| BE3   | BE-VIS, BE-DIN, BE-ATT, BE-RPT (`visa`, `dining`, `attractions`, `reports`)                                                    |
| BE4   | BE-PTN, BE-TOUR, BE-QUO, BE-EST (`partners`, `tours`, `quotations`, `cost-estimates`)                                          |

Người sở hữu review PR chạm vào module của mình. Module `quotations` chỉ do một người giữ.

## 4. Definition of Done

- [ ] Endpoint khai báo bằng `defineRoute`, có `summary`, `permissions`, schema request/response → hiện đúng trên `/docs`.
- [ ] Truy vấn chỉ nằm trong `*.repository.ts`; ghi DB qua `runInTx(actorId, …)`.
- [ ] Không ghi cột sinh tự động; lỗi nghiệp vụ dùng `AppError` hoặc để DB ném P0001 (422).
- [ ] Unit test cho service; luồng có ràng buộc DB có e2e.
- [ ] `npm run check` và `npm run test:e2e` pass; file ≲ 200 dòng (tách file nếu dài hơn).
- [ ] README/CONTRIBUTING cập nhật nếu đổi cách chạy, biến môi trường, quyền.

## 5. Việc tiếp theo (TODO)

Các loại dịch vụ còn lại làm theo mẫu `accommodation` (NCC phải đúng `service_category`):

- [ ] **transport**: `vehicle_type`, `vehicle_route` (NCC loại TRANSPORT); giá có `vehicle_type_id`, `extra_km_price`.
- [ ] **visa**: `visa_type`, `visa_service` (NCC loại VISA), `visa_record`.
- [ ] **dining**: `restaurant`, `menu_package` (NCC loại DINING); `partner_service_restriction` (đối tác không nhận nhà hàng).
- [ ] **attractions**: `attraction`, `ticket_type` (NCC loại ATTRACTION).
- [ ] **tours**: `tour_request`, `tour`, `tour_day`, `tour_item` (hiện e2e tạo bằng SQL fixture).
- [ ] **partners**: `partner_agent` (hiện e2e tạo bằng SQL fixture).
- [ ] **prices**: `contract_addendum` (phụ lục HĐ); sao chép bảng giá mùa trước ±%; nhập/xuất Excel.
- [ ] **quotations**: xoá mềm bản nháp (`deleted_at`), lưu trữ (`ARCHIVED`), xoá phương án, `pricing_rule_application`
      (tham số `reference`/`reference_history`), chặn Sale sửa báo giá của người khác nếu nghiệp vụ yêu cầu.
- [ ] **reports**: KPI báo giá, tỷ lệ chốt, doanh thu/lãi gộp (đọc từ view), `audit_log` cho Tổng quản.
- [ ] Hạ tầng: CI (lint + typecheck + unit + e2e với service Postgres), refresh token/đăng xuất, migration tool khi DB lên production.
