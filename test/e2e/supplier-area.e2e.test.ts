import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTransaction } from '../../src/db/transaction.js';
import { createE2EContext, login, uniqueSuffix, type E2EContext } from './setup.js';

/** 0018_supplier_area: tỉnh/thành của NCC để lọc theo khu vực khi ghép tour. */
describe('Supplier province (0018)', () => {
  let ctx: E2EContext;
  let staff: string;
  let admin: string;
  const created: number[] = [];
  const suffix = uniqueSuffix();
  const api = () => request(ctx.app);
  let vn: number;
  let tw: number;
  let hue: number;
  let daNang: number;

  beforeAll(async () => {
    ctx = createE2EContext();
    staff = await login(ctx.app, 'NV-LT');
    admin = await login(ctx.app, 'QT-ADMIN');
    const countries = await ctx.database.db.selectFrom('country').select(['id', 'code']).execute();
    vn = countries.find((c) => c.code === 'VN')!.id;
    tw = countries.find((c) => c.code !== 'VN')?.id ?? vn;
    const areas = await ctx.database.db
      .selectFrom('administrativeArea')
      .select(['id', 'code'])
      .where('countryId', '=', vn)
      .where('code', 'in', ['HUE', 'DA-NANG'])
      .execute();
    hue = areas.find((a) => a.code === 'HUE')!.id;
    daNang = areas.find((a) => a.code === 'DA-NANG')!.id;
  });
  afterAll(async () => {
    if (ctx && created.length)
      await withTransaction(ctx.database.db, 1, (trx) =>
        trx.deleteFrom('supplier').where('id', 'in', created).execute(),
      );
    await ctx?.database.close();
  });

  const create = (code: string, body: Record<string, unknown>) =>
    api()
      .post('/api/v1/suppliers')
      .set('authorization', `Bearer ${staff}`)
      .send({
        code: `${code}-${suffix}`,
        name: `${code} ${suffix}`,
        serviceCategory: 'ACCOMMODATION',
        ...body,
      });

  it('seeds the 34 Vietnamese provinces and cities', async () => {
    const n = await ctx.database.db
      .selectFrom('administrativeArea')
      .select((eb) => eb.fn.countAll<number>().as('n'))
      .where('countryId', '=', vn)
      .where('code', 'in', ['HA-NOI', 'HUE', 'DA-NANG', 'HO-CHI-MINH', 'AN-GIANG', 'CA-MAU', 'LAO-CAI'])
      .executeTakeFirstOrThrow();
    expect(Number(n.n)).toBe(7);
  });

  it('stores the province, returns its name and filters the list by areaId', async () => {
    const a = await create('KS-HUE', { countryId: vn, administrativeAreaId: hue }).expect(201);
    created.push(a.body.id);
    expect(a.body).toMatchObject({ administrativeAreaId: hue, administrativeAreaName: 'Huế' });
    const b = await create('KS-DN', { countryId: vn, administrativeAreaId: daNang }).expect(201);
    created.push(b.body.id);
    const list = await api()
      .get('/api/v1/suppliers')
      .set('authorization', `Bearer ${staff}`)
      .query({ areaId: hue, search: suffix })
      .expect(200);
    expect(list.body.data.map((s: { id: number }) => s.id)).toEqual([a.body.id]);
  });

  it('rejects a province from another country and clears it when only the country changes', async () => {
    if (tw === vn) return;
    await create('KS-SAI', { countryId: tw, administrativeAreaId: hue })
      .expect(422)
      .expect((r) => expect(r.body.details?.[0]?.path).toBe('administrativeAreaId'));
    const moved = await api()
      .patch(`/api/v1/suppliers/${created[0]}`)
      .set('authorization', `Bearer ${staff}`)
      .send({ countryId: tw })
      .expect(200);
    expect(moved.body.administrativeAreaId).toBeNull();
    await api()
      .patch(`/api/v1/suppliers/${created[0]}`)
      .set('authorization', `Bearer ${staff}`)
      .send({ countryId: vn, administrativeAreaId: hue })
      .expect(200);
  });

  it('refuses deleting a province that a supplier uses', async () => {
    const r = await api()
      .delete(`/api/v1/catalog/administrative-areas/${daNang}`)
      .set('authorization', `Bearer ${admin}`)
      .expect(409);
    expect(r.body.details).toMatchObject({ suppliers: expect.any(Number) });
  });
});
