import type { Executor } from '../../db/database.js';
import { BusinessRuleError } from '../../shared/errors/index.js';
import { tourResourcesRepository, type ResourceInput } from '../tours/tour-resources.repository.js';

const refs = [
  'roomTypeId',
  'vehicleRouteId',
  'vehicleTypeId',
  'visaServiceId',
  'menuPackageId',
  'ticketTypeId',
] as const;

/** Revalidate the chosen price at save time, including callers outside the UI. */
export async function quotationSource(
  db: Executor,
  quotationId: number,
  input: {
    dayNumber: number;
    serviceCategory?: string;
    servicePriceId?: number | null;
    resource?: ResourceInput;
  },
  current?: { serviceCategory: string | null },
) {
  const category = input.serviceCategory ?? input.resource?.category ?? current?.serviceCategory;
  const resource = input.resource
    ? await tourResourcesRepository.resolve(db, input.resource, category ?? null)
    : undefined;
  if (!input.servicePriceId) return { category, resource };
  const q = await db
    .selectFrom('quotation')
    .select(['startDate', 'marketSegmentId'])
    .where('id', '=', quotationId)
    .executeTakeFirstOrThrow();
  const price = await db
    .selectFrom('vPriceRepository as p')
    .leftJoin('marketSegment as ms', 'ms.id', 'p.marketSegmentId')
    .selectAll('p')
    .select('ms.disabled as segmentDisabled')
    .where('p.id', '=', input.servicePriceId)
    .executeTakeFirst();
  const date = new Date(`${q.startDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + input.dayNumber - 1);
  const day = date.toISOString().slice(0, 10);
  if (
    !price ||
    !price.isActive ||
    price.segmentDisabled ||
    (price.marketSegmentId !== null && price.marketSegmentId !== q.marketSegmentId) ||
    day < price.validFrom! ||
    day > price.validTo! ||
    (category && price.serviceCategory !== category)
  )
    throw new BusinessRuleError(
      'Giá không còn phù hợp với ngày sử dụng, phân khúc hoặc loại dịch vụ. Chọn lại giá.',
    );
  if (resource && refs.some((key) => resource[key] !== price[key]))
    throw new BusinessRuleError('Giá không thuộc dịch vụ/hạng phòng đã chọn. Chọn lại dịch vụ và giá.');
  return { category: category ?? price.serviceCategory, resource: price };
}
