import {
  CamelCasePlugin,
  DummyDriver,
  Kysely,
  PostgresAdapter,
  PostgresIntrospector,
  PostgresQueryCompiler,
} from 'kysely';
import { beforeAll, describe, expect, it } from 'vitest';
import type { DB } from '../../db/database.js';
import { quotationDisplayRepository } from './quotation-display.repository.js';

let lastSql = '';
const db = new Kysely<DB>({
  log: (event) => {
    lastSql = event.query.sql;
  },
  dialect: {
    createAdapter: () => new PostgresAdapter(),
    createDriver: () => new DummyDriver(),
    createIntrospector: (k) => new PostgresIntrospector(k),
    createQueryCompiler: () => new PostgresQueryCompiler(),
  },
  plugins: [new CamelCasePlugin({ underscoreBeforeDigits: true })],
});

describe('quotationDisplayRepository.items (tên song ngữ)', () => {
  let sql = '';
  beforeAll(async () => {
    await quotationDisplayRepository.items(db, 1);
    sql = lastSql;
  });

  it('trả tên dịch vụ EN và 中文 ghép từ tài nguyên liên kết', () => {
    expect(sql).toMatch(/as "name_en"/);
    expect(sql).toMatch(/as "name_zh"/);
    for (const ref of [
      'h.name_en',
      'rt.name_en',
      'vr.name_en',
      'vs.name_en',
      'r.name_en',
      'mp.name_en',
      'a.name_en',
      'tt.name_en',
    ]) {
      expect(sql).toContain(ref);
    }
    for (const ref of [
      'h.name_zh',
      'rt.name_zh',
      'vr.name_zh',
      'vs.name_zh',
      'r.name_zh',
      'mp.name_zh',
      'a.name_zh',
      'tt.name_zh',
    ]) {
      expect(sql).toContain(ref);
    }
  });

  it('chỉ ghép khi đủ cả hai phần tên, tránh in nửa Việt nửa Anh', () => {
    expect(sql).toContain('h.name_en is not null and rt.name_en is not null');
    expect(sql).toContain('r.name_zh is not null and mp.name_zh is not null');
  });

  it('trả tên NCC EN và 中文 (cột chinese_name có sẵn)', () => {
    expect(sql).toContain('"s"."name_en" as "supplier_name_en"');
    expect(sql).toContain('"s"."chinese_name" as "supplier_name_zh"');
  });
});
