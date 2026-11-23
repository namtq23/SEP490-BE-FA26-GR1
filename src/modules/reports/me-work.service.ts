import type { Executor } from '../../db/database.js';
import { toPage } from '../../shared/http/pagination.js';
import type { MeWorkRepository } from './me-work.repository.js';
import type { MeWorkQuery, WorkQuotation, WorkQuotationRow } from './me-work.schemas.js';
import { workOverview } from './work-overview.service.js';

export const SOON_EXPIRING_DAYS = 3;
const DAY_MS = 86400000;

export function vietnamDate(now: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const part = (type: string) => parts.find((p) => p.type === type)!.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export function workQuotation(row: WorkQuotationRow, asOf: string): WorkQuotation {
  const daysToExpiry = Math.round((Date.parse(row.validUntil) - Date.parse(asOf)) / DAY_MS);
  const sentDay = row.sentAt ? vietnamDate(new Date(row.sentAt)) : null;
  return {
    ...row,
    daysToExpiry,
    expiry:
      daysToExpiry < 0
        ? 'expired'
        : daysToExpiry === 0
          ? 'today'
          : daysToExpiry <= SOON_EXPIRING_DAYS
            ? 'soon'
            : 'valid',
    waitingDays: sentDay ? Math.max(0, Math.round((Date.parse(asOf) - Date.parse(sentDay)) / DAY_MS)) : null,
  };
}

export function createMeWorkService(deps: {
  db: Executor;
  repo: MeWorkRepository;
  now?: () => Date;
  overview?: typeof workOverview;
}) {
  return {
    async get(ownerId: number, query: MeWorkQuery) {
      const asOf = vietnamDate((deps.now ?? (() => new Date()))());
      const snapshot = await deps.repo.snapshot(deps.db, ownerId, query, asOf);
      const overview = await (deps.overview ?? workOverview)(deps.db, ownerId, query, asOf, snapshot);
      const map = (rows: WorkQuotationRow[]) => rows.map((row) => workQuotation(row, asOf));
      return {
        asOf,
        soonExpiringDays: SOON_EXPIRING_DAYS,
        monthlyQuotationCount: snapshot.monthlyQuotationCount,
        drafts: toPage(map(snapshot.draftRows), snapshot.draftTotal, {
          page: query.draftPage,
          pageSize: query.pageSize,
        }),
        waiting: toPage(map(snapshot.waitingRows), snapshot.waitingTotal, {
          page: query.waitingPage,
          pageSize: query.pageSize,
        }),
        departures: map(snapshot.departures),
        ...overview,
      };
    },
  };
}
export type MeWorkService = ReturnType<typeof createMeWorkService>;
