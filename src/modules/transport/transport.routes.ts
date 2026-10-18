import { API_PREFIX, type AppModule } from '../module.js';

/**
 * Khung module (BE-CORE-18, Sprint 0): đã đăng ký sẵn trong modules/index.ts để PR tính năng
 * chỉ cần thêm route ở đây, không phải sửa index.ts.
 */
export const transportModule: AppModule = {
  tag: { name: 'Transport', description: 'Vận chuyển: tuyến xe của NCC loại TRANSPORT (BE-TRN)' },
  basePath: API_PREFIX,
  routes: () => [],
};
