import { AppError } from './app-error.js';

interface PgLikeError {
  code: string;
  message: string;
  constraint?: string;
  table?: string;
  column?: string;
}

export function isPgError(err: unknown): err is PgLikeError {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    typeof (err as { code: unknown }).code === 'string' &&
    /^[0-9A-Z]{5}$/.test((err as { code: string }).code) &&
    'severity' in err
  );
}

/**
 * Chuyển lỗi PostgreSQL thành AppError. Không lộ câu SQL; chỉ trả tên ràng buộc để debug.
 *  P0001 (RAISE EXCEPTION trong trigger/function) → 422 với thông điệp tiếng Việt của DB.
 *  Trả về undefined nếu là lỗi hệ thống (→ 500).
 */
export function mapPgError(err: PgLikeError): AppError | undefined {
  const details = err.constraint ? { constraint: err.constraint, table: err.table } : undefined;
  // BE-SUP-14: khoá ngoại phức hợp / CHECK supplier_category = gắn dịch vụ vào NCC sai loại → 422.
  if ((err.code === '23503' || err.code === '23514') && err.constraint?.includes('supplier_category'))
    return new AppError(
      422,
      'BUSINESS_RULE',
      'Dịch vụ phải thuộc nhà cung cấp đúng loại (lưu trú, vận chuyển, visa, ăn uống, cảnh điểm)',
      details,
    );
  switch (err.code) {
    case 'P0001':
      return new AppError(422, 'BUSINESS_RULE', err.message);
    case 'P0002':
      return new AppError(404, 'NOT_FOUND', 'Không tìm thấy dữ liệu');
    case '23505':
      return new AppError(409, 'UNIQUE_VIOLATION', 'Dữ liệu bị trùng (vi phạm ràng buộc duy nhất)', details);
    case '23503':
      return new AppError(
        409,
        'FOREIGN_KEY_VIOLATION',
        'Dữ liệu tham chiếu không tồn tại hoặc đang được sử dụng',
        details,
      );
    case '23514':
      return new AppError(422, 'CONSTRAINT_VIOLATION', 'Dữ liệu vi phạm ràng buộc kiểm tra (CHECK)', details);
    case '23502':
      return new AppError(422, 'CONSTRAINT_VIOLATION', 'Thiếu giá trị bắt buộc', {
        column: err.column,
        table: err.table,
      });
    default:
      // Lớp 22 = dữ liệu đầu vào sai định dạng/tràn số.
      if (err.code.startsWith('22'))
        return new AppError(400, 'INVALID_INPUT', 'Giá trị đầu vào không hợp lệ');
      return undefined;
  }
}
