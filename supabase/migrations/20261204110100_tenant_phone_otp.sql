create table public.tenant_phone_otps (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references public.users(id) on delete cascade,
 otp_hash text not null check (otp_hash ~ '^[a-f0-9]{64}$'),
 expires_at timestamptz not null,
 consumed_at timestamptz,
 created_at timestamptz not null default now()
);
alter table public.tenant_phone_otps enable row level security;
revoke all on public.tenant_phone_otps from anon, authenticated;
grant all on public.tenant_phone_otps to service_role;
create index tenant_phone_otps_user_created on public.tenant_phone_otps(user_id,created_at desc);
