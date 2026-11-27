import type { Executor } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import { BusinessRuleError, ConflictError, NotFoundError } from '../../shared/errors/index.js';
import { exchangeRatesRepository, type ExchangeRatesRepository } from './exchange-rates.repository.js';
import type {
  CreateExchangeRateBody,
  ExchangeRatePeriodDto,
  UpdateExchangeRateBody,
} from './exchange-rates.schemas.js';

/** Hôm nay theo giờ Việt Nam (YYYY-MM-DD) — ngày lập báo giá dùng để chọn kỳ tỷ giá. */
export const vnToday = (now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(now);

const dmy = (iso: string) => iso.split('-').reverse().join('/');

type Row = NonNullable<Awaited<ReturnType<ExchangeRatesRepository['find']>>>;
const toDto = (r: Row): ExchangeRatePeriodDto => ({
  id: r.id,
  rate: Number(r.rate),
  validFrom: String(r.validFrom),
  validTo: String(r.validTo),
  note: r.note,
  updatedByName: r.updatedByName,
  updatedAt: new Date(r.updatedAt).toISOString(),
});

/**
 * Tỷ giá VND/USD áp cho báo giá lập ngày `date` (mặc định hôm nay, giờ VN). Seller không nhập tỷ giá:
 * chưa có kỳ chứa ngày đó → chặn lập báo giá, nhờ Tổng quản cấu hình.
 */
export async function requireQuoteRate(db: Executor, date = vnToday()): Promise<number> {
  const period = await exchangeRatesRepository.forDate(db, date);
  if (!period)
    throw new BusinessRuleError(
      `Chưa có tỷ giá VND/USD cho ngày ${dmy(date)}. Nhờ Tổng quản cấu hình ở Cấu hình › Tỷ giá.`,
      [{ path: 'exchangeRate', message: 'Chưa cấu hình tỷ giá' }],
    );
  return Number(period.rate);
}

export interface ExchangeRatesServiceDeps {
  db: Executor;
  runInTx: TxRunner;
  repo: ExchangeRatesRepository;
  now?: () => Date;
}

/** Cấu hình › Tỷ giá: các kỳ tỷ giá VND/USD không chồng nhau, chỉ Tổng quản sửa. */
export function createExchangeRatesService({
  db,
  runInTx,
  repo,
  now = () => new Date(),
}: ExchangeRatesServiceDeps) {
  async function get(executor: Executor, id: number) {
    const row = await repo.find(executor, id);
    if (!row) throw new NotFoundError('kỳ tỷ giá', id);
    return row;
  }
  async function assertNoOverlap(executor: Executor, from: string, to: string, exceptId?: number) {
    const other = await repo.overlapping(executor, from, to, exceptId);
    if (other)
      throw new ConflictError(
        `Trùng khoảng ngày với kỳ ${dmy(String(other.validFrom))} – ${dmy(String(other.validTo))}. ` +
          'Sửa kỳ đó hoặc chọn khoảng ngày khác.',
        [{ path: 'validFrom', message: 'Trùng với kỳ tỷ giá khác' }],
      );
  }
  return {
    list: async () => (await repo.list(db)).map(toDto),

    async current(date?: string) {
      const day = date ?? vnToday(now());
      const row = await repo.forDate(db, day);
      return { date: day, period: row ? toDto(row) : null };
    },

    create: (actorId: number, input: CreateExchangeRateBody) =>
      runInTx(actorId, async (trx) => {
        await assertNoOverlap(trx, input.validFrom, input.validTo);
        const { id } = await repo.insert(trx, { ...input, updatedBy: actorId });
        return toDto(await get(trx, id));
      }),

    update: (actorId: number, id: number, input: UpdateExchangeRateBody) =>
      runInTx(actorId, async (trx) => {
        const old = await get(trx, id);
        const from = input.validFrom ?? String(old.validFrom);
        const to = input.validTo ?? String(old.validTo);
        if (to < from) throw new BusinessRuleError('Ngày kết thúc phải bằng hoặc sau ngày bắt đầu.');
        await assertNoOverlap(trx, from, to, id);
        await repo.update(trx, id, { ...input, updatedBy: actorId });
        return toDto(await get(trx, id));
      }),

    /** Báo giá đã chốt tỷ giá vào chính nó nên xoá kỳ không ảnh hưởng báo giá cũ. */
    remove: (actorId: number, id: number) =>
      runInTx(actorId, async (trx) => {
        await get(trx, id);
        await repo.remove(trx, id);
      }),
  };
}

export type ExchangeRatesService = ReturnType<typeof createExchangeRatesService>;
