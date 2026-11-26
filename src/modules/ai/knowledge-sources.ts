import type { KnowledgeSources } from './knowledge.types.js';
import { createSupplierSources } from './sources/supplier-sources.js';
import { quotationProgramSource, tourTemplateSource } from './trips/trip-sources.js';

/**
 * Bảng loại nguồn → cách dựng tài liệu. Mỗi task đăng ký loại của mình:
 * TOUR_TEMPLATE / QUOTATION_PROGRAM (BE-AIR-05), 7 loại tài liệu NCC (BE-AQA-01).
 */
export const knowledgeSources: KnowledgeSources = {
  TOUR_TEMPLATE: tourTemplateSource,
  QUOTATION_PROGRAM: quotationProgramSource,
  ...createSupplierSources(),
};
