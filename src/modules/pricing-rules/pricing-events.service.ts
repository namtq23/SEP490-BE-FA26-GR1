import type { Executor } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import { BusinessRuleError, NotFoundError } from '../../shared/errors/index.js';
import { compact } from '../../shared/object.js';
import type { PricingEventsRepository } from './pricing-events.repository.js';
import type {
  CreatePricingEventBody,
  PricingEventDto,
  UpdatePricingEventBody,
} from './pricing-events.schemas.js';

export interface PricingEventsServiceDeps {
  db: Executor;
  runInTx: TxRunner;
  repo: PricingEventsRepository;
}

/**
 * Sự kiện (Tết, Noel…) chồng lên mùa, dùng cho điều kiện `event` của quy tắc giá. Không xoá — quy tắc
 * tham chiếu theo `code`; dùng `disabled`. `code` không đổi được sau khi tạo.
 */
export function createPricingEventsService({ db, runInTx, repo }: PricingEventsServiceDeps) {
  async function load(executor: Executor, id: number): Promise<PricingEventDto> {
    const e = await repo.find(executor, id);
    if (!e) throw new NotFoundError('sự kiện', id);
    const ranges = await repo.ranges(executor, [id]);
    return { ...e, ranges: ranges.map((r) => ({ from: r.dateFrom, to: r.dateTo })) };
  }

  return {
    async list(includeDisabled: boolean): Promise<PricingEventDto[]> {
      const events = await repo.list(db, includeDisabled);
      const ranges = await repo.ranges(
        db,
        events.map((e) => e.id),
      );
      return events.map((e) => ({
        ...e,
        ranges: ranges.filter((r) => r.eventId === e.id).map((r) => ({ from: r.dateFrom, to: r.dateTo })),
      }));
    },

    create: (actorId: number, body: CreatePricingEventBody) =>
      runInTx(actorId, async (trx) => {
        if (await repo.findByCode(trx, body.code))
          throw new BusinessRuleError(`Mã sự kiện "${body.code}" đã tồn tại`, [
            { location: 'body', path: 'code', message: 'Mã đã tồn tại' },
          ]);
        const { id } = await repo.insert(trx, { code: body.code, name: body.name });
        await repo.replaceRanges(trx, id, body.ranges);
        return load(trx, id);
      }),

    update: (actorId: number, id: number, body: UpdatePricingEventBody) =>
      runInTx(actorId, async (trx) => {
        await load(trx, id);
        await repo.update(trx, id, compact({ name: body.name, disabled: body.disabled }));
        if (body.ranges) await repo.replaceRanges(trx, id, body.ranges);
        return load(trx, id);
      }),
  };
}

export type PricingEventsService = ReturnType<typeof createPricingEventsService>;
