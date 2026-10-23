import type { IdParamSchema } from '../../docs/common.schemas.js';
import type { HandlerInput } from '../../shared/http/route.js';
import type * as S from './price-sheets.schemas.js';
import type { PriceSheetsService } from './price-sheets.service.js';

type Id = typeof IdParamSchema;

export function createPriceSheetsController(s: PriceSheetsService) {
  return {
    listPriceSheets: ({ query }: HandlerInput<undefined, typeof S.PriceSheetListQuerySchema, undefined>) =>
      s.listPriceSheets(query),
    getPriceSheet: ({ params }: HandlerInput<Id, undefined, undefined>) => s.getPriceSheet(params.id),
    createPriceSheet: ({
      user,
      body,
    }: HandlerInput<undefined, undefined, typeof S.CreatePriceSheetBodySchema>) =>
      s.createPriceSheet(user.id, body),
    updateSheet: ({
      user,
      params,
      body,
    }: HandlerInput<Id, undefined, typeof S.UpdatePriceSheetBodySchema>) =>
      s.updateSheet(user.id, params.id, body),
    saveCells: ({ user, params, body }: HandlerInput<Id, undefined, typeof S.SaveCellsBodySchema>) =>
      s.saveCells(user.id, params.id, body),
    getCells: ({ params }: HandlerInput<Id, undefined, undefined>) => s.getSourceCells(params.id),
    submit: ({ user, params }: HandlerInput<Id, undefined, undefined>) => s.submit(user.id, params.id),
    createNewVersion: ({ user, params }: HandlerInput<Id, undefined, undefined>) =>
      s.createNewVersion(user.id, params.id),
    listCopySources: ({ params }: HandlerInput<Id, undefined, undefined>) => s.listCopySources(params.id),
    listAddendumSheets: ({ params }: HandlerInput<Id, undefined, undefined>) =>
      s.listAddendumSheets(params.id),
    history: ({ params }: HandlerInput<Id, undefined, undefined>) => s.history(params.id),
  };
}
