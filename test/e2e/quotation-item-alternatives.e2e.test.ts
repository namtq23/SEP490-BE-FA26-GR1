import request from 'supertest';
import { pino } from 'pino';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { loadEnv } from '../../src/config/env.js';
import { withTransaction } from '../../src/db/transaction.js';
import { quotationVersioningRepository } from '../../src/modules/quotations/quotation-versioning.repository.js';
import { addDays, createE2EContext, login, uniqueSuffix, type E2EContext } from './setup.js';

/**
 * FE #175/#176 (migration 0053): lựa chọn tương đương của dòng báo giá — vd khách sạn cùng hạng, cùng giá.
 * Chỉ là thông tin in kèm "X hoặc Y hoặc tương đương": giá và tổng vẫn theo dòng chính.
 */
describe('E2E: quotation item alternatives (0053)', () => {
  let ctx: E2EContext;
  let sale: string;
  let ownerId: number;
  beforeAll(async () => {
    ctx = createE2EContext();
    sale = await login(ctx.app, 'SALE-01');
    ownerId = (await request(ctx.app).get('/api/v1/auth/me').auth(sale, { type: 'bearer' })).body.id;
  });
  afterAll(async () => ctx?.database.close());

  it('adds, reads, edits, clears and copies alternatives without changing the price', async () => {
    const rollback = new Error('ROLLBACK_ALTERNATIVES_FIXTURE');
    try {
      await withTransaction(ctx.database.db, ownerId, async (trx) => {
        const app = createApp({
          env: loadEnv({ ...process.env, NODE_ENV: 'test' }),
          db: trx,
          runInTx: (_actor, fn) => fn(trx),
          logger: pino({ level: 'silent' }),
        });
        const as = (r: request.Test) => r.auth(sale, { type: 'bearer' });
        const suffix = uniqueSuffix();
        const partner = await trx
          .insertInto('partnerAgent')
          .values((eb) => ({
            ownerUserId: eb.selectFrom('appUser').select('id').where('employeeCode', '=', 'SALE-01'),
            code: `ALT-${suffix}`,
            name: 'Alternatives agent',
          }))
          .returning('id')
          .executeTakeFirstOrThrow();
        const segment = await trx
          .insertInto('marketSegment')
          .values({ code: `ALT_${suffix}`, name: 'Alternatives' })
          .returning('id')
          .executeTakeFirstOrThrow();
        const tour = await trx
          .insertInto('tour')
          .values({ code: `ALT-${suffix}`, name: 'Alternatives tour', durationDays: 1, createdBy: ownerId })
          .returning('id')
          .executeTakeFirstOrThrow();
        const quotation = await trx
          .insertInto('quotation')
          .values({
            quotationNumber: `ALT-${suffix}`,
            versionNumber: 1,
            createdBy: ownerId,
            tourId: tour.id,
            partnerAgentId: partner.id,
            marketSegmentId: segment.id,
            startDate: addDays(30),
            endDate: addDays(30),
            validUntil: addDays(40),
            payingGuestCount: 20,
            currencyCode: 'USD',
            exchangeRate: 26000,
            exchangeRateBaseCurrency: 'VND',
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        const path = `/api/v1/quotations/${quotation.id}`;
        const hotel = {
          name: 'Mường Thanh Grand · Deluxe',
          priceSource: 'ESTIMATE',
          quantity: 10,
          unit: 'ROOM',
          sourceUnitPrice: 100,
          sourceCurrencyCode: 'USD',
          conversionRate: 1,
          baseCostUnitPrice: 100,
          unitPrice: 120,
          isApplied: true,
        };

        const added = await as(request(app).post(`${path}/items`))
          .send({ ...hotel, optionIds: [], alternatives: [' Novotel Hà Nội ', 'Sheraton Hanoi West'] })
          .expect(201);
        const line = added.body.items.find((i: { name: string }) => i.name === hotel.name);
        // Cắt khoảng trắng; giá và thành tiền vẫn theo dòng chính.
        expect(line.alternatives).toEqual(['Novotel Hà Nội', 'Sheraton Hanoi West']);
        expect(line.unitPrice).toBe(120);
        expect(line.totalAmount).toBe(1200);

        const read = await as(request(app).get(path)).expect(200);
        expect(read.body.items.find((i: { id: number }) => i.id === line.id).alternatives).toEqual([
          'Novotel Hà Nội',
          'Sheraton Hanoi West',
        ]);

        // Sửa giá không mất danh sách; tối đa 5 lựa chọn, không nhận chuỗi rỗng.
        const repriced = await as(request(app).patch(`${path}/items/${line.id}`))
          .send({ unitPrice: 130 })
          .expect(200);
        expect(repriced.body.items.find((i: { id: number }) => i.id === line.id).alternatives).toHaveLength(
          2,
        );
        for (const alternatives of [['a', 'b', 'c', 'd', 'e', 'f'], ['  ']])
          await as(request(app).patch(`${path}/items/${line.id}`))
            .send({ alternatives })
            .expect(400);

        // Phiên bản mới chép nguyên danh sách.
        const copy = await trx
          .insertInto('quotation')
          .values({
            quotationNumber: `ALT-${suffix}`,
            versionNumber: 2,
            createdBy: ownerId,
            tourId: tour.id,
            partnerAgentId: partner.id,
            marketSegmentId: segment.id,
            startDate: addDays(30),
            endDate: addDays(30),
            validUntil: addDays(40),
            payingGuestCount: 20,
            currencyCode: 'USD',
            exchangeRate: 26000,
            exchangeRateBaseCurrency: 'VND',
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        await quotationVersioningRepository.copyChildren(trx, quotation.id, copy.id);
        const copied = await trx
          .selectFrom('quotationItem')
          .select('alternatives')
          .where('quotationId', '=', copy.id)
          .executeTakeFirstOrThrow();
        expect(copied.alternatives).toEqual(['Novotel Hà Nội', 'Sheraton Hanoi West']);

        // Gửi [] để xoá.
        const cleared = await as(request(app).patch(`${path}/items/${line.id}`))
          .send({ alternatives: [] })
          .expect(200);
        expect(cleared.body.items.find((i: { id: number }) => i.id === line.id).alternatives).toEqual([]);
        throw rollback;
      });
    } catch (error) {
      if (error !== rollback) throw error;
    }
  });
});
