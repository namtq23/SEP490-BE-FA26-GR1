import {
  CamelCasePlugin,
  DummyDriver,
  Kysely,
  PostgresAdapter,
  PostgresIntrospector,
  PostgresQueryCompiler,
} from 'kysely';
import { beforeEach, describe, expect, it } from 'vitest';
import type { DB } from '../../db/database.js';
import { tourRequestsRepository } from './tour-requests.repository.js';
import type { TourRequestQuery } from './tour-requests.schemas.js';

let queries: { sql: string; params: readonly unknown[] }[] = [];
const db = new Kysely<DB>({
  log: (event) => {
    queries.push({ sql: event.query.sql, params: event.query.parameters });
  },
  dialect: {
    createAdapter: () => new PostgresAdapter(),
    createDriver: () => new DummyDriver(),
    createIntrospector: (k) => new PostgresIntrospector(k),
    createQueryCompiler: () => new PostgresQueryCompiler(),
  },
  plugins: [new CamelCasePlugin({ underscoreBeforeDigits: true })],
});

/** DummyDriver không trả dòng nào nên câu đếm ném lỗi; chỉ cần SQL đã sinh. */
async function listSql(query: Partial<TourRequestQuery>) {
  await tourRequestsRepository
    .list(db, { page: 1, pageSize: 20, sort: 'newest', ...query })
    .catch(() => undefined);
  const page = queries.find((q) => /limit/.test(q.sql));
  if (!page) throw new Error('Không thấy câu truy vấn trang');
  return page;
}

describe('tourRequestsRepository.list', () => {
  beforeEach(() => {
    queries = [];
  });

  it('lọc theo phân khúc thị trường khi có marketSegmentId', async () => {
    const page = await listSql({ marketSegmentId: 3 });
    expect(page.sql).toMatch(/"r"\."market_segment_id" = \$\d+/);
    expect(page.params).toContain(3);
  });

  it('không thêm điều kiện phân khúc khi không lọc', async () => {
    const page = await listSql({});
    expect(page.sql).not.toMatch(/market_segment_id" =/);
  });

  it.each([
    ['newest', /order by "r"\."created_at" desc, "r"\."id" desc/],
    ['oldest', /order by "r"\."created_at" asc, "r"\."id" asc/],
    ['departure_asc', /order by "r"\."start_date" asc nulls last, "r"\."id" desc/],
    ['departure_desc', /order by "r"\."start_date" desc nulls last, "r"\."id" desc/],
  ] as const)('sắp xếp %s', async (sort, pattern) => {
    const page = await listSql({ sort });
    expect(page.sql).toMatch(pattern);
  });
});
