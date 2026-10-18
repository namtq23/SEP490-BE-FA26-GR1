import { API_PREFIX, type AppModule } from '../module.js';

/**
 * Khung module (BE-CORE-18, Sprint 0): đã đăng ký sẵn trong modules/index.ts để PR tính năng
 * chỉ cần thêm route ở đây, không phải sửa index.ts.
 */
export const attractionsModule: AppModule = {
  tag: {
    name: 'Attractions',
    description: 'Cảnh điểm: điểm tham quan và loại vé của NCC loại ATTRACTION (BE-ATT)',
  },
  basePath: API_PREFIX,
  routes: () => [],
};
