-- Property utility billing, tenant inspection signatures, and temporary visitor access.
create table public.utility_billing_rules (
 id uuid primary key default gen_random_uuid(), property_id uuid not null references public.properties(id) on delete cascade,
 unit_id uuid not null references public.workspace_records(id) on delete cascade, tenant_id uuid not null references public.users(id),
 utility_type text not null check (utility_type in ('Water','Electricity','Other')), meter_reference text not null default '',
 billing_mode text not null check (billing_mode in ('metered','fixed')), monthly_amount numeric(12,2), rate_per_unit numeric(12,4),
 active boolean not null default true, created_by uuid not null references public.users(id), created_at timestamptz not null default now(),
 unique(unit_id,utility_type), check ((billing_mode='fixed' and monthly_amount>0) or (billing_mode='metered' and rate_per_unit>0))
);
create table public.utility_meter_readings (
 id uuid primary key default gen_random_uuid(), property_id uuid not null references public.properties(id) on delete cascade,
 rule_id uuid not null references public.utility_billing_rules(id) on delete cascade, tenant_id uuid not null references public.users(id),
 billing_period date not null, previous_reading numeric(14,3) not null, current_reading numeric(14,3) not null,
 consumption numeric(14,3) not null, rate_per_unit numeric(12,4) not null, amount numeric(12,2) not null,
 photo_path text not null, charge_id uuid not null references public.rental_charges(id), recorded_by uuid not null references public.users(id),
 created_at timestamptz not null default now(), unique(rule_id,billing_period), check(current_reading>=previous_reading)
);
create table public.property_inspections (
 id uuid primary key default gen_random_uuid(), property_id uuid not null references public.properties(id) on delete cascade,
 assignment_id uuid not null references public.unit_assignments(id), tenant_id uuid not null references public.users(id),
 inspection_type text not null check(inspection_type in ('Move-in','Move-out')), checklist jsonb not null default '[]', notes text not null default '',
 status text not null default 'Awaiting tenant signature' check(status in ('Awaiting tenant signature','Signed')),
 signed_name text, signed_at timestamptz, created_by uuid not null references public.users(id), created_at timestamptz not null default now()
);
create table public.tenant_visitor_passes (
 id uuid primary key default gen_random_uuid(), property_id uuid not null references public.properties(id) on delete cascade,
 tenant_id uuid not null references public.users(id), visitor_name text not null, purpose text not null default '', pin_hash text not null,
 starts_at timestamptz not null, expires_at timestamptz not null, status text not null default 'Active' check(status in ('Active','Used','Expired','Revoked')),
 created_at timestamptz not null default now(), check(expires_at>starts_at)
);
create index visitor_pass_property_expiry on public.tenant_visitor_passes(property_id,expires_at);
alter table public.utility_billing_rules enable row level security;
alter table public.utility_meter_readings enable row level security;
alter table public.property_inspections enable row level security;
alter table public.tenant_visitor_passes enable row level security;
revoke all on public.utility_billing_rules,public.utility_meter_readings,public.property_inspections,public.tenant_visitor_passes from anon,authenticated;
grant select,insert,update,delete on public.utility_billing_rules,public.utility_meter_readings,public.property_inspections,public.tenant_visitor_passes to service_role;
