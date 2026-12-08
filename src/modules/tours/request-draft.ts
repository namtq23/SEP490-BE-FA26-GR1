import { z } from '../../docs/zod.js';
import type { Executor } from '../../db/database.js';
import { BusinessRuleError } from '../../shared/errors/index.js';
import type { tourRequestsRepository } from '../tour-requests/tour-requests.repository.js';
import { requestDraftRepository as repo } from './request-draft.repository.js';
import { tourQuotationRepository } from './tour-quotation.repository.js';
import { cleanHotel } from '../ai/parse/parse-draft.js';
import { knownProvince } from '../ai/parse/known-places.js';
import { parseMenuItems } from '../dining/menu-items.js';
import { addTourDays } from './tour-quotation.service.js';
import { MEAL_CODES } from './tour-meals.js';
import type { DayInput } from './tours.schemas.js';

const daySchema = z.object({
  dayNumber: z.number().int().min(1).max(60),
  title: z
    .string()
    .trim()
    .catch('')
    .transform((value) => value.slice(0, 200)),
  province: z
    .string()
    .trim()
    .catch('')
    .transform((value) => value.slice(0, 100)),
  places: z.array(z.string()).catch([]),
  hotel: z
    .string()
    .trim()
    .catch('')
    .transform((value) => value.slice(0, 300)),
  hotelStars: z.number().int().min(1).max(5).catch(0),
  meals: z.array(z.enum(MEAL_CODES)).catch([]),
});
const itinerarySchema = z.object({
  itinerary: z.array(z.unknown()).catch([]),
  dietary: z.array(z.unknown()).catch([]),
});
type Request = Pick<
  NonNullable<Awaited<ReturnType<typeof tourRequestsRepository.get>>>,
  | 'extraction'
  | 'startDate'
  | 'endDate'
  | 'nights'
  | 'areaIds'
  | 'starTierId'
  | 'marketSegmentId'
  | 'guestCount'
  | 'guideCount'
  | 'requirements'
>;
type Area = Awaited<ReturnType<typeof repo.areas>>[number];
type Room = Awaited<ReturnType<typeof repo.rooms>>[number];
type Ticket = Awaited<ReturnType<typeof repo.tickets>>[number];
type Menu = Awaited<ReturnType<typeof repo.menus>>[number];
type Item = DayInput['items'][number];
const mealNames = { B: 'Bữa sáng', L: 'Bữa trưa', D: 'Bữa tối' };
const mealTypes = { B: 'BREAKFAST', L: 'LUNCH', D: 'DINNER' };

const draftNameKey = (name: string) =>
  name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/đ/g, 'd')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

function ancestry(id: number, areas: Map<number, Area>) {
  const ids = new Set<number>();
  let current: number | null = id;
  while (current !== null && !ids.has(current)) {
    ids.add(current);
    current = areas.get(current)?.parentId ?? null;
  }
  return ids;
}

function named<T extends Room | Ticket>(candidates: T[], name: string) {
  const match = draftNameKey(name);
  if (!match) return [];
  return candidates.filter((row) =>
    [row.name, row.nameEn, row.nameZh].some((v) => v && draftNameKey(v) === match),
  );
}

async function chooseResource<T extends Room | Ticket | Menu>(
  db: Executor,
  candidates: T[],
  category: 'ACCOMMODATION' | 'ATTRACTION' | 'DINING',
  date: string | null,
  segment: number | null,
) {
  if (candidates.length === 0 || new Set(candidates.map((row) => row.venueId)).size > 1) return undefined;
  // Với cùng một địa điểm, chỉ tự chọn khi có đúng một tài nguyên phù hợp.
  const priced =
    date && segment
      ? (
          await Promise.all(
            candidates.map(async (row) => {
              const prices = await tourQuotationRepository.eligiblePrices(
                db,
                {
                  serviceCategory: category,
                  roomTypeId: category === 'ACCOMMODATION' ? row.id : null,
                  ticketTypeId: category === 'ATTRACTION' ? row.id : null,
                  menuPackageId: category === 'DINING' ? row.id : null,
                  vehicleRouteId: null,
                  vehicleTypeId: null,
                  visaServiceId: null,
                },
                date,
                segment,
              );
              return prices.length > 0 ? row : undefined;
            }),
          )
        ).filter((row) => row !== undefined)
      : candidates;
  return priced.length === 1 ? priced[0] : undefined;
}

