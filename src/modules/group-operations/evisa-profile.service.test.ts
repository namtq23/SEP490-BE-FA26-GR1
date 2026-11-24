import { describe, it, expect, vi, afterEach } from 'vitest';
import type { Executor } from '../../db/database.js';
import { EvisaProfile } from './evisa-profile.schemas.js';
import { evisaMissingFields, validateEvisaDocuments } from './evisa-profile.service.js';
import { intakeRepository } from './group-intake.repository.js';
const complete = {
  surname: 'LI',
  givenNames: 'WEI',
  dateOfBirth: '1990-05-12',
  sex: 'M',
  birthPlace: 'Beijing',
  passportType: 'Ordinary',
  passportNumber: 'DEMO-P001',
  passportIssuedOn: '2022-01-01',
  passportExpiresOn: '2032-01-01',
  passportIssuingAuthority: 'Demo authority',
  registrationEmail: 'visa-demo@example.invalid',
  permanentAddress: 'Demo address, China',
  visaEntryType: 'SINGLE',
  visaValidFrom: '2026-12-01',
  visaValidUntil: '2026-12-31',
  entryDate: '2026-12-10',
  exitDate: '2026-12-12',
  purposeOfEntry: 'Tourism',
  entryCheckpoint: 'Noi Bai',
  exitCheckpoint: 'Noi Bai',
  temporaryAddress: 'Demo hotel, Hanoi',
  temporaryProvince: 'Hà Nội',
  portraitDocumentId: 1,
  passportDocumentId: 2,
  verification: 'CHECKED',
};
afterEach(() => vi.restoreAllMocks());
describe('Evisa preparation profile', () => {
  it('preserves optional tour needs and defaults old profiles without requiring tour fields for visa readiness', () => {
    const p = EvisaProfile.parse({
      ...complete,
      foodAllergies: 'Đậu phộng',
      mealPreference: 'Ăn chay',
      roomPreference: 'Twin',
      arrivalFlight: 'DEMO123',
      mobilityNeeds: 'Hỗ trợ cầu thang',
    });
    expect(p).toMatchObject({
      foodAllergies: 'Đậu phộng',
      mealPreference: 'Ăn chay',
      roomPreference: 'Twin',
      arrivalFlight: 'DEMO123',
    });
    expect(EvisaProfile.parse({}).tourNotes).toBe('');
    expect(evisaMissingFields({ fullName: 'LI WEI', nationality: 'CHN', profile: complete })).toEqual([]);
  });
  it('allows incomplete saved records and reports missing preparation fields', () => {
    expect(EvisaProfile.parse({})).toMatchObject({ portraitDocumentId: null, registrationEmail: '' });
    expect(evisaMissingFields({ fullName: 'LI WEI', nationality: 'CHN', profile: {} })).toContain(
      'Ảnh chân dung',
    );
    expect(evisaMissingFields({ fullName: 'LI WEI', nationality: 'CHN', profile: complete })).toEqual([]);
  });
  it('rejects inconsistent dates, invalid email and the same photo for both slots', () => {
    for (const change of [
      { passportExpiresOn: '2021-01-01' },
      { visaValidUntil: '2026-11-01' },
      { exitDate: '2026-12-09' },
      { registrationEmail: 'invalid' },
      { passportDocumentId: 1 },
    ])
      expect(EvisaProfile.safeParse({ ...complete, ...change }).success).toBe(false);
  });
  it('requires JPEG preparation images from the same group and excludes results', async () => {
    const doc = {
      id: 1,
      name: 'DEMO.jpg',
      mimeType: 'image/jpeg',
      size: 100,
      kind: 'SUPPLEMENT',
      uploadedBy: 1,
      createdAt: new Date(),
    };
    const spy = vi.spyOn(intakeRepository, 'documents').mockResolvedValue([doc, { ...doc, id: 2 }]);
    await expect(
      validateEvisaDocuments({} as Executor, 7, EvisaProfile.parse(complete)),
    ).resolves.toBeUndefined();
    expect(spy).toHaveBeenCalledWith(expect.anything(), 7);
    spy.mockResolvedValue([doc]);
    await expect(validateEvisaDocuments({} as Executor, 7, EvisaProfile.parse(complete))).rejects.toThrow(
      'đúng đoàn',
    );
    spy.mockResolvedValue([doc, { ...doc, id: 2, kind: 'RESULT' }]);
    await expect(validateEvisaDocuments({} as Executor, 7, EvisaProfile.parse(complete))).rejects.toThrow();
    spy.mockResolvedValue([doc, { ...doc, id: 2, size: 2097152 }]);
    await expect(validateEvisaDocuments({} as Executor, 7, EvisaProfile.parse(complete))).rejects.toThrow();
  });
});
