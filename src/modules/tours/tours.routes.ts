import { API_PREFIX, type AppModule } from '../module.js';

/**
 * Khung module (BE-CORE-18, Sprint 0): đã đăng ký sẵn trong modules/index.ts để PR tính năng
 * chỉ cần thêm route ở đây, không phải sửa index.ts.
 */
export const toursModule: AppModule = {
  tag: { name: 'Tours', description: 'Tour, ngày tour, dịch vụ trong ngày (BE-TOUR)' },
  basePath: API_PREFIX,
  routes: () => [],
};
