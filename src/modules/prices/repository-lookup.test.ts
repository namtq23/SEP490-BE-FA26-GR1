import {
  CamelCasePlugin,
  DummyDriver,
  Kysely,
  PostgresAdapter,
  PostgresIntrospector,
  PostgresQueryCompiler,
} from 'kysely';
import { describe, expect, it } from 'vitest';
import type { DB } from '../../db/database.js';
import { pricesRepository } from './prices.repository.js';
import { PriceRepositoryQuerySchema } from './prices.schemas.js';

const parse = (query: Record<string, string>) => PriceRepositoryQuerySchema.safeParse(query);

describe('Kho giá: tra theo id (UC-K04) — schema', () => {
  it('nhận ids dạng 1,2,3 và bỏ trùng', () => {
    const r = parse({ ids: '5,3,5,9' });
    expect(r.success && r.data.ids).toEqual([5, 3, 9]);
  });

  it('nhận serviceItemIds dạng LOẠI:id', () => {
    const r = parse({ serviceItemIds: 'ACCOMMODATION:12,TRANSPORT:3,ACCOMMODATION:12' });
    expect(r.success && r.data.serviceItemIds).toEqual([
      { category: 'ACCOMMODATION', id: 12 },
      { category: 'TRANSPORT', id: 3 },
    ]);
  });

  it.each(['', '0', '-1', 'a,b', '1,,2', '1;2', '1.5'])('từ chối ids không hợp lệ: "%s"', (ids) => {
    expect(parse({ ids }).success).toBe(false);
  });

  it.each(['hotel:5', 'ACCOMMODATION', 'ACCOMMODATION:', 'ACCOMMODATION:0', 'FOO:3', 'VISA:x'])(
    'từ chối serviceItemIds không hợp lệ: "%s"',
    (serviceItemIds) => {
      expect(parse({ serviceItemIds }).success).toBe(false);
    },
  );

  it('giới hạn 100 phần tử mỗi lần', () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
    expect(parse({ ids: many(100).join(',') }).success).toBe(true);
    expect(parse({ ids: many(101).join(',') }).success).toBe(false);
    expect(
      parse({
        serviceItemIds: many(101)
          .map((i) => `VISA:${i}`)
          .join(','),
      }).success,
    ).toBe(false);
  });

  it('không bắt buộc, các bộ lọc cũ vẫn dùng được', () => {
    const r = parse({ supplierId: '4', date: '2027-01-22' });
    expect(r.success && r.data.ids).toBeUndefined();
    expect(r.success && r.data.serviceItemIds).toBeUndefined();
  });
});

describe('Kho giá: tra theo id (UC-K04) — SQL', () => {
  const sqls: string[] = [];
  const params: unknown[][] = [];
  const db = new Kysely<DB>({
    log: (event) => {
      sqls.push(event.query.sql);
      params.push([...event.query.parameters]);
    },
    dialect: {
      createAdapter: () => new PostgresAdapter(),
      createDriver: () => new DummyDriver(),
      createIntrospector: (k) => new PostgresIntrospector(k),
      createQueryCompiler: () => new PostgresQueryCompiler(),
    },
    plugins: [new CamelCasePlugin({ underscoreBeforeDigits: true })],
  });

  async function run(query: Record<string, string>) {
    sqls.length = 0;
    params.length = 0;
    const parsed = PriceRepositoryQuerySchema.parse(query);
    // DummyDriver không trả hàng nào nên truy vấn đếm báo lỗi; chỉ cần câu SQL đã được ghi lại.
    await pricesRepository.searchRepository(db, parsed, null).catch(() => undefined);
    return { sql: sqls.join('\n'), params: params.flat() };
  }

  it('lọc theo id ô giá bằng IN, dùng tham số (không nối chuỗi)', async () => {
    const { sql, params: p } = await run({ ids: '11,22' });
    expect(sql).toContain('"p"."id" in ($');
    expect(p).toEqual(expect.arrayContaining([11, 22]));
    expect(sql).not.toContain('11,22');
  });

  it('lọc theo dịch vụ: mỗi loại một cột thành phần, nối bằng OR', async () => {
    const { sql, params: p } = await run({ serviceItemIds: 'ACCOMMODATION:7,ACCOMMODATION:8,VISA:9' });
    expect(sql).toContain('"p"."room_type_id" in ($');
    expect(sql).toContain('"p"."visa_service_id" in ($');
    expect(sql).not.toContain('"p"."vehicle_route_id" in');
    expect(sql).toMatch(/room_type_id" in \(\$\d+, \$\d+\) or "p"\."visa_service_id" in/);
    expect(p).toEqual(expect.arrayContaining([7, 8, 9]));
  });

  it('lọc theo khu vực của NCC (UC-T04), dùng tham số', async () => {
    const { sql, params: p } = await run({ administrativeAreaId: '12' });
    expect(sql).toContain('"sup"."administrative_area_id" = $');
    expect(p).toContain(12);
    expect((await run({ supplierId: '3' })).sql).not.toContain('administrative_area_id');
  });

  it('không có ids/serviceItemIds thì không thêm điều kiện id', async () => {
    const { sql } = await run({ supplierId: '3' });
    expect(sql).not.toContain('"p"."id" in');
    expect(sql).not.toContain('room_type_id" in');
  });
});
