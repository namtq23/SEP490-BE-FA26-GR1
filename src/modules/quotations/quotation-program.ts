/** Documented QG-<templateId>-<nonce> code keeps provenance without a schema migration. */
export function programSourceId(code?: string): number | null {
  const match = /^QG-(\d+)-/.exec(code ?? '');
  return match ? Number(match[1]) : null;
}
export function invalidPriceIds(
  startDate: string,
  rows: {
    id: number;
    dayNumber: number | null;
    validFrom: string | null;
    validTo: string | null;
    priceMatchesContext?: boolean;
  }[],
) {
  return rows
    .filter((row) => {
      if (row.priceMatchesContext === false) return true;
      if (!row.validFrom && !row.validTo) return false;
      const date = new Date(`${startDate}T00:00:00Z`);
      date.setUTCDate(date.getUTCDate() + (row.dayNumber ?? 1) - 1);
      const day = date.toISOString().slice(0, 10);
      return (row.validFrom && day < row.validFrom) || (row.validTo && day > row.validTo);
    })
    .map((row) => row.id);
}
