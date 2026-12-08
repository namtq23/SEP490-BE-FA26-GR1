import type { Executor } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import {
  BusinessRuleError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../../shared/errors/index.js';
import { toPage } from '../../shared/http/pagination.js';
import type { ToursRepository } from './tours.repository.js';
import type { tourDaysRepository } from './tour-days.repository.js';
import type {
  CreateTour,
  UpdateTour,
  DayInput,
  TourQuery,
  DuplicateTour,
  TourStatus,
  DayOrder,
  InsertDay,
} from './tours.schemas.js';
import { insertionOrder, isDayPermutation, removalOrder } from './tour-day-order.js';
import { copyName, nextCopyNumber, rootCode } from './tour-code.js';
import { tripDocJobs } from '../ai/trips/trip-doc-jobs.js';
import { tourRequestsRepository } from '../tour-requests/tour-requests.repository.js';
import { requestDraftRepository } from './request-draft.repository.js';
import { buildRequestDraft } from './request-draft.js';
import { draftsTrackingRepository } from '../ai/ait/drafts-tracking.repository.js';

export function createToursService({
  db,
  runInTx,
  repo,
  dayRepo,
  aitEnabled = false,
}: {
  db: Executor;
  runInTx: TxRunner;
  repo: ToursRepository;
  dayRepo: typeof tourDaysRepository;
  aitEnabled?: boolean;
}) {
  /** Tour Nháp của người khác coi như không tồn tại (404), giống tour không có. */
  async function get(viewerId: number, id: number, executor = db) {
    const tour = await repo.find(executor, id, viewerId);
    if (!tour) throw new NotFoundError('tour mẫu', id);
    return { ...tour, days: await repo.days(executor, id) };
  }
  async function editable(actorId: number, id: number, executor: Executor) {
    await repo.lock(executor, id);
    const tour = await get(actorId, id, executor);
    if (tour.createdBy !== actorId) throw new ForbiddenError('Chỉ người tạo được sửa hoặc xoá tour mẫu này.');
    if (tour.status === 'ARCHIVED') throw new BusinessRuleError('Tour đã lưu trữ không thể sửa.');
    return tour;
  }
  async function unpublishable(actorId: number, id: number, executor: Executor) {
    await repo.lock(executor, id);
    const tour = await get(actorId, id, executor);
    if (tour.createdBy === actorId) return editable(actorId, id, executor);
    if (tour.status !== 'ACTIVE') throw new BusinessRuleError('Chỉ gỡ được tour đang dùng chung.');
    return tour;
  }
  /** BE-AIR-05: tour đang dùng chung đổi nội dung → nhúng lại tài liệu chuyến (cùng transaction). */
  async function reindex(
    executor: Executor,
    tour: {
      id: number;
      status: string;
      createdBy: number;
      days?: Awaited<ReturnType<ToursRepository['days']>>;
    },
  ) {
    if (tour.status === 'ACTIVE') await tripDocJobs.tour(executor, tour.id);
    if (aitEnabled && tour.days)
      await draftsTrackingRepository.record(
        executor,
        tour.createdBy,
        tour.id,
        tour.days,
        await repo.days(executor, tour.id),
      );
  }
  return {
    get: (actorId: number, id: number) => get(actorId, id),
    creators: (actorId: number) => repo.creators(db, actorId),
    async list(actorId: number, { createdBy, ...query }: TourQuery) {
      const createdById = createdBy === 'me' ? actorId : createdBy ? Number(createdBy) : undefined;
      const { rows, total } = await repo.list(db, actorId, { ...query, createdById });
      return toPage(rows, total, query);
    },
    create: (actorId: number, input: CreateTour) =>
      runInTx(actorId, async (trx) => {
        if (input.tourRequestId != null && !(await repo.tourRequest(trx, input.tourRequestId)))
          throw new BusinessRuleError('Yêu cầu tour không tồn tại.');
        return get(actorId, await repo.create(trx, actorId, input), trx);
      }),
    fromRequest: (actorId: number, requestId: number) =>
      runInTx(actorId, async (trx) => {
        // Tuần tự hóa các lần tạo từ cùng yêu cầu, kể cả khi bấm lại từ tab khác.
        const locked = await tourRequestsRepository.lock(trx, requestId);
        const request = locked && (await tourRequestsRepository.get(trx, requestId));
        if (!request) throw new NotFoundError('yêu cầu tour', requestId);
        const existing = await requestDraftRepository.existing(trx, requestId, actorId);
        if (existing) return get(actorId, existing.id, trx);
        const days = await buildRequestDraft(trx, request);
        const suffix = ` ${request.requestCode}`;
        const id = await repo.create(trx, actorId, {
          name: `${`Chương trình ${request.partnerName}`.slice(0, 255 - suffix.length).trimEnd()}${suffix}`,
          description: request.requirements?.slice(0, 2000) || null,
          durationDays: days.length,
          dayTitles: days.map((day) => day.title),
          tourRequestId: requestId,
        });
        for (const [index, day] of days.entries()) await dayRepo.save(trx, id, index + 1, day);
        return get(actorId, id, trx);
      }),
    /** Seller nào xem được tour mẫu cũng nhân bản được; bản sao thuộc về người bấm và sửa độc lập. */
    duplicate: (actorId: number, id: number, input: DuplicateTour) =>
      runInTx(actorId, async (trx) => {
        const source = await get(actorId, id, trx);
        if (source.status === 'ARCHIVED') throw new BusinessRuleError('Tour đã lưu trữ không thể nhân bản.');
        const root = rootCode(source.code);
        const n = nextCopyNumber(root, await repo.copyCodes(trx, root));
        const name = input.name?.trim() || copyName(source.name, n);
        return get(actorId, await repo.duplicate(trx, actorId, id, { name, code: `${root}-BS${n}` }), trx);
      }),
    /**
     * Xoá tour mẫu (thường là bản sao nhân bản nhầm). Chỉ người tạo; tour đã dùng tạo báo giá thì
     * không xoá để giữ liên kết "Tour gốc" trong báo giá.
     */
    remove: (actorId: number, id: number) =>
      runInTx(actorId, async (trx) => {
        await editable(actorId, id, trx);
        const quotations = await repo.derivedQuotationCount(trx, id);
        if (quotations > 0)
          throw new ConflictError(`Tour đã được dùng tạo ${quotations} báo giá nên không xoá được.`, {
            quotations,
          });
        await repo.remove(trx, id);
        await tripDocJobs.tour(trx, id, 'DELETE');
      }),
    update: (actorId: number, id: number, input: UpdateTour) =>
      runInTx(actorId, async (trx) => {
        const tour = await editable(actorId, id, trx);
        if (
          tour.days.some(
            (d) => d.dayNumber > input.durationDays && (d.description || d.items.length || d.title),
          )
        )
          throw new BusinessRuleError(
            'Ngày bị bỏ còn nội dung. Hãy xoá nội dung và tiêu đề ngày đó trước khi giảm số ngày.',
          );
        if (input.durationDays < tour.durationDays)
          await repo.resize(trx, id, tour.durationDays, input.durationDays);
        await repo.update(trx, id, input);
        if (input.durationDays > tour.durationDays)
          await repo.resize(trx, id, tour.durationDays, input.durationDays);
        await reindex(trx, tour);
        return get(actorId, id, trx);
      }),
    /**
     * Tour riêng (DRAFT) ↔ dùng chung (ACTIVE). Chia sẻ thì mọi seller thấy và tạo báo giá được, nên
     * mỗi ngày phải có tiêu đề và ít nhất một dịch vụ. Tour riêng vẫn tạo báo giá được (chủ tour).
     */
    setStatus: (actorId: number, id: number, { status }: TourStatus, canUnpublishAny = false) =>
      runInTx(actorId, async (trx) => {
        // Quản trị (user.admin) chỉ được gỡ chia sẻ tour của người khác (ACTIVE → DRAFT), không sửa nội dung.
        const tour =
          canUnpublishAny && status === 'DRAFT'
            ? await unpublishable(actorId, id, trx)
            : await editable(actorId, id, trx);
        if (status === 'ACTIVE') {
          const missing = tour.days
            .filter((d) => !d.title?.trim() || !d.items.length)
            .map((d) => d.dayNumber);
          if (missing.length)
            throw new BusinessRuleError(
              `Chưa chia sẻ được: ngày ${missing.join(', ')} còn thiếu tiêu đề hoặc dịch vụ.`,
              { days: missing },
            );
        }
        await repo.setStatus(trx, id, status);
        // Chia sẻ → nhúng; gỡ chia sẻ → worker thấy không còn ACTIVE và xoá đoạn.
        await tripDocJobs.tour(trx, id);
        // Quản trị gỡ chia sẻ tour người khác: sau đó tour là Nháp riêng của chủ, đọc lại theo người xem sẽ 404.
        if (tour.createdBy !== actorId) return { ...tour, status };
        return get(actorId, id, trx);
      }),
    /** Đổi thứ tự ngày: nội dung từng ngày giữ nguyên, chỉ đổi vị trí. */
    reorderDays: (actorId: number, id: number, { order }: DayOrder) =>
      runInTx(actorId, async (trx) => {
        const tour = await editable(actorId, id, trx);
        if (!isDayPermutation(order, tour.durationDays))
          throw new BusinessRuleError(
            `Thứ tự ngày phải gồm đủ ngày 1–${tour.durationDays}, mỗi ngày một lần.`,
          );
        await dayRepo.reorder(trx, id, order);
        await reindex(trx, tour);
        return get(actorId, id, trx);
      }),
    /** Chèn một ngày trống vào giữa tour; các ngày từ vị trí đó lùi xuống một, nội dung giữ nguyên. */
    insertDay: (actorId: number, id: number, { at }: InsertDay) =>
      runInTx(actorId, async (trx) => {
        const tour = await editable(actorId, id, trx);
        const days = tour.durationDays;
        if (days >= 60) throw new BusinessRuleError('Tour tối đa 60 ngày.');
        if (at > days + 1) throw new BusinessRuleError(`Chỉ chèn được vào vị trí 1–${days + 1}.`);
        await repo.update(trx, id, { name: tour.name, durationDays: days + 1 });
        await repo.resize(trx, id, days, days + 1);
        await dayRepo.reorder(trx, id, insertionOrder(days, at));
        await reindex(trx, tour);
        return get(actorId, id, trx);
      }),
    /** Xoá một ngày bất kỳ (kể cả dịch vụ của ngày đó); các ngày sau dồn lên một. */
    removeDay: (actorId: number, id: number, dayNumber: number) =>
      runInTx(actorId, async (trx) => {
        const tour = await editable(actorId, id, trx);
        const days = tour.durationDays;
        if (days <= 1) throw new BusinessRuleError('Tour phải còn ít nhất 1 ngày.');
        if (dayNumber > days) throw new BusinessRuleError('Ngày nằm ngoài thời lượng tour.');
        if (dayNumber < days) await dayRepo.reorder(trx, id, removalOrder(days, dayNumber));
        await dayRepo.clear(trx, id, days);
        await repo.resize(trx, id, days, days - 1);
        await repo.update(trx, id, { name: tour.name, durationDays: days - 1 });
        await reindex(trx, tour);
        return get(actorId, id, trx);
      }),
    saveDay: (actorId: number, id: number, dayNumber: number, input: DayInput) =>
      runInTx(actorId, async (trx) => {
        const tour = await editable(actorId, id, trx);
        if (dayNumber > tour.durationDays) throw new BusinessRuleError('Ngày nằm ngoài thời lượng tour.');
        await dayRepo.save(trx, id, dayNumber, input);
        await reindex(trx, tour);
        return get(actorId, id, trx);
      }),
  };
}
