with ranked as (
  select
    id,
    row_number() over (
      partition by business_id, starts_at, ends_at, coalesce(reason, '')
      order by id
    ) as rn
  from public.schedule_blocks
)
delete from public.schedule_blocks sb
using ranked r
where sb.id = r.id
  and r.rn > 1;

create unique index if not exists schedule_blocks_unique_slot_reason_idx
  on public.schedule_blocks (business_id, starts_at, ends_at, (coalesce(reason, '')));
