export interface TrackedItem {
  serviceCategory: string | null;
  roomTypeId: number | null;
  menuPackageId: number | null;
  ticketTypeId: number | null;
  vehicleRouteId: number | null;
}
export interface TrackedDay {
  dayNumber: number;
  items: TrackedItem[];
}
export interface TrackedChange {
  day: number;
  change: 'ADDED' | 'REMOVED' | 'REPLACED';
  type: string;
  fromId: number | null;
  toId: number | null;
}
const idOf = (i: TrackedItem) => i.roomTypeId ?? i.menuPackageId ?? i.ticketTypeId ?? i.vehicleRouteId;
const targetType = (category: string) =>
  ({
    ACCOMMODATION: 'ROOM_TYPE',
    DINING: 'MENU_PACKAGE',
    ATTRACTION: 'TICKET_TYPE',
    TRANSPORT: 'VEHICLE_ROUTE',
  })[category] ?? category;
export function draftTrackingWindow(appliedAt: Date | string, now: Date = new Date()) {
  const age = now.getTime() - new Date(appliedAt).getTime();
  return age >= 0 && age <= 14 * 86400000;
}
/** Compare a multiset, so reordering a day does not falsely label services as replaced. */
export function draftChanges(before: TrackedDay[], after: TrackedDay[]): TrackedChange[] {
  const changes: TrackedChange[] = [];
  for (const day of new Set([...before, ...after].map((d) => d.dayNumber))) {
    for (const kind of ['ACCOMMODATION', 'DINING', 'ATTRACTION', 'TRANSPORT']) {
      const old =
        before
          .find((d) => d.dayNumber === day)
          ?.items.filter((i) => i.serviceCategory === kind)
          .map(idOf)
          .filter((i) => i !== null) ?? [];
      const next =
        after
          .find((d) => d.dayNumber === day)
          ?.items.filter((i) => i.serviceCategory === kind)
          .map(idOf)
          .filter((i) => i !== null) ?? [];
      for (let n = old.length - 1; n >= 0; n--) {
        const index = next.indexOf(old[n]!);
        if (index >= 0) {
          next.splice(index, 1);
          old.splice(n, 1);
        }
      }
      const count = Math.max(old.length, next.length);
      for (let n = 0; n < count; n++)
        changes.push({
          day,
          change: old[n] !== undefined ? (next[n] !== undefined ? 'REPLACED' : 'REMOVED') : 'ADDED',
          type: targetType(kind),
          fromId: old[n] ?? null,
          toId: next[n] ?? null,
        });
    }
  }
  return changes;
}
