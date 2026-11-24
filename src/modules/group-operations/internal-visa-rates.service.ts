import type { z } from 'zod';
import type { Executor } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import {
  ForbiddenError,
  NotFoundError,
  ConflictError,
  BusinessRuleError,
} from '../../shared/errors/index.js';
import { operationsRepository } from './group-operations.repository.js';
import { internalVisaRatesRepository as r } from './internal-visa-rates.repository.js';
import type { RateInput } from './group-operations.schemas.js';
import type { EditVisaRateInput, VisaRateActionInput } from './internal-visa-rates.schemas.js';
export function createInternalVisaRatesService(db: Executor, tx: TxRunner) {
  const scope = async (ex: Executor, actor: number) => {
    if (!(await operationsRepository.staff(ex)).some((u) => u.id === actor))
      throw new ForbiddenError('Chỉ bộ phận Xe–Visa quản lý giá visa nội bộ');
    return !!(await r.manager(ex, actor));
  };
  const get = async (ex: Executor, id: number) => {
    const v = await r.find(ex, id);
    if (!v) throw new NotFoundError('giá visa', id);
    return { ...v, events: await r.events(ex, id) };
  };
  return {
    list: async (actor: number) => r.list(db, actor, await scope(db, actor)),
    get: async (actor: number, id: number) => {
      const manager = await scope(db, actor);
      const v = await get(db, id);
      if (!manager && v.createdBy !== actor && v.status !== 'APPROVED') throw new ForbiddenError();
      return v;
    },
    create: (actor: number, input: z.infer<typeof RateInput>) =>
      tx(actor, async (ex) => {
        await scope(ex, actor);
        const v = await r.create(ex, { ...input, createdBy: actor, status: 'DRAFT' });
        await r.event(ex, v.id, actor, 'CREATED', 'Tạo giá visa nháp');
        return get(ex, v.id);
      }),
    edit: (actor: number, id: number, body: z.infer<typeof EditVisaRateInput>) =>
      tx(actor, async (ex) => {
        await scope(ex, actor);
        const v = await r.lock(ex, id);
        if (!v) throw new NotFoundError('giá visa', id);
        if (v.createdBy !== actor)
          throw new ForbiddenError('Chỉ người nhập được sửa giá nháp hoặc bị trả lại');
        if (v.revision !== body.revision) throw new ConflictError('Giá đã thay đổi, tải lại trước khi lưu');
        if (!['DRAFT', 'RETURNED'].includes(v.status))
          throw new BusinessRuleError('Giá đang chờ duyệt hoặc đã duyệt không được sửa trực tiếp');
        await r.update(ex, id, body.input);
        await r.event(
          ex,
          id,
          actor,
          'UPDATED',
          `Cập nhật ${body.input.name}: ${body.input.unitPrice} ${body.input.currencyCode}/người; áp dụng từ ${body.input.validFrom} đến ${body.input.validUntil ?? 'khi có thay đổi'}`,
        );
        return get(ex, id);
      }),
    action: (
      actor: number,
      id: number,
      body: z.infer<typeof VisaRateActionInput>,
      hasApprovalPermission: boolean,
    ) =>
      tx(actor, async (ex) => {
        const manager = await scope(ex, actor);
        const v = await r.lock(ex, id);
        if (!v) throw new NotFoundError('giá visa', id);
        if (v.revision !== body.revision)
          throw new ConflictError('Giá đã thay đổi, tải lại trước khi thao tác');
        if (body.action === 'SUBMIT') {
          if (v.createdBy !== actor) throw new ForbiddenError('Chỉ người nhập được gửi duyệt');
          if (!['DRAFT', 'RETURNED'].includes(v.status))
            throw new BusinessRuleError('Chỉ gửi được giá nháp hoặc bị trả lại');
          await r.update(ex, id, {
            status: 'PENDING',
            submittedAt: new Date(),
            reviewNote: null,
            reviewedAt: null,
            approvedBy: null,
          });
          await r.event(ex, id, actor, 'SUBMITTED', body.note);
        } else {
          if (!manager || !hasApprovalPermission || v.createdBy === actor)
            throw new ForbiddenError(
              'Quản lý Xe–Visa có quyền duyệt và khác người nhập mới được duyệt/trả lại',
            );
          if (v.status !== 'PENDING') throw new BusinessRuleError('Giá không còn ở trạng thái chờ duyệt');
          const approved = body.action === 'APPROVE';
          await r.update(ex, id, {
            status: approved ? 'APPROVED' : 'RETURNED',
            reviewNote: body.note,
            reviewedAt: new Date(),
            approvedBy: approved ? actor : null,
          });
          await r.event(ex, id, actor, approved ? 'APPROVED' : 'RETURNED', body.note);
        }
        return get(ex, id);
      }),
  };
}
