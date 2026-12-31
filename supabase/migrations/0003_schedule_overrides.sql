create table if not exists public.schedule_overrides (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  override_date date not null,
  is_closed boolean not null default false,
  open_time text,
  close_time text,
  reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint schedule_overrides_business_date_unique unique (business_id, override_date),
  constraint schedule_overrides_hours_check check (
    (is_closed = true and open_time is null and close_time is null)
    or (
      is_closed = false
      and open_time is not null
      and close_time is not null
      and open_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
      and close_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
      and close_time > open_time
    )
  )
);

create index if not exists idx_schedule_overrides_business_date
  on public.schedule_overrides (business_id, override_date);

alter table public.schedule_overrides enable row level security;

grant select, insert, update, delete on table public.schedule_overrides to service_role;
