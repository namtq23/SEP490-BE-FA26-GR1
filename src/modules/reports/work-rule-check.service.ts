import type { Executor } from '../../db/database.js';
import { priceQuotation, quotationWarnings, totalsOf } from '../quotations/pricing-engine/index.js';
import { loadPricing } from '../quotations/quotation-pricing-input.js';
import { driftOf, storedResult } from '../quotations/quotation-pricing-view.js';
import type { WorkIssue } from './work-overview.schemas.js';

/** Same engine and stored-vs-current comparison as GET /quotations/:id/pricing; never reprices/writes. */
export async function checkWorkRules(db: Executor, quotationId: number): Promise<WorkIssue[]> {
  const loaded = await loadPricing(db, quotationId);
  const fresh = priceQuotation(loaded.input);
  const stored = loaded.items.map((row, i) =>
    storedResult(row, loaded.stored.get(row.id) ?? [], fresh.items[i]!),
  );
  const included = new Set(loaded.input.items.filter((i) => i.included).map((i) => i.id));
  const totals = totalsOf(
    stored.filter((i) => included.has(i.itemId)),
    loaded.input.quotation.payingGuestCount,
  );
  const warnings = [
    ...fresh.items.filter((i) => included.has(i.itemId)).flatMap((i) => i.warnings),
    ...quotationWarnings(totals, loaded.input),
  ];
  const issues: WorkIssue[] = warnings.map((w) => ({
    code: w.code,
    message: w.message,
    itemId: w.itemId ?? null,
    itemName: null,
    dayNumber: loaded.items.find((i) => i.id === w.itemId)?.dayNumber ?? null,
  }));
  for (const id of new Set(
    driftOf(stored, fresh)
      .filter((d) => included.has(d.itemId))
      .map((d) => d.itemId),
  )) {
    issues.push({
      code: 'RULE_DRIFT',
      message: 'Quy tắc hiện tại khác với giá đang lưu: cần kiểm tra và áp lại nếu phù hợp.',
      itemId: id,
      itemName: null,
      dayNumber: loaded.items.find((i) => i.id === id)?.dayNumber ?? null,
    });
  }
  return issues;
}
