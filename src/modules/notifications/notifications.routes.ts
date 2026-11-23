import { API_PREFIX, type AppModule } from '../module.js';

/**
 * Khung module (UC-Q07): đăng ký sẵn trong modules/index.ts để PR tính năng
 * chỉ cần thêm route ở đây, không phải sửa index.ts.
 */
export const notificationsModule: AppModule = {
  tag: { name: 'Notifications', description: 'Thông báo cho saler (UC-Q07)' },
  basePath: API_PREFIX,
  routes: () => [],
};
