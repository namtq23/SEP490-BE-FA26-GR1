import { z } from './zod.js';

export const IdParamSchema = z
  .object({
    id: z.coerce.number().int().positive().openapi({ example: 1, description: 'ID định danh' }),
  })
  .openapi('IdParam');

export const ErrorResponseSchema = z
  .object({
    statusCode: z.number().int().openapi({ example: 400 }),
    code: z.string().openapi({ example: 'VALIDATION_ERROR' }),
    message: z.string().openapi({ example: 'Dữ liệu không hợp lệ' }),
    details: z.unknown().optional(),
    requestId: z.string().optional().openapi({ example: 'req-123' }),
  })
  .openapi('ErrorResponse');

export const ServiceCategorySchema = z
  .enum(['ACCOMMODATION', 'TRANSPORT', 'VISA', 'DINING', 'ATTRACTION'])
  .openapi('ServiceCategory');

export const currencyCode = () =>
  z
    .string()
    .trim()
    .regex(/^[A-Z]{3}$/, 'Mã tiền tệ phải gồm 3 chữ cái in hoa (ISO 4217)')
    .openapi({ example: 'VND' });

export const isoDate = () =>
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày phải theo định dạng YYYY-MM-DD')
    .openapi({ format: 'date', example: '2026-12-01' });

export const money = () => z.number().min(0).openapi({ example: 100000 });

export const queryBoolean = () =>
  z
    .preprocess((val) => {
      if (typeof val === 'string') {
        if (val.toLowerCase() === 'true') return true;
        if (val.toLowerCase() === 'false') return false;
      }
      return val;
    }, z.boolean())
    .openapi({ type: 'boolean' });
