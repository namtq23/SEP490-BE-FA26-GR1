import type { KnowledgeSources } from './knowledge.types.js';
import { quotationProgramSource, tourTemplateSource } from './trips/trip-sources.js';

/**
 * Bảng loại nguồn → cách dựng tài liệu. Mỗi task đăng ký loại của mình:
 * TOUR_TEMPLATE / QUOTATION_PROGRAM (BE-AIR-05), tài liệu NCC (BE-AQA).
 */
export const knowledgeSources: KnowledgeSources = {
  TOUR_TEMPLATE: tourTemplateSource,
  QUOTATION_PROGRAM: quotationProgramSource,
};
