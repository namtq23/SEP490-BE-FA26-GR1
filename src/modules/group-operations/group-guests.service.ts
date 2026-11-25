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
import {
  GuestInput,
  GuestRecord,
  GuestProfile,
  type GuestEditInput,
  type RequestData,
} from './group-operations.schemas.js';
import type { GuestImportInput } from './group-intake.schemas.js';
import { validateEvisaDocuments } from './evisa-profile.service.js';
import { intakeRepository } from './group-intake.repository.js';
import { assertUniqueGuests } from './guest-unique.js';
import { validateImportImages, storeImportImages } from './guest-import-images.service.js';

export function createGroupGuestsService(tx: TxRunner) {
  async function editable(ex: Executor, actor: number, groupId: number) {
    if (!(await r.staff(ex)).some((u) => u.id === actor)) throw new ForbiddenError();
    if (!(await r.group(ex, groupId, true))) throw new NotFoundError('đoàn', groupId);
    const req = (await r.lockRequests(ex, groupId)).find((q) => q.kind === 'VISA' && q.assignedTo === actor);
    if (!req || req.status === 'DRAFT')
      throw new ForbiddenError('Chỉ nhân viên được giao phiếu visa đã gửi mới được quản lý khách');
    if (!['ACCEPTED', 'NEEDS_INFO'].includes(req.status))
      throw new BusinessRuleError('Nhận việc trước khi nhập hồ sơ; chỉ sửa trước khi xử lý visa');
    return { req, guests: await r.guests(ex, groupId) };
  }
  const fields = (g: z.infer<typeof GuestRecord>) => [
    g.fullName,
    g.nationality,
    g.needsVisa,
    g.documentNote,
    g.profile,
  ];
  async function record(ex: Executor, actor: number, reqId: number, body: string) {
    await r.updateRequest(ex, reqId, { customerConfirmed: false });
    await r.message(ex, reqId, actor, body, 'GUEST_LIST');
  }
  type Row = z.infer<typeof GuestRecord>;
  const saved = (guests: unknown[]) => guests.map((g) => GuestRecord.parse(g));
  const duplicate = async (ex: Executor, groupId: number, existing: Row[], incoming: Row[]) =>
    assertUniqueGuests(existing, incoming, await intakeRepository.documentHashes(ex, groupId));
  return {
    add: (actor: number, groupId: number, input: z.infer<typeof GuestInput>) =>
      tx(actor, async (ex) => {
        const { req, guests } = await editable(ex, actor, groupId);
        await duplicate(ex, groupId, saved(guests), [input]);
        await validateEvisaDocuments(ex, groupId, input.profile);
        await r.insertGuest(ex, { ...input, profile: JSON.stringify(input.profile), groupId });
        await record(ex, actor, req.id, `Thêm khách: ${input.fullName}`);
      }),
    import: (actor: number, groupId: number, input: z.infer<typeof GuestImportInput>) =>
      tx(actor, async (ex) => {
        const { req, guests } = await editable(ex, actor, groupId);
        if (req.revision !== input.revision)
          throw new ConflictError('Danh sách đã thay đổi. Tải lại trước khi nhập file.');
        const before = saved(guests);
        await duplicate(ex, groupId, before, input.guests);
        validateImportImages(input.guests);
        const stored: Row[] = [];
        for (const guest of input.guests) {
          await validateEvisaDocuments(ex, groupId, guest.profile);
          const prepared = await storeImportImages(ex, actor, groupId, guest);
          await validateEvisaDocuments(ex, groupId, prepared.profile);
          await r.insertGuest(ex, { ...prepared, profile: JSON.stringify(prepared.profile), groupId });
          stored.push(GuestRecord.parse(prepared));
        }
        // Ảnh nhúng trong file vừa lưu thành tài liệu mới: kiểm lại theo SHA-256 để bắt một ảnh dùng cho hai dòng.
        await duplicate(ex, groupId, before, stored);
        await record(ex, actor, req.id, `Nhập ${input.guests.length} khách từ danh sách chuẩn hoá`);
        return { imported: input.guests.length };
      }),
    edit: (actor: number, groupId: number, guestId: number, input: z.infer<typeof GuestEditInput>) =>
      tx(actor, async (ex) => {
        const { req, guests } = await editable(ex, actor, groupId);
        const guest = guests.find((g) => g.id === guestId);
        if (!guest) throw new NotFoundError('khách', guestId);
        if (!['MISSING', 'READY'].includes(guest.visaStatus))
          throw new BusinessRuleError('Khách đã được xử lý, không sửa hồ sơ');
        const previous = GuestRecord.parse(guest);
        if (JSON.stringify(fields(previous)) !== JSON.stringify(fields(input.previous)))
          throw new ConflictError('Hồ sơ đã thay đổi. Mở lại để sửa.');
        const details = req.details as unknown as RequestData;
        if (details.guestIds.includes(guestId) && !input.needsVisa)
          throw new BusinessRuleError('Bỏ chọn khách khỏi danh sách làm visa trước');
        const changes = GuestInput.parse(input);
        await validateEvisaDocuments(ex, groupId, changes.profile);
        await duplicate(ex, groupId, saved(guests.filter((g) => g.id !== guestId)), [changes]);
        await r.editGuest(ex, groupId, guestId, {
          ...changes,
          profile: JSON.stringify(GuestProfile.parse(changes.profile)),
          visaStatus: 'MISSING',
        });
        await record(ex, actor, req.id, `Sửa hồ sơ, cần kiểm tra lại: ${changes.fullName}`);
      }),
    remove: (actor: number, groupId: number, guestId: number) =>
      tx(actor, async (ex) => {
        const { req, guests } = await editable(ex, actor, groupId);
        const guest = guests.find((g) => g.id === guestId);
        if (!guest) throw new NotFoundError('khách', guestId);
        if (!['MISSING', 'READY'].includes(guest.visaStatus))
          throw new BusinessRuleError('Khách đã được xử lý');
        if ((req.details as unknown as RequestData).guestIds.includes(guestId))
          throw new BusinessRuleError('Bỏ chọn và lưu danh sách làm visa trước khi xoá khách');
        await r.removeGuest(ex, groupId, guestId);
        await record(ex, actor, req.id, `Xoá khách chưa xử lý: ${guest.fullName}`);
      }),
  };
}
