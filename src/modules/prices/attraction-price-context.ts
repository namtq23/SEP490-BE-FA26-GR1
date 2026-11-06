import type { Executor } from '../../db/database.js';
import { BusinessRuleError } from '../../shared/errors/index.js';
import { attractionPricesRepository as repo } from './attraction-prices.repository.js';

export interface AttractionPriceContext {
  supplierId: number;
  priceContractId?: number | null;
  seasonId?: number | null;
  validFrom: string;
  validTo: string;
}
/** Dates are the season's dates, never a silently truncated contract/season intersection. */
export async function validatePriceContext(db: Executor, input: AttractionPriceContext) {
  if (input.seasonId != null) {
    const season = await repo.season(db, input.seasonId);
    if (!season || season.disabled) throw new BusinessRuleError('Mùa không tồn tại hoặc đã ngừng sử dụng.');
    if (input.validFrom !== season.startDate || input.validTo !== season.endDate)
      throw new BusinessRuleError('Hiệu lực giá vé phải trùng ngày bắt đầu và kết thúc của mùa đã chọn.');
  }
  if (input.priceContractId != null) {
    const contract = await repo.contract(db, input.priceContractId);
    if (!contract || contract.supplierId !== input.supplierId)
      throw new BusinessRuleError('Hợp đồng không thuộc NCC cảnh điểm này.');
    if (contract.negotiating)
      throw new BusinessRuleError('Hợp đồng còn đàm phán, chưa dùng để lưu giá vào Kho giá.');
    if (input.validFrom < contract.validFrom || input.validTo > contract.validTo)
      throw new BusinessRuleError('Hiệu lực mùa vượt hiệu lực hợp đồng đã chọn.');
  }
}

export const validateAttractionContext = validatePriceContext;
