export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'INVALID_INPUT'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'UNIQUE_VIOLATION'
  | 'FOREIGN_KEY_VIOLATION'
  | 'BUSINESS_RULE'
  | 'CONSTRAINT_VIOLATION'
  | 'TOO_MANY_REQUESTS'
  | 'UPSTREAM_ERROR'
  | 'SERVICE_UNAVAILABLE'
  | 'INTERNAL_ERROR';

/** Lỗi có chủ đích: errorHandler trả về đúng statusCode/code/message. */
export class AppError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: ErrorCode,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class ValidationError extends AppError {
  constructor(message = 'Dữ liệu gửi lên không hợp lệ', details?: unknown) {
    super(400, 'VALIDATION_ERROR', message, details);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'Chưa đăng nhập hoặc phiên đăng nhập đã hết hạn') {
    super(401, 'UNAUTHORIZED', message);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = 'Bạn không có quyền thực hiện thao tác này', details?: unknown) {
    super(403, 'FORBIDDEN', message, details);
  }
}

export class NotFoundError extends AppError {
  constructor(entity: string, id?: number | string) {
    super(
      404,
      'NOT_FOUND',
      id === undefined ? `Không tìm thấy ${entity}` : `Không tìm thấy ${entity} #${id}`,
    );
  }
}

export class ConflictError extends AppError {
  constructor(message: string, details?: unknown) {
    super(409, 'CONFLICT', message, details);
  }
}

/** Vi phạm quy tắc nghiệp vụ phát hiện ở tầng service (DB cũng có thể ném P0001 → 422). */
export class BusinessRuleError extends AppError {
  constructor(message: string, details?: unknown) {
    super(422, 'BUSINESS_RULE', message, details);
  }
}

/** Dịch vụ ngoài (vd OpenAI) trả lỗi hoặc dữ liệu sai sau khi đã thử lại. */
export class UpstreamError extends AppError {
  constructor(message: string, details?: unknown) {
    super(502, 'UPSTREAM_ERROR', message, details);
  }
}

/** Chức năng đang tắt bằng cấu hình (vd AI_ENABLED=false). */
export class ServiceUnavailableError extends AppError {
  constructor(message: string) {
    super(503, 'SERVICE_UNAVAILABLE', message);
  }
}

/** Vượt hạn mức (vd ngân sách token AI trong ngày). */
export class TooManyRequestsError extends AppError {
  constructor(message: string) {
    super(429, 'TOO_MANY_REQUESTS', message);
  }
}
