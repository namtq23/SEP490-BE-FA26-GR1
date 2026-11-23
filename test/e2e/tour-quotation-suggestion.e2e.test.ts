import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Transaction } from 'kysely';
import type { DB } from '../../src/db/database.js';
import type { TxRunner } from '../../src/db/transaction.js';
import { withTransaction } from '../../src/db/transaction.js';
import { createTourQuotationService } from '../../src/modules/tours/tour-quotation.service.js';
import { toursRepository } from '../../src/modules/tours/tours.repository.js';
import { createE2EContext, uniqueSuffix, type E2EContext } from './setup.js';

describe('Tour → quotation suggested quantities (UC-T01)', () => {
  let ctx: E2EContext;
  beforeAll(async () => {
    ctx = createE2EContext();
  });
  afterAll(async () => {
    await ctx?.database.close();
  });

  async function scenario(fn: (trx: Transaction<DB>) => Promise<void>) {
    const rollback = new Error('ROLLBACK_TOUR_SUGGESTION_FIXTURE');
    try {
      await withTransaction(ctx.database.db, 2, async (trx) => {
        await fn(trx);
        throw rollback;
      });
    } catch (error) {
      if (error !== rollback) throw error;
    }
  }

  it('returns room / meal / vehicle suggestions for the group', async () =>
    scenario(async (trx) => {
      const suffix = uniqueSuffix();
      const segment = await trx
        .insertInto('marketSegment')
        .values({ code: `TS_${suffix}`, name: 'Suggestion fixture' })
        .returning('id')
        .executeTakeFirstOrThrow();
      const tourId = await toursRepository.create(trx, 2, {
        name: 'Suggestion template',
        durationDays: 1,
        dayTitles: ['A'],
      });
      await toursRepository.setStatus(trx, tourId, 'ACTIVE');
      const day = (await toursRepository.days(trx, tourId))[0]!;

      // Khách sạn: 1 phòng đôi cho 2 khách.
      const hotelSupplier = await trx
        .insertInto('supplier')
        .values({ code: `TSH-${suffix}`, name: 'Suggestion hotel', serviceCategory: 'ACCOMMODATION' })
        .returning('id')
        .executeTakeFirstOrThrow();
      const hotel = await trx
        .insertInto('hotel')
        .values({ supplierId: hotelSupplier.id, name: 'Suggestion hotel' })
        .returning('id')
        .executeTakeFirstOrThrow();
      const room = await trx
        .insertInto('roomType')
        .values({ hotelId: hotel.id, name: 'Twin', maxOccupancy: 2 })
        .returning('id')
        .executeTakeFirstOrThrow();
      const roomItem = await trx
        .insertInto('tourItem')
        .values({
          tourDayId: day.id,
          itemOrder: 1,
          description: 'Khách sạn',
          serviceCategory: 'ACCOMMODATION',
          quantity: null,
          unit: 'ROOM',
          roomTypeId: room.id,
        })
        .returning('id')
        .executeTakeFirstOrThrow();

      // Nhà hàng: suất ăn theo số khách.
      const diningSupplier = await trx
        .insertInto('supplier')
        .values({ code: `TSD-${suffix}`, name: 'Suggestion dining', serviceCategory: 'DINING' })
        .returning('id')
        .executeTakeFirstOrThrow();
      const restaurant = await trx
        .insertInto('restaurant')
        .values({ supplierId: diningSupplier.id, name: 'Suggestion dining' })
        .returning('id')
        .executeTakeFirstOrThrow();
      const menu = await trx
        .insertInto('menuPackage')
        .values({ restaurantId: restaurant.id, name: 'Menu' })
        .returning('id')
        .executeTakeFirstOrThrow();
      const diningItem = await trx
        .insertInto('tourItem')
        .values({
          tourDayId: day.id,
          itemOrder: 2,
          description: 'Ăn trưa',
          serviceCategory: 'DINING',
          quantity: null,
          unit: 'PAX',
          menuPackageId: menu.id,
        })
        .returning('id')
        .executeTakeFirstOrThrow();

      // Xe: loại 16 chỗ đang gắn, nhưng đoàn 21 khách + 1 HDV cần ≥ 22 chỗ → gợi ý 35 chỗ.
      const transportSupplier = await trx
        .insertInto('supplier')
        .values({ code: `TST-${suffix}`, name: 'Suggestion transport', serviceCategory: 'TRANSPORT' })
        .returning('id')
        .executeTakeFirstOrThrow();
      const route = await trx
        .insertInto('vehicleRoute')
        .values({
          supplierId: transportSupplier.id,
          name: 'Hà Nội – Hạ Long',
          origin: 'Hà Nội',
          destination: 'Hạ Long',
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      const small = await trx
        .insertInto('vehicleType')
        .values({ name: `16 chỗ ${suffix}`, seatCapacity: 16 })
        .returning('id')
        .executeTakeFirstOrThrow();
      const big = await trx
        .insertInto('vehicleType')
        .values({ name: `35 chỗ ${suffix}`, seatCapacity: 35 })
        .returning('id')
        .executeTakeFirstOrThrow();
      for (const [vehicleTypeId, unitPrice] of [
        [small.id, 100],
        [big.id, 150],
      ] as const) {
        await trx
          .insertInto('servicePrice')
          .values({
            vehicleRouteId: route.id,
            vehicleTypeId,
            unitPrice,
            currencyCode: 'USD',
            pricingUnit: 'TRIP',
            validFrom: '2027-02-01',
            validTo: '2027-02-28',
            updatedBy: 2,
          })
          .execute();
      }
      const transportItem = await trx
        .insertInto('tourItem')
        .values({
          tourDayId: day.id,
          itemOrder: 3,
          description: 'Xe Hà Nội – Hạ Long',
          serviceCategory: 'TRANSPORT',
          quantity: null,
          unit: 'TRIP',
          vehicleRouteId: route.id,
          vehicleTypeId: small.id,
        })
        .returning('id')
        .executeTakeFirstOrThrow();

      // Gọi thẳng service (không qua HTTP): fixture nằm trong transaction chưa commit nên chỉ service cùng trx thấy được.
      const runInTx: TxRunner = (_actor, fn) => fn(trx);
      const svc = createTourQuotationService(trx, runInTx);
      const rows = await svc.preview(2, tourId, {
        startDate: '2027-02-01',
        marketSegmentId: segment.id,
        payingGuestCount: 20,
        focGuestCount: 1,
      });

      const by = (id: number) => rows.find((r) => r.tourItemId === id)!.suggestion;

      expect(by(roomItem.id)).toMatchObject({ quantity: 11, vehicle: null });
      expect(by(diningItem.id)).toMatchObject({ quantity: 21, vehicle: null });
      expect(by(transportItem.id)).toMatchObject({
        quantity: 1,
        vehicle: { seats: 35, neededSeats: 22 },
      });
    }));
});
