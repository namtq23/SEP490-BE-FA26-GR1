import type { Executor } from '../../../db/database.js';
import { aiIndexJobRepository as jobs, type IndexAction } from '../ai-index-job.repository.js';
import { fileDocRepository } from './file-doc.repository.js';
import { noteDocRepository } from './note-doc.repository.js';

/**
 * Tạo việc nhúng tài liệu NCC — gọi trong CÙNG transaction với thao tác ghi nguồn (spec BE-AQA §4).
 * Worker tự quyết nhúng hay xoá theo dữ liệu lúc chạy (bỏ file, giá ẩn, khảo sát nháp → xoá đoạn).
 */
export const supplierDocJobs = {
  /** HĐ đổi (file, số HĐ, hiệu lực): HĐ + các phụ lục (tiêu đề phụ lục có số HĐ). */
  async contract(db: Executor, contractId: number, action: IndexAction = 'UPSERT') {
    await jobs.enqueue(db, 'CONTRACT_DOC', contractId, action);
    if (action === 'DELETE') return;
    for (const id of await fileDocRepository.addendumIdsOfContract(db, contractId))
      await jobs.enqueue(db, 'ADDENDUM_DOC', id);
  },

  addendum: (db: Executor, addendumId: number, action: IndexAction = 'UPSERT') =>
    jobs.enqueue(db, 'ADDENDUM_DOC', addendumId, action),

  priceSheet: (db: Executor, priceSheetId: number) => jobs.enqueue(db, 'PRICE_SHEET_DOC', priceSheetId),

  servicePrices: async (db: Executor, servicePriceIds: number[]) => {
    for (const id of servicePriceIds) await jobs.enqueue(db, 'SERVICE_CONDITION', id);
  },

  /** Duyệt bảng giá: giá cũ của HĐ × mùa bị ẩn → xoá đoạn điều kiện (worker thấy is_active=false). */
  async beforeDeactivate(db: Executor, priceContractId: number, seasonId: number) {
    const ids = await noteDocRepository.activeConditionPriceIds(db, priceContractId, seasonId);
    for (const id of ids) await jobs.enqueue(db, 'SERVICE_CONDITION', id);
  },

  survey: (db: Executor, surveyId: number) => jobs.enqueue(db, 'SURVEY_NOTE', surveyId),

  feedback: async (db: Executor, feedbackIds: number[]) => {
    for (const id of feedbackIds) await jobs.enqueue(db, 'FEEDBACK_COMMENT', id);
  },

  visa: (db: Executor, visaServiceId: number, action: IndexAction = 'UPSERT') =>
    jobs.enqueue(db, 'VISA_NOTE', visaServiceId, action),

  /** Miễn thị thực của một nước đổi: nhúng lại mọi dịch vụ visa làm cho nước đó. */
  async visaCountry(db: Executor, countryId: number) {
    for (const id of await noteDocRepository.visaIdsOfCountry(db, countryId))
      await jobs.enqueue(db, 'VISA_NOTE', id);
  },
};
