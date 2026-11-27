import type { IdParamSchema } from '../../docs/common.schemas.js';
import type { HandlerInput } from '../../shared/http/route.js';
import { Permission } from '../../shared/permissions.js';
import type * as S from './price-sheets.schemas.js';
import type { PriceSheetsService } from './price-sheets.service.js';
import type { SheetAccess } from './sheet-access.js';

type Id = typeof IdParamSchema;

export function createPriceSheetsController(s: PriceSheetsService, access: SheetAccess) {
  async function sheet<T>(actorId: number, id: number, action: () => Promise<T>) {
    await access.sheet(actorId, id);
    return action();
  }
  return {
    listPriceSheets: async ({
      user,
      query,
    }: HandlerInput<undefined, typeof S.PriceSheetListQuerySchema, undefined>) =>
      s.listPriceSheets(query, await access.types(user.id)),
    getPriceSheet: ({ user, params }: HandlerInput<Id, undefined, undefined>) =>
      sheet(user.id, params.id, () => s.getPriceSheet(params.id)),
    createPriceSheet: async ({
      user,
      body,
    }: HandlerInput<undefined, undefined, typeof S.CreatePriceSheetBodySchema>) => {
      await access.supplier(user.id, body.supplierId);
      return s.createPriceSheet(user.id, body);
    },
    updateSheet: ({ user, params, body }: HandlerInput<Id, undefined, typeof S.UpdatePriceSheetBodySchema>) =>
      sheet(user.id, params.id, () => s.updateSheet(user.id, params.id, body)),
    saveCells: ({ user, params, body }: HandlerInput<Id, undefined, typeof S.SaveCellsBodySchema>) =>
      sheet(user.id, params.id, () => s.saveCells(user.id, params.id, body)),
    getCells: ({ user, params }: HandlerInput<Id, undefined, undefined>) =>
      sheet(user.id, params.id, () => s.getSourceCells(params.id)),
    submit: ({ user, params }: HandlerInput<Id, undefined, undefined>) =>
      sheet(user.id, params.id, () =>
        s.submit(user.id, params.id, user.permissions?.has(Permission.PriceSheetSubmitDirect) ?? false),
      ),
    createNewVersion: ({ user, params }: HandlerInput<Id, undefined, undefined>) =>
      sheet(user.id, params.id, () => s.createNewVersion(user.id, params.id)),
    listCopySources: ({ user, params }: HandlerInput<Id, undefined, undefined>) =>
      sheet(user.id, params.id, () => s.listCopySources(params.id)),
    listAddendumSheets: async ({ user, params }: HandlerInput<Id, undefined, undefined>) => {
      await access.contract(user.id, params.id);
      return s.listAddendumSheets(params.id);
    },
    history: ({ user, params }: HandlerInput<Id, undefined, undefined>) =>
      sheet(user.id, params.id, () => s.history(params.id)),
  };
}
