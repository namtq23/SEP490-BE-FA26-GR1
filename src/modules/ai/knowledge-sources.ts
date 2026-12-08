import type { KnowledgeSources } from './knowledge.types.js';
import { createSupplierSources } from './sources/supplier-sources.js';
import { quotationProgramSource, tourDaySource, tourTemplateSource } from './trips/trip-sources.js';

/**
 * Bảng loại nguồn → cách dựng tài liệu. Mỗi task đăng ký loại của mình:
 * TOUR_TEMPLATE / QUOTATION_PROGRAM (BE-AIR-05), TOUR_DAY (BE-AIT-11), 7 loại tài liệu NCC (BE-AQA-01).
 */
export const knowledgeSources: KnowledgeSources = {
  TOUR_TEMPLATE: tourTemplateSource,
  QUOTATION_PROGRAM: quotationProgramSource,
  TOUR_DAY: tourDaySource,
  ...createSupplierSources(),
};
