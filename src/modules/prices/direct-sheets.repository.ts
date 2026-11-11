import { sql } from 'kysely';
import type { Executor } from '../../db/database.js';

export interface DirectSheetRow {
  serviceType: 'visa' | 'attraction';
  supplierId: number;
  supplierName: string;
  supplierCode: string;
  supplierCountryId: number | null;
  contractId: number | null;
  contractCode: string | null;
  seasonId: number | null;
  seasonName: string | null;
  validFrom: string;
  validTo: string;
  priceCount: number;
  updatedAt: Date | string;
}

/**
 * Giá đang dùng của NCC visa và cảnh điểm (áp mọi thị trường), gom theo NCC + hợp đồng + mùa + hiệu lực.
 * Một dòng gom có thể gồm nhiều giá (nhiều dịch vụ, người/đoàn).
 */
export const directSheetsRepository = {
  async list(db: Executor): Promise<DirectSheetRow[]> {
    const { rows } = await sql<DirectSheetRow>`
      SELECT 'visa' AS "serviceType", sup.id AS "supplierId", sup.name AS "supplierName", sup.code AS "supplierCode",
             sup.country_id AS "supplierCountryId", p.price_contract_id AS "contractId", pc.contract_number AS "contractCode",
             p.season_id AS "seasonId", se.name AS "seasonName", p.valid_from AS "validFrom", p.valid_to AS "validTo",
             count(*)::int AS "priceCount", max(p.updated_at) AS "updatedAt"
      FROM bbk_travel.service_price p
      JOIN bbk_travel.visa_service vs ON vs.id = p.visa_service_id
      JOIN bbk_travel.supplier sup ON sup.id = vs.supplier_id
      LEFT JOIN bbk_travel.price_contract pc ON pc.id = p.price_contract_id
      LEFT JOIN bbk_travel.season se ON se.id = p.season_id
      WHERE p.is_active AND p.market_segment_id IS NULL AND p.contract_addendum_id IS NULL
      GROUP BY sup.id, sup.name, sup.code, sup.country_id, p.price_contract_id, pc.contract_number,
               p.season_id, se.name, p.valid_from, p.valid_to
      UNION ALL
      SELECT 'attraction', sup.id, sup.name, sup.code, sup.country_id, p.price_contract_id, pc.contract_number,
             p.season_id, se.name, p.valid_from, p.valid_to, count(*)::int, max(p.updated_at)
      FROM bbk_travel.service_price p
      JOIN bbk_travel.ticket_type tt ON tt.id = p.ticket_type_id
      JOIN bbk_travel.attraction a ON a.id = tt.attraction_id
      JOIN bbk_travel.supplier sup ON sup.id = a.supplier_id
      LEFT JOIN bbk_travel.price_contract pc ON pc.id = p.price_contract_id
      LEFT JOIN bbk_travel.season se ON se.id = p.season_id
      WHERE p.is_active AND p.market_segment_id IS NULL AND p.contract_addendum_id IS NULL
      GROUP BY sup.id, sup.name, sup.code, sup.country_id, p.price_contract_id, pc.contract_number,
               p.season_id, se.name, p.valid_from, p.valid_to
      ORDER BY "updatedAt" DESC
    `.execute(db);
    return rows;
  },
};

export type DirectSheetsRepository = typeof directSheetsRepository;
