import { accommodationModule } from './accommodation/accommodation.routes.js';
import { authModule } from './auth/auth.routes.js';
import { catalogModule } from './catalog/catalog.routes.js';
import { healthModule } from './health/health.routes.js';
import type { AppModule } from './module.js';
import { pricesModule } from './prices/prices.routes.js';
import { quotationsModule } from './quotations/quotations.routes.js';
import { suppliersModule } from './suppliers/suppliers.routes.js';
import { usersModule } from './users/users.routes.js';

/** Đăng ký module: thêm module mới = thêm 1 dòng vào mảng này. */
export const modules: AppModule[] = [
  healthModule,
  authModule,
  usersModule,
  catalogModule,
  suppliersModule,
  accommodationModule,
  pricesModule,
  quotationsModule,
];
