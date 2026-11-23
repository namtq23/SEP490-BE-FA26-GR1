const units = new Map([
  ['PAX', 'PERSON'],
  ['KHACH', 'PERSON'],
  ['NGUOI', 'PERSON'],
  ['SUAT', 'MEAL'],
  ['VE', 'TICKET'],
  ['PHONG', 'ROOM'],
  ['BAN', 'TABLE'],
  ['XE', 'VEHICLE'],
  ['CHUYEN', 'TRIP'],
  ['DOAN', 'GROUP'],
]);

export function normalizeUnit(unit: string) {
  const key = unit
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/Đ/g, 'D');
  return units.get(key) ?? key;
}

export function tourQuoteUnitsMatch(requestedUnit: string, priceUnit: string, category: string | null) {
  const requested = normalizeUnit(requestedUnit);
  const source = normalizeUnit(priceUnit);
  if (requested === source) return true;

  // A counted meal/ticket is one guest only within its respective service category.
  const perPersonUnit = category === 'DINING' ? 'MEAL' : category === 'ATTRACTION' ? 'TICKET' : null;
  return (
    (requested === 'PERSON' && source === perPersonUnit) ||
    (source === 'PERSON' && requested === perPersonUnit)
  );
}
