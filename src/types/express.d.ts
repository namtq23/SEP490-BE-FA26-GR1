import type { AuthUser } from '../shared/auth-user.js';
import type { ValidatedInput } from '../shared/middlewares/validate.js';

declare global {
  namespace Express {
    interface Request {
      /** Người dùng đã xác thực (gắn bởi middleware authenticate). */
      user?: AuthUser;
      /** Kết quả parse zod của params/query/body (gắn bởi middleware validate). */
      validated?: ValidatedInput;
    }
  }
}

export {};
