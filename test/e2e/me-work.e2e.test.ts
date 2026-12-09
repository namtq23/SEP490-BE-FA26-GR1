import request from 'supertest';
import { pino } from 'pino';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { loadEnv } from '../../src/config/env.js';
import { withTransaction } from '../../src/db/transaction.js';
import { quotationsRepository } from '../../src/modules/quotations/quotations.repository.js';
import { quotationHistoryRepository } from '../../src/modules/quotations/quotation-history.repository.js';
import { MeWorkSchema } from '../../src/modules/reports/me-work.schemas.js';
import { addDays, createE2EContext, login, uniqueSuffix, type E2EContext } from './setup.js';

describe('GET /me/work — real owner-scoped version queues', () => {
  let ctx: E2EContext;
  let sale: string;
  let otherId: number;
  let ownerId: number;
  let admin: string;
  beforeAll(async () => {
    ctx = createE2EContext();
    sale = await login(ctx.app, 'SALE-01');
    admin = await login(ctx.app, 'QT-ADMIN');
    const other = await login(ctx.app, 'SALE-02');
    ownerId = (await request(ctx.app).get('/api/v1/auth/me').auth(sale, { type: 'bearer' })).body.id;
    otherId = (await request(ctx.app).get('/api/v1/auth/me').auth(other, { type: 'bearer' })).body.id;
  });
  afterAll(async () => ctx?.database.close());

  it('requires login/quotation permission and rejects owner overrides and invalid pages', async () => {
    await request(ctx.app).get('/api/v1/me/work').expect(401);
    await request(ctx.app).get('/api/v1/me/work').auth(admin, { type: 'bearer' }).expect(403);
    for (const query of [{ ownerId: otherId }, { sellerId: otherId }, { draftPage: 0 }, { pageSize: 51 }]) {
      await request(ctx.app).get('/api/v1/me/work').auth(sale, { type: 'bearer' }).query(query).expect(400);
    }
  });

  it('keeps latest drafts alongside older applied/sent versions, paginates, excludes others and closes superseded waiting', async () => {
    const rollback = new Error('ROLLBACK_MY_WORK_FIXTURE');
    try {
      await withTransaction(ctx.database.db, ownerId, async (trx) => {
        const app = createApp({
          env: loadEnv({ ...process.env, NODE_ENV: 'test' }),
          db: trx,
          runInTx: (_actor, fn) => fn(trx),
          logger: pino({ level: 'silent' }),
        });
        const get = async (query = {}) => {
          const res = await request(app)
            .get('/api/v1/me/work')
            .auth(sale, { type: 'bearer' })
            .query({ pageSize: 50, ...query })
            .expect(200);
          return MeWorkSchema.parse(res.body);
        };
        const baseline = await get();
        const suffix = uniqueSuffix();
        const partner = await trx
          .insertInto('partnerAgent')
          .values((eb) => ({
            ownerUserId: eb.selectFrom('appUser').select('id').where('employeeCode', '=', 'SALE-01'),
            code: `MW-${suffix}`,
            name: 'My work agent',
          }))
          .returning('id')
          .executeTakeFirstOrThrow();
        const segment = await trx
          .insertInto('marketSegment')
          .values({ code: `MW_${suffix}`, name: 'My work' })
          .returning('id')
          .executeTakeFirstOrThrow();
        const tour = await trx
          .insertInto('tour')
          .values({ code: `MW-${suffix}`, name: 'My work tour', durationDays: 1, createdBy: ownerId })
          .returning('id')
          .executeTakeFirstOrThrow();
        async function quote(family: string, version: number, actor = ownerId) {
          const q = await trx
            .insertInto('quotation')
            .values({
              quotationNumber: `MW-${suffix}-${family}`,
              versionNumber: version,
              createdBy: actor,
              tourId: tour.id,
              partnerAgentId: partner.id,
              marketSegmentId: segment.id,
              startDate: addDays(2),
              endDate: addDays(2),
              validUntil: addDays(10),
              payingGuestCount: 20,
              currencyCode: 'USD',
              exchangeRate: 26000,
              exchangeRateBaseCurrency: 'VND',
            })
            .returning('id')
            .executeTakeFirstOrThrow();
          await trx
            .insertInto('quotationItem')
            .values({
              quotationId: q.id,
              itemOrder: 1,
              name: 'Manual service',
              priceSource: 'ESTIMATE',
              quantity: 20,
              unit: 'PERSON',
              costQuantity: 20,
              saleQuantity: 20,
              sourceUnitPrice: 10,
              sourceCurrencyCode: 'USD',
              conversionRate: 1,
              baseCostUnitPrice: 10,
              costUnitPrice: 10,
              unitPrice: 12,
              currencyCode: 'USD',
              salePriceMode: 'MANUAL',
            })
            .execute();
          return q.id;
        }
        const applied = await quote('APPLIED', 1);
        await quotationsRepository.send(trx, applied);
        await quotationsRepository.confirm(trx, applied);
        await quotationHistoryRepository.select(trx, `MW-${suffix}-APPLIED`, 1, ownerId);
        const olderDraft = await quote('APPLIED', 2);
        const latestDraft = await quote('APPLIED', 3);
        const sent = await quote('WAITING', 1);
        await quotationsRepository.send(trx, sent);
        const newDraft = await quote('WAITING', 2);
        const other = await quote('OTHER', 1, otherId);
        const removed = await quote('DELETED', 1);
        await trx.updateTable('quotation').set({ deletedAt: new Date() }).where('id', '=', removed).execute();
        const addPending = (id: number) =>
          trx
            .insertInto('quotationItem')
            .values({
              quotationId: id,
              itemOrder: 2,
              name: 'Waiting supplier',
              priceSource: 'REQUESTED',
              quantity: 20,
              unit: 'PERSON',
              costQuantity: 20,
              saleQuantity: 20,
              sourceUnitPrice: null,
              sourceCurrencyCode: null,
              conversionRate: null,
              baseCostUnitPrice: 0,
              costUnitPrice: 0,
              unitPrice: 0,
              currencyCode: 'USD',
              isApplied: false,
            })
            .execute();
        await addPending(latestDraft);
        await addPending(olderDraft);
        await addPending(other);

        const work = await get();
        expect(work.drafts.meta.total).toBe(baseline.drafts.meta.total + 2);
        const drafts = work.drafts.data.map((q) => q.id);
        expect(drafts).toEqual(expect.arrayContaining([latestDraft, newDraft]));
        for (const excluded of [applied, olderDraft, other, removed]) expect(drafts).not.toContain(excluded);
        expect(work.drafts.data.find((q) => q.id === latestDraft)?.appliedVersionId).toBe(applied);
        expect(work.waiting.data.map((q) => q.id)).toContain(sent);
        expect(work.departures.map((q) => q.id)).toContain(applied);
        expect(work.monthlyQuotationCount).toBe(baseline.monthlyQuotationCount + 2);
        expect(work.pendingPrices.meta.total).toBe(baseline.pendingPrices.meta.total + 1);
        expect(work.pendingPrices.data.find((p) => p.quotation.id === latestDraft)).toMatchObject({
          itemName: 'Waiting supplier',
        });
        expect(work.pendingPrices.data.some((p) => [olderDraft, other].includes(p.quotation.id))).toBe(false);
        expect(work.ruleAlerts.data.some((p) => p.quotation.id === latestDraft)).toBe(true);
        const baseUsd = baseline.monthlyFinance.currencies.find((c) => c.currencyCode === 'USD');
        expect(work.monthlyFinance.confirmedCount).toBe(baseline.monthlyFinance.confirmedCount + 1);
        expect(work.monthlyFinance.currencies.find((c) => c.currencyCode === 'USD')).toMatchObject({
          revenue: (baseUsd?.revenue ?? 0) + 240,
          cost: (baseUsd?.cost ?? 0) + 200,
          grossProfit: (baseUsd?.grossProfit ?? 0) + 40,
        });
        const first = await get({ pageSize: 1 });
        const second = await get({ pageSize: 1, draftPage: 2 });
        expect(first.drafts.data).toHaveLength(1);
        expect(second.drafts.data[0]?.id).not.toBe(first.drafts.data[0]?.id);
        expect(second.drafts.meta.total).toBe(work.drafts.meta.total);
        expect(second.waiting.meta.page).toBe(1);
        expect(second.pendingPrices.meta.page).toBe(1);
        expect((await get({ pendingPage: 100000 })).pendingPrices.data).toEqual([]);
        const outside = await get({ draftPage: 100000 });
        expect(outside.drafts.data).toEqual([]);
        expect(outside.drafts.meta.total).toBe(work.drafts.meta.total);

        await quotationsRepository.send(trx, newDraft);
        expect((await get()).waiting.data.map((q) => q.id)).not.toContain(sent);
        await quotationsRepository.confirm(trx, newDraft);
        const closed = await get();
        expect(closed.waiting.data.map((q) => q.id)).not.toContain(newDraft);
        expect(closed.drafts.data.map((q) => q.id)).not.toContain(newDraft);
        // A newer confirmed version alone must not be counted or replace the applied one.
        const newerConfirmed = await quote('APPLIED', 4);
        await trx
          .updateTable('quotationItem')
          .set({ unitPrice: 24 })
          .where('quotationId', '=', newerConfirmed)
          .execute();
        await quotationsRepository.send(trx, newerConfirmed);
        await quotationsRepository.confirm(trx, newerConfirmed);
        const beforeApply = await get();
        expect(beforeApply.monthlyFinance.currencies.find((c) => c.currencyCode === 'USD')?.revenue).toBe(
          (baseUsd?.revenue ?? 0) + 240,
        );
        await quotationHistoryRepository.select(trx, `MW-${suffix}-APPLIED`, 4, ownerId);
        const afterApply = await get();
        expect(afterApply.monthlyFinance.confirmedCount).toBe(baseline.monthlyFinance.confirmedCount + 1);
        expect(afterApply.monthlyFinance.currencies.find((c) => c.currencyCode === 'USD')?.revenue).toBe(
          (baseUsd?.revenue ?? 0) + 480,
        );
        throw rollback;
      });
    } catch (error) {
      if (error !== rollback) throw error;
    }
  });
});
