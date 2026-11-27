import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createE2EContext, login, type E2EContext } from './setup.js';

/**
 * Cấu hình › Tỷ giá (issue FE #119): Tổng quản khai báo tỷ giá VND/USD theo khoảng ngày, các kỳ không chồng
 * nhau; Sale chỉ xem. Dùng khoảng ngày sau 2030 để không đụng kỳ mẫu của dev seed (2020–2030).
 */
describe('E2E: exchange rate periods', () => {
  let ctx: E2EContext;
  let tq = '';
  let sale = '';
  const ids: number[] = [];
  const api = () => request(ctx.app);
  const P = '/api/v1/catalog/exchange-rates';
  const year = 2031 + Math.floor(Math.random() * 60);

  beforeAll(async () => {
    ctx = createE2EContext();
    tq = await login(ctx.app, 'TQ-01');
    sale = await login(ctx.app, 'SALE-02');
  });

  afterAll(async () => {
    try {
      for (const id of ids) await api().delete(`${P}/${id}`).set('authorization', `Bearer ${tq}`);
    } finally {
      await ctx?.database.close();
    }
  });

  it('lets the Tổng quản add a period and serves it for dates inside it', async () => {
    const res = await api()
      .post(P)
      .set('authorization', `Bearer ${tq}`)
      .send({ rate: 26150, validFrom: `${year}-01-01`, validTo: `${year}-06-30`, note: 'Kỳ đầu năm' })
      .expect(201);
    ids.push(res.body.id);
    expect(res.body).toMatchObject({ rate: 26150, validFrom: `${year}-01-01`, validTo: `${year}-06-30` });
    const cur = await api()
      .get(`${P}/current`)
      .query({ date: `${year}-03-15` })
      .set('authorization', `Bearer ${sale}`);
    expect(cur.status).toBe(200);
    expect(cur.body.period).toMatchObject({ rate: 26150 });
    const gap = await api()
      .get(`${P}/current`)
      .query({ date: `${year}-07-01` })
      .set('authorization', `Bearer ${sale}`);
    expect(gap.body.period).toBeNull();
  });

  it('rejects overlapping periods and rates out of range', async () => {
    await api()
      .post(P)
      .set('authorization', `Bearer ${tq}`)
      .send({ rate: 26200, validFrom: `${year}-06-30`, validTo: `${year}-12-31` })
      .expect(409);
    await api()
      .post(P)
      .set('authorization', `Bearer ${tq}`)
      .send({ rate: 26.2, validFrom: `${year}-07-01`, validTo: `${year}-12-31` })
      .expect(400);
    const ok = await api()
      .post(P)
      .set('authorization', `Bearer ${tq}`)
      .send({ rate: 26200, validFrom: `${year}-07-01`, validTo: `${year}-12-31` })
      .expect(201);
    ids.push(ok.body.id);
    // Kéo kỳ sau chồng lên kỳ đầu năm cũng bị chặn.
    await api()
      .patch(`${P}/${ok.body.id}`)
      .set('authorization', `Bearer ${tq}`)
      .send({ validFrom: `${year}-06-01` })
      .expect(409);
  });

  it('only the Tổng quản can change rates; Sale can read', async () => {
    await api().get(P).set('authorization', `Bearer ${sale}`).expect(200);
    await api()
      .post(P)
      .set('authorization', `Bearer ${sale}`)
      .send({ rate: 26000, validFrom: `${year + 100}-01-01`, validTo: `${year + 100}-01-31` })
      .expect(403);
  });
});
