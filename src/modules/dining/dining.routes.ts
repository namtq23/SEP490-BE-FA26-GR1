import { API_PREFIX, type AppModule } from '../module.js';

/**
 * Khung module (BE-CORE-18, Sprint 0): đã đăng ký sẵn trong modules/index.ts để PR tính năng
 * chỉ cần thêm route ở đây, không phải sửa index.ts.
 */
export const diningModule: AppModule = {
  tag: { name: 'Dining', description: 'Ăn uống: nhà hàng và gói menu của NCC loại DINING (BE-DIN)' },
  basePath: API_PREFIX,
  routes: () => [],
};
