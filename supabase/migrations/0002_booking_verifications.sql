create table if not exists public.booking_verifications (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  session_id text not null,
  channel text not null default 'call' check (channel in ('call', 'email')),
  phone_normalized text not null,
  phone_match_key text not null,
  ip_hash text not null,
  status text not null default 'pending' check (status in ('pending', 'verified', 'expired')),
  expires_at timestamptz not null,
  verified_at timestamptz,
  verified_until timestamptz,
  provider_call_sid text,
  created_at timestamptz not null default now()
);

create index if not exists idx_booking_verifications_pending_phone
  on public.booking_verifications (phone_match_key, created_at desc)
  where status = 'pending';

create index if not exists idx_booking_verifications_session_lookup
  on public.booking_verifications (business_id, session_id, phone_match_key, status, verified_until desc);

alter table public.booking_verifications enable row level security;

revoke all on table public.booking_verifications from anon, authenticated;
grant select, insert, update, delete on table public.booking_verifications to service_role;

notify pgrst, 'reload schema';