export async function buildRequestDraft(db: Executor, request: Request): Promise<DayInput[]> {
  const raw = itinerarySchema.safeParse(request.extraction);
  const source = new Map<number, z.infer<typeof daySchema>>();
  for (const value of (raw.data?.itinerary ?? []).slice(0, 60)) {
    const result = daySchema.safeParse(value);
    if (result.success && !source.has(result.data.dayNumber)) source.set(result.data.dayNumber, result.data);
  }
  const itineraryDays = Math.max(0, ...source.keys());
  const dateDays =
    request.startDate && request.endDate
      ? (Date.parse(request.endDate) - Date.parse(request.startDate)) / 86_400_000 + 1
      : 0;
  const nightDays = request.nights === null ? 0 : request.nights + 1;
  const duration = Math.max(1, dateDays || 0, nightDays, itineraryDays);
  if (duration > 60)
    throw new BusinessRuleError('Chương trình tối đa 60 ngày. Hãy kiểm tra thời lượng yêu cầu.');
  const durationConflict =
    new Set([dateDays, nightDays, itineraryDays].filter((days) => days > 0)).size > 1 ||
    dateDays < 0 ||
    (!!request.startDate && !!request.endDate && dateDays === 0);
  // Nếu thiếu ngày về, dùng số đêm đã xác nhận; nếu không có cả hai, suy theo lịch trình.
  const overnight = Math.max(0, (dateDays > 0 ? dateDays : nightDays || duration) - 1);
  const [areas, tier] = await Promise.all([
    repo.areas(db),
    request.starTierId ? repo.tier(db, request.starTierId) : undefined,
  ]);
  const areaById = new Map(areas.map((area) => [area.id, area]));
  const hierarchy = new Map(areas.map((area) => [area.id, ancestry(area.id, areaById)]));
  const contains = (parentId: number, childId: number) => hierarchy.get(childId)?.has(parentId) ?? false;
  const requestAreas = request.areaIds;
  const dayAreas = Array.from({ length: duration }, (_, index) => {
    const province = source.get(index + 1)?.province;
    const matchingAreas = (name: string) => areas.filter((a) => draftNameKey(a.name) === draftNameKey(name));
    const exact = province ? matchingAreas(province) : [];
    const mapped = province && !exact.length ? knownProvince(province) : undefined;
    const matches = mapped ? matchingAreas(mapped) : exact;
    const compatible = matches.filter(
      (area) =>
        !requestAreas.length || requestAreas.some((id) => contains(id, area.id) || contains(area.id, id)),
    );
    if (province && compatible.length !== 1) return { id: undefined, province };
    const matched = compatible[0]?.id;
    const fallback = requestAreas.length === 1 ? requestAreas[0] : undefined;
    return {
      id: matched && fallback && contains(matched, fallback) ? fallback : (matched ?? fallback),
      province: '',
    };
  });
  const catalogAreaIds = durationConflict
    ? []
    : areas
        .filter((area) => dayAreas.some(({ id }) => id !== undefined && contains(id, area.id)))
        .map((area) => area.id);
  const guests = request.guestCount + (request.guideCount ?? 0);
  const diningNotes = /\b(an chay|thuan chay|di ung|halal|khong an|hai san|nha hang|thuc don|kieng)\b/.test(
    draftNameKey(request.requirements ?? ''),
  );
  const canChooseMenu =
    !raw.data?.dietary.length &&
    !diningNotes &&
    guests > 0 &&
    !!request.startDate &&
    !!request.marketSegmentId;
  const [rooms, tickets, menus] = catalogAreaIds.length
    ? await Promise.all([
        repo.rooms(db, catalogAreaIds),
        repo.tickets(db, catalogAreaIds),
        canChooseMenu ? repo.menus(db, catalogAreaIds) : [],
      ])
    : [[], [], []];

  const days: DayInput[] = [];
  for (const [index, area] of dayAreas.entries()) {
    const day = source.get(index + 1);
    const nights = index < overnight ? 1 : 0;
    const date = request.startDate ? addTourDays(request.startDate, index) : null;
    const items: Item[] = [];
    const notes: string[] = [];
    const local = <T extends Room | Ticket | Menu>(rows: T[]) =>
      rows.filter(
        (row) =>
          area.id !== undefined &&
          row.administrativeAreaId !== null &&
          contains(area.id, row.administrativeAreaId),
      );
    if (durationConflict && index === 0)
      notes.push('Cần rà soát: số ngày trong lịch trình, ngày đi/về hoặc số đêm của yêu cầu chưa khớp.');
    if (area.province) notes.push(`Cần xác nhận khu vực trong lịch trình khách gửi: ${area.province}.`);
    else if (!area.id) notes.push('Cần chọn khu vực cho ngày này.');
    if (!day) notes.push('Cần bổ sung nội dung ngày từ yêu cầu khách.');
    const places = [
      ...new Map(
        (day?.places ?? []).slice(0, 10).map((place) => {
          const value = place.trim().slice(0, 120);
          return [draftNameKey(value), value] as const;
        }),
      ).values(),
    ].filter(Boolean);
    if (places.length) notes.push(`Điểm khách gửi: ${places.join(' · ')}`);
    const hotel = cleanHotel(day?.hotel);
    for (const place of places) {
      const key = draftNameKey(place);
      if (
        key === draftNameKey(hotel ?? '') ||
        /^(khach san|hotel)(?: \d(?: sao| star)?)?$/.test(key) ||
        (area.id !== undefined &&
          knownProvince(place) &&
          !named(local(tickets), place).length &&
          /^(phu quoc|hoi an|da lat|nha trang|sa pa|sapa)$/.test(key)) ||
        areas.some((entry) => draftNameKey(entry.name) === key)
      )
        continue;
      const ticket = await chooseResource(
        db,
        named(local(tickets), place),
        'ATTRACTION',
        date,
        request.marketSegmentId,
      );
      items.push({
        description: ticket ? `${ticket.name} · ${ticket.option}` : place,
        serviceCategory: 'ATTRACTION',
        quantity: null,
        unit: 'PAX',
        ...(ticket && { resource: { category: 'ATTRACTION', id: ticket.id } }),
      });
    }
    if (day?.meals.length)
      notes.push(
        `Bữa khách yêu cầu: ${MEAL_CODES.filter((meal) => day.meals.includes(meal))
          .map((meal) => mealNames[meal])
          .join(' · ')}`,
      );
    for (const meal of MEAL_CODES.filter((value) => day?.meals.includes(value))) {
      if (meal === 'B' && index > 0 && days[index - 1]?.nights) {
        notes.push(
          'Cần kiểm tra bữa sáng với phòng đêm trước. Nếu giá phòng đã bao gồm, đánh dấu bữa sáng ở dòng lưu trú đêm trước. Nếu chưa bao gồm, thêm bữa sáng cho ngày này.',
        );
        continue;
      }
      const compatibleMenus = local(menus).filter((menu) => {
        if (menu.mealType !== mealTypes[meal] || guests < (menu.minimumGuests ?? 0)) return false;
        const portions = parseMenuItems(menu.menuItems);
        return guests >= (portions?.minPax ?? 0) && guests <= (portions?.maxPax ?? Infinity);
      });
      const menu = await chooseResource(db, compatibleMenus, 'DINING', date, request.marketSegmentId);
      items.push({
        description: menu ? `${mealNames[meal]} · ${menu.name} · ${menu.option}` : mealNames[meal],
        serviceCategory: 'DINING',
        quantity: null,
        unit: 'PAX',
        meals: [meal],
        ...(menu && { resource: { category: 'DINING', id: menu.id } }),
      });
    }
    if (nights) {
      const stars = day?.hotelStars || tier?.stars;
      const tierConflict = !!day?.hotelStars && !!tier && day.hotelStars !== tier.stars;
      const available = local(rooms).filter(
        (room) =>
          !tierConflict &&
          (!stars || room.starRating === stars) &&
          (!tier || room.equivalentTier === tier.equivalentTier),
      );
      const genericHotel =
        !hotel ||
        /^(khach san|hotel)(?: \d(?: sao| star)?)?$/.test(draftNameKey(hotel)) ||
        /^(?:富[国國][岛島])?(?:海[岛島])?[一二三四五1-5]星[级級]?(?:酒店|飯店|饭店)$/.test(hotel);
      const eligible = genericHotel ? (stars ? available : []) : named(available, hotel);
      const room = await chooseResource(db, eligible, 'ACCOMMODATION', date, request.marketSegmentId);
      if (tierConflict)
        notes.push('Cần xác nhận hạng khách sạn: yêu cầu chung và lịch trình ngày này khác nhau.');
      items.push({
        description: room
          ? `${room.name} · ${room.option}`
          : hotel || (stars ? `Khách sạn ${stars} sao` : 'Khách sạn nghỉ đêm'),
        serviceCategory: 'ACCOMMODATION',
        quantity: null,
        unit: 'ROOM',
        ...(room && { resource: { category: 'ACCOMMODATION', id: room.id } }),
      });
    } else if (hotel) {
      notes.push(`Khách sạn được nhắc đến: ${hotel}. Xác nhận nếu khách cần thêm đêm.`);
    }
    days.push({
      title: day?.title || `Ngày ${index + 1}`,
      description: notes.join('\n') || day?.title || 'Cần bổ sung nội dung ngày.',
      administrativeAreaIds: area.id ? [area.id] : [],
      nights,
      items,
    });
  }
  return days;
}
