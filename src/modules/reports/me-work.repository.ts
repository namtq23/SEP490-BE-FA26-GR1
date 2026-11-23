import { sql } from 'kysely';
import type { Executor } from '../../db/database.js';
import type { MeWorkQuery, WorkQuotationRow } from './me-work.schemas.js';

export interface WorkSnapshot {
  draftRows: WorkQuotationRow[];
  waitingRows: WorkQuotationRow[];
  departures: WorkQuotationRow[];
  draftTotal: number;
  waitingTotal: number;
  monthlyQuotationCount: number;
  draftCandidates: WorkQuotationRow[];
  reminders: { expiredOffers: number; expiringOffers: number; overdueDrafts: number; departingSoon: number };
}

export const meWorkRepository = {
  // One SQL statement: rows, counts and applied departures share the same DB snapshot.
  async snapshot(db: Executor, ownerId: number, query: MeWorkQuery, asOf: string) {
    const result = await sql<WorkSnapshot>`
      with live as (
        select q.id, q.quotation_number, q.version_number, q.status,
          p.name as partner_name, t.name as tour_name, q.start_date,
          q.paying_guest_count, q.foc_guest_count, q.currency_code, q.price_per_person,
          q.created_at, q.sent_at, q.valid_until,
          applied.id as applied_version_id, applied.version_number as applied_version_number
        from quotation q
        join partner_agent p on p.id = q.partner_agent_id
        join tour t on t.id = q.tour_id
        left join quotation_application a on a.quotation_number = q.quotation_number
        left join quotation applied on applied.quotation_number = a.quotation_number
          and applied.version_number = a.version_number and applied.status = 'CONFIRMED'
          and applied.deleted_at is null and applied.archived_at is null
          and applied.created_by = ${ownerId}
        where q.created_by = ${ownerId} and q.deleted_at is null
          and q.archived_at is null and q.status <> 'ARCHIVED'
      ), latest as (
        select distinct on (quotation_number) * from live
        order by quotation_number, version_number desc
      ), issued as (
        -- A new draft does not close the last sent offer; a later confirmation/cancellation does.
        select distinct on (quotation_number) * from live
        where status not in ('DRAFT', 'READY')
        order by quotation_number, version_number desc
      ), drafts as (
        select * from latest where status in ('DRAFT', 'READY') and sent_at is null
      ), waiting as (
        select * from issued where status = 'SENT'
      ), draft_page as (
        select * from drafts order by start_date, created_at, id
        limit ${query.pageSize} offset ${(query.draftPage - 1) * query.pageSize}
      ), waiting_page as (
        select * from waiting order by valid_until, sent_at nulls last, id
        limit ${query.pageSize} offset ${(query.waitingPage - 1) * query.pageSize}
      ), departures as (
        select * from live where id = applied_version_id and status = 'CONFIRMED'
          and start_date between ${asOf}::date and ${asOf}::date + 30
        order by start_date, id
      ), families as (
        select quotation_number, min(created_at) as first_created
        from quotation where created_by = ${ownerId} and deleted_at is null
        group by quotation_number
      )
      select
        coalesce((select jsonb_agg(d order by start_date, created_at, id) from draft_page d), '[]'::jsonb) as draft_rows,
        coalesce((select jsonb_agg(w order by valid_until, sent_at nulls last, id) from waiting_page w), '[]'::jsonb) as waiting_rows,
        coalesce((select jsonb_agg(d order by start_date, id) from departures d), '[]'::jsonb) as departures,
        (select count(*)::int from drafts) as draft_total,
        (select count(*)::int from waiting) as waiting_total,
        coalesce((select jsonb_agg(d order by start_date, id) from drafts d), '[]'::jsonb) as draft_candidates,
        jsonb_build_object(
          'expired_offers', (select count(*) from waiting where valid_until < ${asOf}::date),
          'expiring_offers', (select count(*) from waiting where valid_until between ${asOf}::date and ${asOf}::date + 3),
          'overdue_drafts', (select count(*) from drafts where start_date < ${asOf}::date),
          'departing_soon', (select count(*) from departures where start_date <= ${asOf}::date + 7)
        ) as reminders,
        (select count(*)::int from families
          where (first_created at time zone 'Asia/Ho_Chi_Minh')::date >= date_trunc('month', ${asOf}::date)::date
            and (first_created at time zone 'Asia/Ho_Chi_Minh')::date <
              (date_trunc('month', ${asOf}::date) + interval '1 month')::date) as monthly_quotation_count
    `.execute(db);
    return result.rows[0]!;
  },
};
export type MeWorkRepository = typeof meWorkRepository;
