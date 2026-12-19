import type { z } from 'zod';
import type { Executor } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import {
  BusinessRuleError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../../shared/errors/index.js';
import { operationsRepository as r } from './group-operations.repository.js';
import type * as S from './group-operations.schemas.js';
import { checkTransition } from './group-operations.workflow.js';
import { createInternalVisaRatesService } from './internal-visa-rates.service.js';
import { createGroupGuestsService } from './group-guests.service.js';
import { snapshotTransport, transportOptions } from './group-transport.service.js';
import { evisaMissingFields, validateEvisaDocuments } from './evisa-profile.service.js';
import { EvisaProfile } from './evisa-profile.schemas.js';
import { groupStatusRepository as statusRepo } from './group-status.repository.js';
import type { GroupStatusInput } from './group-status.schemas.js';
import { assertVisaReadyToRun } from './group-run-visa.js';

export function createOperationsService(db: Executor, tx: TxRunner) {
  const guestsService = createGroupGuestsService(tx);
  async function role(ex: Executor, actor: number, audience: 'seller' | 'operations' | 'either' = 'either') {
    const seller = !!(await r.isSeller(ex, actor));
    const operations = (await r.staff(ex)).some((u) => u.id === actor);
    if (audience === 'seller' ? !seller : audience === 'operations' ? !operations : !seller && !operations)
      throw new ForbiddenError('Khu vực chỉ dành cho seller hoặc bộ phận Xe–Visa tương ứng');
    return { seller, operations };
  }
  /** Phiếu nhân viên Xe–Visa được thấy: phiếu giao cho mình, hoặc phiếu mở (chưa ai nhận) đã gửi. */
  const visibleTo = (actor: number) => (v: { assignedTo: number | null; status: string }) =>
    v.status !== 'DRAFT' && (v.assignedTo === actor || (v.assignedTo === null && v.status === 'SUBMITTED'));
  async function access(ex: Executor, actor: number, id: number, lock = false) {
    const scope = await role(ex, actor);
    const group = await r.group(ex, id, lock);
    if (!group) throw new NotFoundError('đoàn', id);
    const all = await r.requests(ex, id);
    const seller = scope.seller && group.sellerId === actor;
    if (!seller && (!scope.operations || !all.some(visibleTo(actor)))) throw new ForbiddenError();
    return { group, seller, all, operations: scope.operations };
  }
  async function get(actor: number, id: number, ex = db) {
    await statusRepo.sync(ex);
    const { group, seller, all } = await access(ex, actor, id);
    const requests = seller ? all : all.filter(visibleTo(actor));
    const guests = seller || requests.some((v) => v.kind === 'VISA') ? await r.guests(ex, id) : [];
    return {
      ...group,
      canSell: seller,
      requests,
      guests: guests.map((g) => ({ ...g, evisaMissingFields: evisaMissingFields(g) })),
      messages: await r.messages(
        ex,
        requests.map((v) => v.id),
      ),
      hasFeedback: await statusRepo.hasFeedback(ex, id),
      statusHistory: await statusRepo.history(ex, id),
    };
  }
  /** Đoàn đã Hoàn tất / Huỷ chỉ còn xem: không mở phiếu mới hay đổi phiếu (vẫn cho trao đổi). */
  function assertOpen(group: { status: string }) {
    if (group.status === 'DONE' || group.status === 'CANCELLED')
      throw new BusinessRuleError('Đoàn đã hoàn tất hoặc đã huỷ, chỉ còn xem');
  }
  async function snapshot(
    ex: Executor,
    groupId: number,
    kind: string,
    details: S.RequestData,
    startDate: string,
  ) {
    if (kind === 'TRANSPORT') {
      return snapshotTransport(ex, groupId, details);
    }
    const guests = await r.guests(ex, groupId);
    if (
      !details.guestIds.length ||
      new Set(details.guestIds).size !== details.guestIds.length ||
      details.guestIds.some((id) => !guests.some((g) => g.id === id && g.needsVisa))
    )
      throw new BusinessRuleError('Chọn khách cần visa thuộc đúng đoàn');
    const rate = details.rateId ? await r.rate(ex, details.rateId) : null;
    if (
      !rate ||
      rate.status !== 'APPROVED' ||
      rate.validFrom > startDate ||
      (rate.validUntil && rate.validUntil < startDate)
    )
      throw new BusinessRuleError('Giá visa không có hiệu lực ngày khởi hành');
    return {
      ...details,
      unitPrice: rate.unitPrice,
      currencyCode: rate.currencyCode,
      rateName: rate.name,
      totalAmount: rate.unitPrice * details.guestIds.length,
    };
  }
  return {
    transportOptions: (actor: number, id: number) => transportOptions(db, actor, id),
    editGuest: async (
      actor: number,
      id: number,
      guestId: number,
      input: z.infer<typeof S.GuestEditInput>,
    ) => {
      await guestsService.edit(actor, id, guestId, input);
      return get(actor, id);
    },
    removeGuest: async (actor: number, id: number, guestId: number) => {
      await guestsService.remove(actor, id, guestId);
      return get(actor, id);
    },
    list: async (actor: number) => {
      const scope = await role(db, actor);
      await statusRepo.sync(db);
      const rows = (await r.groups(db, actor)).map((g) => ({ ...g, guestCount: Number(g.guestCount ?? 0) }));
      return scope.seller ? rows.filter((g) => g.sellerId === actor) : rows;
    },
    queue: async (actor: number) => {
      await role(db, actor, 'operations');
      return r.queue(db, actor);
    },
    staff: async (actor: number) => {
      await role(db, actor, 'seller');
      return r.staff(db);
    },
    rates: async (actor: number) => {
      await role(db, actor);
      return r.rates(db);
    },
    get,
    /** Seller phụ trách đổi trạng thái đoàn; thứ tự, lý do và lịch sử kiểm tra trong set_travel_group_status(). */
    setStatus: (actor: number, id: number, input: GroupStatusInput) =>
      tx(actor, async (ex) => {
        const a = await access(ex, actor, id, true);
        if (!a.seller) throw new ForbiddenError('Chỉ Seller phụ trách đoàn được đổi trạng thái đoàn');
        if (input.to === 'RUNNING') assertVisaReadyToRun(await r.guests(ex, id));
        await statusRepo.set(ex, id, input.to, input.reason?.trim() || null, actor);
        return get(actor, id, ex);
      }),
    addGuest: async (actor: number, id: number, input: z.infer<typeof S.GuestInput>) => {
      await guestsService.add(actor, id, input);
      return get(actor, id);
    },
    rate: (actor: number, input: z.infer<typeof S.RateInput>) =>
      createInternalVisaRatesService(db, tx).create(actor, input),
    request: (actor: number, id: number, input: z.infer<typeof S.RequestInput>) =>
      tx(actor, async (ex) => {
        const a = await access(ex, actor, id, true);
        if (!a.seller) throw new ForbiddenError();
        assertOpen(a.group);
        if (input.kind !== 'VISA') throw new BusinessRuleError('Đã ngừng tạo phiếu xe trong đoàn');
        if (a.all.some((v) => v.kind === input.kind)) throw new ConflictError('Đoàn đã có phiếu loại này');
        // Không chọn người: phiếu mở cho cả bộ phận Xe–Visa, ai nhận việc trước thì phụ trách.
        if (input.assignedTo !== null && !(await r.staff(ex)).some((v) => v.id === input.assignedTo))
          throw new BusinessRuleError('Chọn nhân viên đang hoạt động thuộc Xe/Visa');
        const details = { ...input.details, rateId: null, guestIds: [] };
        const row = await r.insertRequest(ex, {
          groupId: id,
          kind: input.kind,
          assignedTo: input.assignedTo,
          details: JSON.stringify(details),
        });
        await r.message(ex, row.id, actor, 'Tạo phiếu ' + input.details.title, 'CREATED');
        return get(actor, id, ex);
      }),
    action: (actor: number, id: number, input: z.infer<typeof S.ActionInput>) =>
      tx(actor, async (ex) => {
        const req = await r.request(ex, id);
        if (!req) throw new NotFoundError('phiếu', id);
        const claiming = input.action === 'STATUS' && input.status === 'ACCEPTED' && req.assignedTo !== actor;
        // Hai người cùng bấm nhận phiếu mở: phiếu đã khoá FOR UPDATE, người sau báo rõ thay vì 403.
        if (claiming && req.assignedTo !== null && (await r.staff(ex)).some((u) => u.id === actor))
          throw new ConflictError('Phiếu đã có nhân viên khác nhận việc');
        const a = await access(ex, actor, req.groupId);
        // Phiếu mở: nhân viên Xe–Visa chỉ được trao đổi hoặc nhận việc (nhận là tự gán cho mình).
        const open = req.assignedTo === null && a.operations && req.status === 'SUBMITTED';
        const staff = req.assignedTo === actor || (open && claiming);
        if (!a.seller && !staff && !(open && input.action === 'COMMENT')) throw new ForbiddenError();
        if (!a.seller && req.status === 'DRAFT') throw new ForbiddenError('Phiếu nháp chưa được seller gửi');
        if (String(req.kind) === 'TRANSPORT') throw new BusinessRuleError('Phiếu xe cũ chỉ được xem');
        if (input.action === 'COMMENT') {
          await r.message(ex, id, actor, input.body);
          return get(actor, req.groupId, ex);
        }
        assertOpen(a.group);
        if (req.revision !== input.revision)
          throw new ConflictError('Phiếu đã thay đổi, tải lại trước khi thao tác');
        if (['COMPLETED', 'CANCELLED'].includes(req.status)) throw new BusinessRuleError('Phiếu đã đóng');
        const details = req.details as unknown as S.RequestData;
        if (input.action === 'PREPARE') {
          if (!staff || req.kind !== 'VISA') throw new ForbiddenError();
          if (!['ACCEPTED', 'NEEDS_INFO'].includes(req.status))
            throw new BusinessRuleError('Chuẩn bị visa sau khi nhận việc và trước khi xử lý');
          const started = (await r.guests(ex, req.groupId)).filter(
            (g) => details.guestIds.includes(g.id) && !['MISSING', 'READY'].includes(g.visaStatus),
          );
          if (
            started.some((g) => !input.guestIds.includes(g.id)) ||
            (started.length && input.rateId !== details.rateId)
          )
            throw new BusinessRuleError('Không bỏ khách hoặc đổi giá visa đã bắt đầu xử lý');
          const revised = input.guestIds.length
            ? await snapshot(
                ex,
                req.groupId,
                req.kind,
                { ...details, rateId: input.rateId, guestIds: input.guestIds },
                a.group.startDate,
              )
            : {
                ...details,
                rateId: null,
                guestIds: [],
                unitPrice: undefined,
                currencyCode: undefined,
                rateName: undefined,
                totalAmount: undefined,
              };
          await r.message(
            ex,
            id,
            actor,
            JSON.stringify({ before: details, after: revised }),
            'CHANGE_DETAILS',
          );
          await r.updateRequest(ex, id, { details: JSON.stringify(revised), customerConfirmed: false });
        } else if (input.action === 'CONFIRM') {
          if (!a.seller) throw new ForbiddenError();
          if (!['ACCEPTED', 'NEEDS_INFO'].includes(req.status))
            throw new BusinessRuleError('Nhân viên cần nhận việc trước khi xác nhận với partner');
          if (req.kind === 'VISA' && (!details.rateId || !details.guestIds.length))
            throw new BusinessRuleError('Chờ nhân viên visa chuẩn hoá danh sách và chọn giá');
          await r.updateRequest(ex, id, { customerConfirmed: true });
        } else if (input.action === 'AMEND') {
          if (!a.seller || req.status === 'SUBMITTED')
            throw new BusinessRuleError('Chỉ sửa yêu cầu đã nhận; ghi nội dung mới và xác nhận lại');
          const revised =
            req.kind === 'VISA'
              ? {
                  ...details,
                  title: input.details.title,
                  deadline: input.details.deadline,
                  requirements: input.details.requirements,
                }
              : await snapshot(ex, req.groupId, req.kind, input.details, a.group.startDate);
          await r.message(
            ex,
            id,
            actor,
            JSON.stringify({ before: details, after: revised }),
            'CHANGE_DETAILS',
          );
          await r.updateRequest(ex, id, {
            details: JSON.stringify(revised),
            customerConfirmed: false,
            status: req.status === 'DRAFT' ? 'DRAFT' : 'NEEDS_INFO',
          });
        } else if (input.action === 'STATUS') {
          checkTransition(req.status, input.status, a.seller, staff, req.customerConfirmed);
          let submitted: number[] = [];
          if (req.kind === 'VISA' && ['PROCESSING', 'COMPLETED'].includes(input.status)) {
            if (!details.rateId || !details.guestIds.length)
              throw new BusinessRuleError('Chưa chuẩn bị danh sách và giá visa');
            const guests = (await r.guests(ex, req.groupId)).filter((g) => details.guestIds.includes(g.id));
            const allowed =
              input.status === 'PROCESSING'
                ? ['READY', 'PROCESSING', 'RESULT_READY', 'DELIVERED']
                : ['DELIVERED'];
            if (guests.some((g) => !allowed.includes(g.visaStatus)))
              throw new BusinessRuleError(
                input.status === 'COMPLETED' ? 'Cần bàn giao đủ kết quả từng khách' : 'Còn khách thiếu hồ sơ',
              );
            // Hồ sơ đoàn nộp một lượt: khách đã đủ hồ sơ chuyển luôn sang Đang xử lý cùng phiếu.
            if (input.status === 'PROCESSING')
              submitted = guests.filter((g) => g.visaStatus === 'READY').map((g) => g.id);
          }
          for (const guestId of submitted) await r.guestStatus(ex, guestId, 'PROCESSING');
          await r.updateRequest(ex, id, {
            status: input.status,
            ...(claiming ? { assignedTo: actor } : {}),
          });
        } else {
          const guest = (await r.guests(ex, req.groupId)).find((g) => g.id === input.guestId);
          if (req.kind !== 'VISA' || !guest || !details.guestIds.includes(guest.id))
            throw new BusinessRuleError('Khách không thuộc phiếu visa');
          if (input.action === 'DOCUMENT') {
            if (!a.seller) throw new ForbiddenError();
            await r.message(ex, id, actor, `${guest.fullName}: ${input.body}`, 'DOCUMENT_NOTE');
            await r.updateRequest(ex, id, {});
          } else {
            const delivery = input.status === 'DELIVERED';
            if (delivery ? !a.seller : !staff)
              throw new ForbiddenError('Nhân viên kiểm tra/xử lý, seller bàn giao kết quả');
            const order = ['MISSING', 'READY', 'PROCESSING', 'RESULT_READY', 'DELIVERED'];
            if (order.indexOf(input.status) !== order.indexOf(guest.visaStatus) + 1)
              throw new BusinessRuleError('Cần cập nhật hồ sơ theo từng bước');
            if (input.status === 'READY') {
              if (!['ACCEPTED', 'NEEDS_INFO'].includes(req.status))
                throw new BusinessRuleError('Nhận việc trước khi kiểm tra hồ sơ');
              const missing = evisaMissingFields(guest);
              if (missing.length)
                throw new BusinessRuleError('Hồ sơ e-visa còn thiếu: ' + missing.join(', '));
              await validateEvisaDocuments(ex, req.groupId, EvisaProfile.parse(guest.profile));
            }
            if (
              ['PROCESSING', 'RESULT_READY', 'DELIVERED'].includes(input.status) &&
              req.status !== 'PROCESSING'
            )
              throw new BusinessRuleError('Phiếu phải đang thực hiện');
            await r.guestStatus(ex, guest.id, input.status);
            await r.updateRequest(ex, id, {});
          }
        }
        await r.message(
          ex,
          id,
          actor,
          `${input.action}${'status' in input ? ' → ' + input.status : ''}: ${input.body}`,
          'ACTION',
        );
        return get(actor, req.groupId, ex);
      }),
  };
}
