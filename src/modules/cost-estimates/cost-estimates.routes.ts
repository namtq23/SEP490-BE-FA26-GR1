import { API_PREFIX, type AppModule } from '../module.js';

/**
 * Khung module (BE-CORE-18, Sprint 0): đã đăng ký sẵn trong modules/index.ts để PR tính năng
 * chỉ cần thêm route ở đây, không phải sửa index.ts.
 */
export const costEstimatesModule: AppModule = {
  tag: { name: 'Cost estimates', description: 'Dự toán sinh từ báo giá (BE-EST)' },
  basePath: API_PREFIX,
  routes: () => [],
};
