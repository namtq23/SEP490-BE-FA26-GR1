import { API_PREFIX, type AppModule } from '../module.js';

/**
 * Khung module (BE-CORE-18, Sprint 0): đã đăng ký sẵn trong modules/index.ts để PR tính năng
 * chỉ cần thêm route ở đây, không phải sửa index.ts.
 */
export const partnersModule: AppModule = {
  tag: { name: 'Partners', description: 'Đại lý đối tác, hạn chế dịch vụ, yêu cầu tour (BE-PTN)' },
  basePath: API_PREFIX,
  routes: () => [],
};
