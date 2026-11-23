import type { Executor } from '../../db/database.js';
import { toPage } from '../../shared/http/pagination.js';
import { invalidPriceIds } from '../quotations/quotation-program.js';
import type { WorkSnapshot } from './me-work.repository.js';
import type { MeWorkQuery } from './me-work.schemas.js';
import { workOverviewRepository, type WorkOverviewRepository } from './work-overview.repository.js';
import type { PendingLine, RuleAlert, WorkIssue } from './work-overview.schemas.js';
import { checkWorkRules } from './work-rule-check.service.js';

export function monthRange(asOf: string) {
  const from = `${asOf.slice(0, 7)}-01`;
  const next = new Date(`${from}T00:00:00Z`);
  next.setUTCMonth(next.getUTCMonth() + 1);
  return {
    from,
    until: next.toISOString().slice(0, 10),
    to: new Date(next.getTime() - 86400000).toISOString().slice(0, 10),
  };
}

export async function workOverview(
  db: Executor,
  ownerId: number,
  query: MeWorkQuery,
  asOf: string,
  snapshot: WorkSnapshot,
  deps: { repo?: WorkOverviewRepository; check?: typeof checkWorkRules } = {},
) {
  const repo = deps.repo ?? workOverviewRepository;
  const check = deps.check ?? checkWorkRules;
  const candidates = snapshot.draftCandidates;
  const period = monthRange(asOf);
  const [lines, currencies] = await Promise.all([
    repo.lines(
      db,
      candidates.map((q) => q.id),
    ),
    repo.finance(db, ownerId, period.from, period.until),
  ]);
  const pending: PendingLine[] = [];
  const alerts: RuleAlert[] = [];
  // Bounded evaluations; no frontend fan-out or silent truncation of counts to the loaded draft page.
  for (let offset = 0; offset < candidates.length; offset += 4) {
    const group = await Promise.all(
      candidates.slice(offset, offset + 4).map(async (quotation) => {
        const ownLines = lines.filter((i) => i.quotationId === quotation.id);
        const invalid = new Set(invalidPriceIds(quotation.startDate, ownLines));
        const issues: WorkIssue[] = [];
        for (const line of ownLines) {
          const requested =
            line.priceSource === 'REQUESTED' && line.sourceUnitPrice === null && !line.isApplied;
          const missing =
            line.included &&
            (line.sourceUnitPrice === null ||
              line.sourceCurrencyCode === null ||
              line.conversionRate === null);
          if (requested || missing)
            pending.push({
              quotation,
              itemId: line.id,
              itemName: line.name,
              dayNumber: line.dayNumber,
              supplierName: line.supplierName,
              reason: requested ? 'Đang chờ giá NCC' : 'Thiếu giá nguồn hoặc tỷ giá quy đổi',
            });
          if (line.included && invalid.has(line.id))
            issues.push({
              code: 'INVALID_PRICE',
              message: 'Giá không còn khớp ngày dùng, phân khúc, đơn vị hoặc dịch vụ.',
              itemId: line.id,
              itemName: line.name,
              dayNumber: line.dayNumber,
            });
        }
        for (const issue of await check(db, quotation.id)) {
          issues.push({ ...issue, itemName: ownLines.find((i) => i.id === issue.itemId)?.name ?? null });
        }
        return { quotation, issues };
      }),
    );
    alerts.push(...group.filter((g) => g.issues.length > 0));
  }
  const page = <T>(rows: T[], n: number) =>
    toPage(rows.slice((n - 1) * query.pageSize, n * query.pageSize), rows.length, {
      page: n,
      pageSize: query.pageSize,
    });
  // Pending pushes complete before each asynchronous rule check, keeping candidate/day/item order stable.
  return {
    pendingPrices: page(pending, query.pendingPage),
    ruleAlerts: page(alerts, query.rulePage),
    monthlyFinance: {
      from: period.from,
      to: period.to,
      confirmedCount: currencies.reduce((n, c) => n + c.quotationCount, 0),
      currencies,
    },
    reminders: snapshot.reminders,
  };
}
