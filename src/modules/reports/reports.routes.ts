import { API_PREFIX, type AppModule } from '../module.js';
import { defineRoute } from '../../shared/http/route.js';
import { Permission } from '../../shared/permissions.js';
import { createMeWorkController } from './me-work.controller.js';
import { meWorkRepository } from './me-work.repository.js';
import { createMeWorkService } from './me-work.service.js';
import { MeWorkQuerySchema, MeWorkSchema } from './me-work.schemas.js';
import type { Executor } from '../../db/database.js';
import type { HandlerInput } from '../../shared/http/route.js';

/**
 * Khung module (BE-CORE-18, Sprint 0): đã đăng ký sẵn trong modules/index.ts để PR tính năng
 * chỉ cần thêm route ở đây, không phải sửa index.ts.
 */
export const reportsModule: AppModule = {
  tag: { name: 'Reports', description: 'Báo cáo và tra cứu nhật ký (BE-RPT)' },
  basePath: API_PREFIX,
  routes: (ctx) => {
    const read = (db: Executor, input: HandlerInput<undefined, typeof MeWorkQuerySchema, undefined>) =>
      createMeWorkController(createMeWorkService({ db, repo: meWorkRepository })).get(input);
    return [
      defineRoute({
        method: 'get',
        path: '/me/work',
        summary: 'Việc báo giá của người đang đăng nhập',
        description:
          'Nháp mới nhất mỗi mã, bản đã gửi còn chờ phản hồi, đoàn đang áp dụng sắp khởi hành. Chỉ dữ liệu do chính người đăng nhập tạo. Sắp hết hạn = còn tối đa 3 ngày theo giờ Việt Nam; không phải thời gian chờ phản hồi.',
        permissions: [Permission.QuotationView, Permission.QuotationManage],
        request: { query: MeWorkQuerySchema },
        response: { status: 200, schema: MeWorkSchema },
        handler: (input) =>
          ctx.db.isTransaction
            ? read(ctx.db, input)
            : ctx.db
                .transaction()
                .setIsolationLevel('repeatable read')
                .setAccessMode('read only')
                .execute((trx) => read(trx, input)),
      }),
    ];
  },
};
