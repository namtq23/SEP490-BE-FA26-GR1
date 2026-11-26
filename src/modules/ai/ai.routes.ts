import { API_PREFIX, type AppModule } from '../module.js';

/**
 * UC-AI-01 / UC-AI-02 — trợ lý AI cho saler (spec BE-AIR, BE-AQA).
 * Khung đăng ký sẵn (BE-AIR-00) để các task sau chỉ thêm route, không phải sửa src/modules/index.ts.
 */
export const aiModule: AppModule = {
  tag: { name: 'AI', description: 'Trợ lý AI: tách yêu cầu tour, gợi ý chuyến, hỏi đáp tài liệu' },
  basePath: API_PREFIX,
  routes: () => [],
};
