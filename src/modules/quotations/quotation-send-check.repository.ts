import { sql } from 'kysely';
import type { Executor } from '../../db/database.js';

/** Truy vấn riêng cho UC-Q03 "Kiểm tra trước khi gửi" (khớp nhánh tương ứng trong `validate_quotation`). */
export const quotationSendCheckRepository = {
  /** Dòng đang tính dùng nhà hàng mà đối tác không nhận vào ngày dùng (partner_service_restriction). */
  async restrictedRestaurantItemIds(db: Executor, quotationId: number): Promise<number[]> {
    const { rows } = await sql<{ id: number }>`
      select distinct qi.id
      from bbk_travel.v_active_quotation_items qi
      join bbk_travel.quotation q on q.id = qi.quotation_id
      join bbk_travel.service_price sp on sp.id = qi.service_price_id
      join bbk_travel.menu_package mp on mp.id = sp.menu_package_id
      join bbk_travel.partner_service_restriction r
        on r.restaurant_id = mp.restaurant_id and r.partner_agent_id = q.partner_agent_id
      left join bbk_travel.tour_item ti on ti.id = qi.tour_item_id
      left join bbk_travel.tour_day td on td.id = ti.tour_day_id
      where qi.quotation_id = ${quotationId}
        and (r.valid_from is null or q.start_date + coalesce(td.day_number - 1, 0) >= r.valid_from)
        and (r.valid_to is null or q.start_date + coalesce(td.day_number - 1, 0) <= r.valid_to)
    `.execute(db);
    return rows.map((r) => Number(r.id));
  },
};
