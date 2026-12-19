export type PlanKind = 'ACCOMMODATION' | 'DINING' | 'ATTRACTION' | 'TRANSPORT';
export type Meal = 'B' | 'L' | 'D';
export type PlanSource =
  'REQUEST' | 'CUSTOMER' | 'TEMPLATE' | 'DIETARY' | 'MARKET_RISK' | 'MARKET_STRENGTH' | 'PRICE';
export interface PlanCandidate {
  ref: string;
  kind: PlanKind;
  id: number;
  targetId: number;
  name: string;
  aliases: string[];
  areaId: number | null;
  stars: number | null;
  tags: string[];
  suggestedTags: string[];
  validDays: number[];
  prefScore: number;
  popularity: number;
  hours: number | null;
  origin: string | null;
  destination: string | null;
  vehicleTypeId: number | null;
  minimumGuests: number | null;
  /** Loại món của nhà hàng (variety §9.4: không 3 bữa liền cùng loại). */
  cuisine?: string | null;
}
export interface PlanItem {
  kind: PlanKind;
  name: string;
  ref: string;
  meals: Meal[];
  note: string;
  source: PlanSource;
  roomTypeId?: number;
  hotelId?: number;
  menuPackageId?: number;
  restaurantId?: number;
  ticketTypeId?: number;
  attractionId?: number;
  vehicleRouteId?: number;
  vehicleTypeId?: number | null;
}
export interface PlanDay {
  dayNumber: number;
  title: string;
  area: { id: number; name: string };
  overnightArea: { id: number; name: string } | null;
  items: PlanItem[];
  description: string;
  why: { text: string; feedbackIds: number[] }[];
}
export interface ItineraryPlan {
  title: string;
  days: PlanDay[];
  assumptions: string[];
  openQuestions: string[];
}
export interface PlanIssue {
  code: string;
  day?: number;
  ref?: string;
  message: string;
}
export interface PlanRules {
  durationDays: number;
  noShopping: boolean;
  dietary: string[];
  maxDriveHours: number;
  maxAttractions: number;
  guests: number;
  musts: { day: number; targetId: number; name: string }[];
  /** FROM_CUSTOMER: bữa trưa/tối khách xin theo ngày (bữa sáng tính vào khách sạn đêm trước). */
  meals?: { day: number; meals: Meal[] }[];
  expectedAreas: { day: number; areaId: number; overnightAreaId: number | null }[];
  /** Request areas for customerMatch outside FROM_CUSTOMER (§9.4: Jaccard with the request). */
  requestAreaIds?: number[];
  mode?: 'FROM_CUSTOMER' | 'FROM_TEMPLATE' | 'COMPOSE';
  /** Market has a STRONG negative PACE stat → pace thresholds drop by 1 (§9.4). */
  paceSensitive?: boolean;
}
export interface PlanOperation {
  opId: string;
  op: 'SWAP_RESOURCE' | 'REPLACE_ATTRACTION' | 'SET_MEALS' | 'SET_NOTE' | 'ADD_DAY' | 'REMOVE_DAY';
  day: number;
  from: { type: string; id: number } | null;
  to: { type: string; id: number; name: string } | null;
  source: PlanSource;
  reason: string;
  feedbackIds: number[];
  preselected: boolean;
  /** Snapshot positions are server-owned, never accepted from an API body. */
  itemIndex?: number;
  item?: PlanItem;
  daySnapshot?: PlanDay;
  afterDay?: number;
}
export const resourceId = (i: PlanItem) =>
  i.roomTypeId ?? i.menuPackageId ?? i.ticketTypeId ?? i.vehicleRouteId;
export const nameKey = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/đ/g, 'd')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
