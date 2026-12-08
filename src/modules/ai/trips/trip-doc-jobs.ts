import type { Executor } from '../../../db/database.js';
import { programSourceId } from '../../quotations/quotation-program.js';
import { aiIndexJobRepository as jobs } from '../ai-index-job.repository.js';
import { tripDocRepository } from './trip-doc.repository.js';

/**
 * Tạo việc nhúng tài liệu chuyến — gọi trong CÙNG transaction với thao tác ghi (spec BE-AIR §5.5).
 * Worker tự quyết nhúng hay xoá theo trạng thái lúc chạy (tour không còn ACTIVE → xoá đoạn).
 */
export const tripDocJobs = {
  /** Tour mẫu vừa đổi nội dung/trạng thái — nhúng lại cả tài liệu chuyến và từng ngày (BE-AIT-11). */
  async tour(db: Executor, tourId: number, action: 'UPSERT' | 'DELETE' = 'UPSERT') {
    await jobs.enqueue(db, 'TOUR_TEMPLATE', tourId, action);
    await jobs.enqueue(db, 'TOUR_DAY', tourId, action);
  },

  /** Báo giá đổi trạng thái chốt (chốt/huỷ): chương trình của nó + tour mẫu gốc (số lần chốt theo thị trường). */
  async quotation(db: Executor, quotationId: number) {
    await jobs.enqueue(db, 'QUOTATION_PROGRAM', quotationId);
    const [q] = await tripDocRepository.confirmed(db, { quotationId });
    const templateId = q ? programSourceId(q.tourCode) : null;
    if (templateId) await jobs.enqueue(db, 'TOUR_TEMPLATE', templateId);
  },
};
