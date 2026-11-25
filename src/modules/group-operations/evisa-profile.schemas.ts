import { z } from '../../docs/zod.js';
import { evisaFormatRules, type Check } from './evisa-rules.js';
const short = z.string().trim().max(250).default('');
const long = z.string().trim().max(2000).default('');
const date = z.union([z.iso.date(), z.literal('')]).default('');
const EvisaProfileFields = z.object({
  dateOfBirth: date,
  sex: z.enum(['', 'M', 'F', 'X']).default(''),
  surname: short,
  givenNames: short,
  otherNames: short,
  birthPlace: short,
  previousNationality: short,
  religion: short,
  nationalIdNumber: short,
  passportNumber: z.string().trim().max(100).default(''),
  passportType: short,
  passportIssuedOn: date,
  passportExpiresOn: date,
  passportIssuingAuthority: short,
  registrationEmail: z.union([z.email(), z.literal('')]).default(''),
  contactPhone: short,
  permanentAddress: long,
  contactAddress: long,
  emergencyName: short,
  emergencyPhone: short,
  emergencyRelationship: short,
  emergencyAddress: long,
  occupation: short,
  employerName: short,
  position: short,
  employerAddress: long,
  employerPhone: short,
  visaEntryType: z.enum(['', 'SINGLE', 'MULTIPLE']).default(''),
  visaValidFrom: date,
  visaValidUntil: date,
  entryDate: date,
  exitDate: date,
  purposeOfEntry: short,
  entryCheckpoint: short,
  exitCheckpoint: short,
  temporaryAddress: long,
  temporaryProvince: short,
  vietnamPhone: short,
  hostName: short,
  hostAddress: long,
  hostPhone: short,
  intendedExpenseUsd: z
    .string()
    .trim()
    .max(20)
    .regex(/^(?:\d{1,12}(?:\.\d{1,2})?)?$/, 'Chi phí phải là số không âm, tối đa 2 số lẻ')
    .default(''),
  expensePayer: short,
  insurance: z.enum(['', 'YES', 'NO']).default(''),
  insuranceNote: long,
  accompanyingChildrenNote: long,
  additionalDeclarations: long,
  preferredLanguage: short,
  arrivalFlight: short,
  arrivalTime: short,
  departureFlight: short,
  departureTime: short,
  pickupPoint: long,
  roomPreference: short,
  roomingWith: short,
  mealPreference: short,
  foodAllergies: long,
  mobilityNeeds: long,
  careNotes: long,
  accompanyingGuest: short,
  tourNotes: long,
  portraitDocumentId: z.number().int().positive().nullable().default(null),
  passportDocumentId: z.number().int().positive().nullable().default(null),
  verification: z.enum(['', 'CHECKED']).default(''),
});
type ProfileFields = z.infer<typeof EvisaProfileFields>;
/** Luật đã có từ trước — áp cho cả hồ sơ đã lưu. */
function savedRules(v: ProfileFields, check: Check) {
  check(
    !!v.passportIssuedOn && !!v.passportExpiresOn && v.passportExpiresOn <= v.passportIssuedOn,
    'passportExpiresOn',
    'Ngày hết hạn hộ chiếu phải sau ngày cấp',
  );
  check(
    !!v.dateOfBirth && v.dateOfBirth > new Date().toISOString().slice(0, 10),
    'dateOfBirth',
    'Ngày sinh không được ở tương lai',
  );
  check(
    !!v.dateOfBirth && !!v.passportIssuedOn && v.passportIssuedOn < v.dateOfBirth,
    'passportIssuedOn',
    'Ngày cấp hộ chiếu không được trước ngày sinh',
  );
  check(
    !!v.visaValidFrom && !!v.visaValidUntil && v.visaValidUntil < v.visaValidFrom,
    'visaValidUntil',
    'Ngày hết hiệu lực visa phải từ ngày bắt đầu trở đi',
  );
  check(
    !!v.entryDate && !!v.exitDate && v.exitDate < v.entryDate,
    'exitDate',
    'Ngày xuất cảnh không được trước ngày nhập cảnh',
  );
  check(
    !!v.entryDate && !!v.visaValidFrom && v.entryDate < v.visaValidFrom,
    'entryDate',
    'Ngày nhập cảnh phải nằm trong hiệu lực visa đề nghị',
  );
  check(
    !!v.exitDate && !!v.visaValidUntil && v.exitDate > v.visaValidUntil,
    'exitDate',
    'Ngày xuất cảnh phải nằm trong hiệu lực visa đề nghị',
  );
  check(
    !!v.exitDate && !!v.passportExpiresOn && v.exitDate > v.passportExpiresOn,
    'passportExpiresOn',
    'Hộ chiếu hết hạn trước ngày xuất cảnh dự kiến',
  );
  check(
    !!v.portraitDocumentId && v.portraitDocumentId === v.passportDocumentId,
    'passportDocumentId',
    'Chọn hai tệp riêng cho chân dung và trang hộ chiếu',
  );
}
const checker =
  (ctx: z.RefinementCtx): Check =>
  (invalid, path, message) => {
    if (invalid) ctx.addIssue({ code: 'custom', path: [path], message });
  };
/** Hồ sơ đã lưu: chỉ luật cũ — đọc lại / so sánh hồ sơ cũ không vỡ khi luật ghi mới siết hơn. */
export const EvisaProfileRecord = EvisaProfileFields.superRefine((v, ctx) => savedRules(v, checker(ctx)));
/** Hồ sơ ghi mới: luật cũ + luật định dạng (`evisa-rules.ts`, khớp FE `evisa-schema.ts`). */
export const EvisaProfile = EvisaProfileFields.superRefine((v, ctx) => {
  const check = checker(ctx);
  savedRules(v, check);
  evisaFormatRules(v, check);
});
export type EvisaProfileData = z.infer<typeof EvisaProfile>;
export const emptyEvisaProfile = EvisaProfile.parse({});
