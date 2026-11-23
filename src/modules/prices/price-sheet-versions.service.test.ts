import { describe, expect, it } from 'vitest';
import { toPriceSheetVersion } from './price-sheet-versions.service.js';

const row = {
  sheetId: 7,
  seasonId: 2,
  seasonName: 'Cao điểm 2027',
  version: 3,
  status: 'APPROVED' as const,
  effectiveFrom: '2027-01-01',
  effectiveTo: '2027-03-31',
  contractCode: 'HD-01',
  addendumNumber: 'PL-02',
  addendumVersion: 3,
  approvedBy: 5,
  approvedAt: new Date('2026-11-20T03:04:05Z'),
  firstName: 'Nguyễn',
  middleName: null,
  lastName: 'An',
  superseded: false,
};

describe('toPriceSheetVersion (UC-K03)', () => {
  it('builds the offer label, approver name and ISO approval time', () => {
    expect(toPriceSheetVersion(row)).toMatchObject({
      sheetId: 7,
      contractCode: 'HD-01',
      addendumLabel: 'PL-02 · v3',
      approvedByName: 'Nguyễn An',
      approvedAt: '2026-11-20T03:04:05.000Z',
      superseded: false,
    });
  });

  it('leaves contract-level sheets and unapproved drafts without label or approver', () => {
    expect(
      toPriceSheetVersion({
        ...row,
        status: 'DRAFT',
        addendumNumber: null,
        addendumVersion: null,
        approvedBy: null,
        approvedAt: null,
        firstName: null,
        lastName: null,
        superseded: true,
      } as never),
    ).toMatchObject({ addendumLabel: null, approvedByName: null, approvedAt: null, superseded: true });
  });
});
