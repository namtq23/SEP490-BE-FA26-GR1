import { z } from '../../docs/zod.js';

export const SPECIAL_REQUESTS = ['VEGETARIAN', 'ALLERGY', 'MEDICAL', 'WHEELCHAIR', 'SINGLE_ROOM', 'OTHER'] as const;

const isoDate = z.iso.date().nullable().default(null);
const optionalId = z.number().int().positive().nullable().default(null);

/** Một khách của đoàn (UC-D02). Hộ chiếu chỉ lưu thông tin cơ bản; không ảnh, không hồ sơ e-visa. */
export const GuestInputSchema = z
  .object({
    fullName: z.string().trim().min(1, 'Nhập họ tên như trên hộ chiếu').max(200),
    gender: z.enum(['M', 'F', 'X']).nullable().default(null),
    dateOfBirth: isoDate,
    nationalityCountryId: optionalId,
    passportNumber: z
      .string()
      .trim()
      .toUpperCase()
      .max(50)
      .nullable()
      .default(null)
      .transform((v) => (v === '' ? null : v)),
    passportIssuedOn: isoDate,
    passportExpiresOn: isoDate,
    /** Loại visa khách chọn; null = không làm visa qua BBK. */
    visaTypeId: optionalId,
    specialRequests: z.array(z.enum(SPECIAL_REQUESTS)).max(SPECIAL_REQUESTS.length).default([]),
    specialNote: z
      .string()
      .trim()
      .max(1000)
      .nullable()
      .default(null)
      .transform((v) => (v === '' ? null : v)),
  })
  .refine(
    (g) => !g.passportIssuedOn || !g.passportExpiresOn || g.passportExpiresOn > g.passportIssuedOn,
    { path: ['passportExpiresOn'], message: 'Ngày hết hạn hộ chiếu phải sau ngày cấp' },
  )
  .refine((g) => !g.dateOfBirth || !g.passportIssuedOn || g.passportIssuedOn >= g.dateOfBirth, {
    path: ['passportIssuedOn'],
    message: 'Ngày cấp hộ chiếu không được trước ngày sinh',
  })
  .openapi('GuestInput');
export type GuestInput = z.output<typeof GuestInputSchema>;

export const ImportGuestsBodySchema = z
  .object({ guests: z.array(GuestInputSchema).min(1).max(500) })
  .openapi('ImportGuestsBody');

export const GuestParamsSchema = z.object({
  id: z.coerce.number().int().positive(),
  guestId: z.coerce.number().int().positive(),
});

export const GuestSchema = z
  .object({
    id: z.number().int(),
    fullName: z.string(),
    gender: z.enum(['M', 'F', 'X']).nullable(),
    dateOfBirth: z.string().nullable(),
    nationalityCountryId: z.number().int().nullable(),
    nationalityName: z.string().nullable(),
    /** Đầy đủ với Sale phụ trách và nhân viên visa; người khác thấy dạng che (vd "••••4567"). */
    passportNumber: z.string().nullable(),
    passportMasked: z.boolean(),
    passportIssuedOn: z.string().nullable(),
    passportExpiresOn: z.string().nullable(),
    /** Hộ chiếu hết hạn trước ngày về hoặc còn dưới 6 tháng tính từ ngày đi. */
    passportWarning: z.string().nullable(),
    visaTypeId: z.number().int().nullable(),
    visaTypeName: z.string().nullable(),
    visaServiceId: z.number().int().nullable(),
    visaServiceName: z.string().nullable(),
    visaSupplierName: z.string().nullable(),
    specialRequests: z.array(z.string()),
    specialNote: z.string().nullable(),
  })
  .openapi('QuotationGuest');
export type GuestDto = z.output<typeof GuestSchema>;

export const GuestListSchema = z
  .object({
    /** Đầu báo giá: nhân viên visa không có quyền xem báo giá vẫn biết đoàn nào. */
    quotation: z.object({
      id: z.number().int(),
      quotationNumber: z.string(),
      versionNumber: z.number().int(),
      status: z.string(),
      fulfilmentStage: z.string().nullable(),
      startDate: z.string(),
      endDate: z.string(),
      tourName: z.string().nullable(),
      partnerName: z.string().nullable(),
    }),
    guests: z.array(GuestSchema),
    summary: z.object({
      count: z.number().int(),
      expected: z.number().int(),
      specialRequests: z.record(z.string(), z.number().int()),
      visaGuests: z.number().int(),
      visaPending: z.number().int(),
      byVisaType: z.array(z.object({ visaTypeId: z.number().int(), name: z.string(), count: z.number().int() })),
    }),
    /** Người gọi được sửa danh sách đoàn / được chọn dịch vụ visa (để FE ẩn nút). */
    canEditRoster: z.boolean(),
    canEditVisa: z.boolean(),
  })
  .openapi('QuotationGuestList');
export type GuestListDto = z.output<typeof GuestListSchema>;

export const VisaTypeOptionSchema = z.object({ id: z.number().int(), code: z.string(), name: z.string() });

export const VisaServiceOptionSchema = z
  .object({
    id: z.number().int(),
    name: z.string(),
    supplierId: z.number().int(),
    supplierName: z.string(),
    countryName: z.string().nullable(),
    processingDays: z.number().int().nullable(),
    netPrice: z.number().nullable(),
    currencyCode: z.string().nullable(),
    /** Số ngày xử lý vượt số ngày còn lại tới ngày đi. */
    late: z.boolean(),
  })
  .openapi('VisaServiceOption');

export const VisaServicesQuerySchema = z.object({
  visaTypeId: z.coerce.number().int().positive(),
  countryId: z.coerce.number().int().positive().optional(),
});

export const SetVisaServiceBodySchema = z
  .object({ visaServiceId: z.number().int().positive().nullable() })
  .openapi('SetGuestVisaServiceBody');

/** "Áp cho cả đoàn": mọi khách cùng loại visa (và cùng quốc tịch nếu dịch vụ chỉ dành cho một quốc tịch). */
export const ApplyVisaServiceBodySchema = z
  .object({ visaTypeId: z.number().int().positive(), visaServiceId: z.number().int().positive() })
  .openapi('ApplyVisaServiceBody');

export const VisaQueueItemSchema = z.object({
  id: z.number().int(),
  quotationNumber: z.string(),
  versionNumber: z.number().int(),
  startDate: z.string(),
  tourName: z.string().nullable(),
  partnerName: z.string().nullable(),
  visaGuests: z.number().int(),
  visaPending: z.number().int(),
});
