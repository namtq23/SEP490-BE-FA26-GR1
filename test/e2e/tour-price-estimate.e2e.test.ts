import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { TxRunner } from '../../src/db/transaction.js';
import { withTransaction } from '../../src/db/transaction.js';
import { createTourPriceEstimateService } from '../../src/modules/tours/tour-price-estimate.service.js';
import { createTourQuotationService } from '../../src/modules/tours/tour-quotation.service.js';
import { toursRepository } from '../../src/modules/tours/tours.repository.js';
import { demoDate, demoShiftDays } from './demo-dates.js';
import { createE2EContext, uniqueSuffix, type E2EContext } from './setup.js';

/**
 * BE-AIR-06: giá/khách ước tính = giá/khách của báo giá tạo thật từ tour với cùng dữ liệu (cùng ngày, số khách,
 * FOC 1/15, phân khúc, markup = markup_min, tỷ giá), và ước tính không để lại dữ liệu.
 * Dùng giá DEMO (02_seed_demo.sql): hạng phòng có giá 12/2026 theo phân khúc DEMO, xe trọn gói 300 USD.
 */
describe('BE-AIR-06: tour price estimate', () => {
  let ctx: E2EContext;
  let actorId: number;
  let tourId: number;
  let partnerId: number;
  let segmentId: number;
  let roomTypeId: number;
  // Khởi hành 10/12 của kịch bản demo, dời theo seed (xem demo-dates.ts) để giá và hạn báo giá còn hiệu lực.
  let startDate: string;
  const suffix = uniqueSuffix();

  beforeAll(async () => {
    ctx = createE2EContext();
    const db = ctx.database.db;
    startDate = demoDate('2026-12-10', await demoShiftDays(db));
    actorId = (
      await db
        .selectFrom('appUser')
        .select('id')
        .where('employeeCode', '=', 'SALE-01')
        .executeTakeFirstOrThrow()
    ).id;
    const room = await db
      .selectFrom('servicePrice')
      .select(['roomTypeId', 'marketSegmentId'])
      .where('roomTypeId', 'is not', null)
      .where('pricingUnit', '=', 'ROOM')
      .where('validFrom', '<=', startDate)
      .where('validTo', '>=', startDate)
      .orderBy('id')
      .executeTakeFirstOrThrow();
    roomTypeId = room.roomTypeId!;
    segmentId = room.marketSegmentId!;
    const route = await db
      .selectFrom('servicePrice')
      .select(['vehicleRouteId', 'vehicleTypeId'])
      .where('vehicleRouteId', 'is not', null)
      .orderBy('id')
      .executeTakeFirstOrThrow();
    await withTransaction(db, actorId, async (trx) => {
      partnerId = (
        await trx
          .insertInto('partnerAgent')
          .values({ code: `EST-${suffix}`, name: 'Estimate fixture' })
          .returning('id')
          .executeTakeFirstOrThrow()
      ).id;
      await trx
        .updateTable('marketSegment')
        .set({ markupMin: 12, markupMax: 30 })
        .where('id', '=', segmentId)
        .execute();
      tourId = await toursRepository.create(trx, actorId, {
        name: `Estimate ${suffix}`,
        durationDays: 2,
        dayTitles: ['Hà Nội', 'Hạ Long'],
      });
      const days = await toursRepository.days(trx, tourId);
      await trx
        .insertInto('tourItem')
        .values([
          {
            tourDayId: days[0]!.id,
            itemOrder: 1,
            description: 'Khách sạn',
            serviceCategory: 'ACCOMMODATION',
            quantity: 1,
            unit: 'ROOM',
            roomTypeId,
          },
          {
            tourDayId: days[0]!.id,
            itemOrder: 2,
            description: 'Xe tham quan',
            serviceCategory: 'TRANSPORT',
            quantity: 1,
            unit: 'PACKAGE',
            vehicleRouteId: route.vehicleRouteId,
            vehicleTypeId: route.vehicleTypeId,
          },
          {
            tourDayId: days[1]!.id,
            itemOrder: 1,
            description: 'Bữa trưa (chưa có giá)',
            serviceCategory: 'DINING',
            quantity: 1,
            unit: null,
          },
        ])
        .execute();
      await toursRepository.setStatus(trx, tourId, 'ACTIVE');
    });
  });

  afterAll(async () => {
    if (!ctx) return;
    await withTransaction(ctx.database.db, actorId, async (trx) => {
      if (tourId) {
        const days = await trx.selectFrom('tourDay').select('id').where('tourId', '=', tourId).execute();
        if (days.length)
          await trx
            .deleteFrom('tourItem')
            .where(
              'tourDayId',
              'in',
              days.map((d) => d.id),
            )
            .execute();
        await trx.deleteFrom('tourDay').where('tourId', '=', tourId).execute();
        await trx.deleteFrom('tour').where('id', '=', tourId).execute();
      }
      if (partnerId) await trx.deleteFrom('partnerAgent').where('id', '=', partnerId).execute();
    });
    await ctx.database.close();
  });

  it('matches the price per person of a real quotation created with the same data, and writes nothing', async () => {
    const db = ctx.database.db;
    const before = await db
      .selectFrom('quotation')
      .select((eb) => eb.fn.countAll<number>().as('n'))
      .executeTakeFirstOrThrow();
    const service = createTourPriceEstimateService({ db });
    const outcome = await service.estimate(actorId, {
      tourId,
      partnerAgentId: partnerId,
      marketSegmentId: segmentId,
      startDate,
      adultCount: 32, // đoàn 32 người đã gồm FOC → 30 trả tiền + 2 FOC
      childCount: 0,
      exchangeRate: 26000,
    });
    expect(outcome.error).toBeNull();
    const estimate = outcome.estimate!;
    expect(estimate).toMatchObject({
      paying: 30,
      foc: 2,
      markupPercent: 12,
      currency: 'USD',
      missingPriceCount: 1,
    });
    expect(estimate.pricePerPerson).toBeGreaterThan(0);
    const after = await db
      .selectFrom('quotation')
      .select((eb) => eb.fn.countAll<number>().as('n'))
      .executeTakeFirstOrThrow();
    expect(Number(after.n)).toBe(Number(before.n));

    // Báo giá thật như form FE gửi: 32 người → 16 phòng, xe 1 gói, bữa trưa chờ giá; rồi huỷ fixture.
    const rollback = new Error('ROLLBACK_ESTIMATE_FIXTURE');
    const today = new Date().toISOString().slice(0, 10);
    const days = await toursRepository.days(db, tourId);
    const items = days.flatMap((d) => d.items);
    let real: number | undefined;
    try {
      await withTransaction(db, actorId, async (trx) => {
        const runInTx: TxRunner = (_a, fn) => fn(trx);
        const detail = await createTourQuotationService(trx, runInTx).create(actorId, tourId, {
          partnerAgentId: partnerId,
          marketSegmentId: segmentId,
          startDate,
          // Như ước giá (tour-price-estimate.service): hạn = ngày khởi hành, hoặc hôm nay nếu đã qua.
          validUntil: startDate > today ? startDate : today,
          payingGuestCount: 30,
          focGuestCount: 2,
          currencyCode: 'USD',
          exchangeRate: 26000,
          markupPercent: 12,
          singleRoomSupplement: null,
          isNoShopping: false,
          flightInfo: '',
          items: [
            {
              tourItemId: items[0]!.id,
              quantity: 16,
              unit: 'ROOM',
              occurrenceCount: 1,
              supplierFocQuantity: 0,
              servicePriceId: null,
            },
            {
              tourItemId: items[1]!.id,
              quantity: 1,
              unit: 'PACKAGE',
              occurrenceCount: 1,
              supplierFocQuantity: 0,
              servicePriceId: null,
            },
            {
              tourItemId: items[2]!.id,
              quantity: 32,
              unit: 'PAX',
              occurrenceCount: 1,
              supplierFocQuantity: 0,
              servicePriceId: null,
            },
          ],
        });
        real = Number(detail.pricePerPerson);
        throw rollback;
      });
    } catch (err) {
      if (err !== rollback) throw err;
    }
    expect(estimate.pricePerPerson).toBe(real);
  });

  it('reports a missing segment or exchange rate instead of guessing', async () => {
    const service = createTourPriceEstimateService({
      db: ctx.database.db,
      repo: { segment: async () => undefined, latestUsdRate: async () => null },
    });
    const base = {
      tourId,
      partnerAgentId: partnerId,
      marketSegmentId: segmentId,
      startDate,
      adultCount: 10,
      childCount: 0,
    };
    await expect(service.estimate(actorId, base)).resolves.toEqual({
      estimate: null,
      error: 'Thiếu phân khúc thị trường',
    });
    const noRate = createTourPriceEstimateService({
      db: ctx.database.db,
      repo: {
        segment: async () => ({ id: segmentId, markupMin: 10, markupMax: 20 }),
        latestUsdRate: async () => null,
      },
    });
    await expect(noRate.estimate(actorId, base)).resolves.toEqual({
      estimate: null,
      error: 'Thiếu tỷ giá USD',
    });
  });
});
