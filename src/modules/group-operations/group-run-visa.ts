import { BusinessRuleError } from '../../shared/errors/index.js';

interface RunGuest {
  fullName: string;
  needsVisa: boolean;
  visaStatus: string;
}

/**
 * Đoàn chỉ được bắt đầu chạy khi mọi khách cần visa đã được bàn giao visa (DELIVERED). Khách chưa đưa vào phiếu visa
 * vẫn ở MISSING nên cũng chặn. Áp cho thao tác tay của Seller; tự chuyển theo ngày đi (DB) ghi nhận thực tế, không chặn.
 */
export function assertVisaReadyToRun(guests: RunGuest[]) {
  const pending = guests.filter((g) => g.needsVisa && g.visaStatus !== 'DELIVERED');
  if (!pending.length) return;
  const names = pending
    .slice(0, 3)
    .map((g) => g.fullName)
    .join(', ');
  const more = pending.length > 3 ? ` và ${pending.length - 3} khách khác` : '';
  throw new BusinessRuleError(
    `Chưa thể chạy tour: còn ${pending.length} khách cần visa chưa được bàn giao visa (${names}${more}). Hoàn tất phiếu visa trước.`,
  );
}
