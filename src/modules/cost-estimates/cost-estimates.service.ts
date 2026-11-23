import type { Executor } from '../../db/database.js';
import { NotFoundError } from '../../shared/errors/index.js';
import { quotationDisplayRepository } from '../quotations/quotation-display.repository.js';
import { costEstimatesRepository, type CostEstimatesRepository } from './cost-estimates.repository.js';

type Supplier = { id: number; supplierId: number | null; supplierName: string | null };

export interface CostEstimatesServiceDeps {
  db: Executor;
  estimates?: CostEstimatesRepository;
  /** NCC của từng dòng báo giá (cùng cách màn báo giá suy ra NCC từ tài nguyên dịch vụ). */
  suppliers?: (db: Executor, quotationId: number) => Promise<Supplier[]>;
}

const iso = (d: Date | string) => (d instanceof Date ? d.toISOString() : d);

export function createCostEstimatesService(deps: CostEstimatesServiceDeps) {
  const estimates = deps.estimates ?? costEstimatesRepository;
  const suppliers = deps.suppliers ?? quotationDisplayRepository.items;
  return {
    /** UC-Q06: dự toán đầy đủ, chỉ đọc (dự toán là bản chốt, không sửa/xoá). */
    async detail(quotationId: number, estimateId: number) {
      const header = await estimates.findHeader(deps.db, quotationId, estimateId);
      if (!header) throw new NotFoundError('dự toán', estimateId);
      const [lines, display] = await Promise.all([
        estimates.listLines(deps.db, estimateId),
        suppliers(deps.db, quotationId),
      ]);
      const supplierOf = new Map(display.map((d) => [d.id, d]));
      return {
        ...header,
        createdAt: iso(header.createdAt),
        exchangeRate: Number(header.exchangeRate),
        estimatedReceipts: Number(header.estimatedReceipts ?? 0),
        estimatedCost: Number(header.estimatedCost ?? 0),
        estimatedDifference: Number(header.estimatedDifference ?? 0),
        lines: lines.map((l) => ({
          ...l,
          supplierId: supplierOf.get(l.quotationItemId)?.supplierId ?? null,
          supplierName: supplierOf.get(l.quotationItemId)?.supplierName ?? null,
          quantity: Number(l.quantity),
          occurrenceCount: Number(l.occurrenceCount),
          unitPrice: Number(l.unitPrice),
          totalAmount: Number(l.totalAmount ?? 0),
        })),
      };
    },
  };
}

export type CostEstimatesService = ReturnType<typeof createCostEstimatesService>;
