import { accommodationModule } from './accommodation/accommodation.routes.js';
import { authModule } from './auth/auth.routes.js';
import { catalogModule } from './catalog/catalog.routes.js';
import { healthModule } from './health/health.routes.js';
import type { AppModule } from './module.js';
import { pricesModule } from './prices/prices.routes.js';
import { quotationsModule } from './quotations/quotations.routes.js';
import { suppliersModule } from './suppliers/suppliers.routes.js';
import { usersModule } from './users/users.routes.js';
import { transportModule } from './transport/transport.routes.js';
import { visaModule } from './visa/visa.routes.js';
import { diningModule } from './dining/dining.routes.js';
import { attractionsModule } from './attractions/attractions.routes.js';
import { partnersModule } from './partners/partners.routes.js';
import { tourRequestsModule } from './tour-requests/tour-requests.routes.js';
import { toursModule } from './tours/tours.routes.js';
import { reportsModule } from './reports/reports.routes.js';
import { costEstimatesModule } from './cost-estimates/cost-estimates.routes.js';
import { pricingRulesModule } from './pricing-rules/pricing-rules.routes.js';
import { notificationsModule } from './notifications/notifications.routes.js';
import { surveysModule } from './surveys/surveys.routes.js';
import { feedbackModule } from './feedback/feedback.routes.js';
import { guestsModule } from './guests/guests.routes.js';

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
  transportModule,
  visaModule,
  diningModule,
  attractionsModule,
  partnersModule,
  tourRequestsModule,
  toursModule,
  reportsModule,
  costEstimatesModule,
  pricingRulesModule,
  notificationsModule,
  surveysModule,
  feedbackModule,
  guestsModule,
];
