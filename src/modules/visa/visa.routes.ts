import { API_PREFIX, type AppModule } from '../module.js';

/**
 * Khung module (BE-CORE-18, Sprint 0): đã đăng ký sẵn trong modules/index.ts để PR tính năng
 * chỉ cần thêm route ở đây, không phải sửa index.ts.
 */
export const visaModule: AppModule = {
  tag: { name: 'Visa', description: 'Visa: dịch vụ visa của NCC loại VISA, hồ sơ visa (BE-VIS)' },
  basePath: API_PREFIX,
  routes: () => [],
};
