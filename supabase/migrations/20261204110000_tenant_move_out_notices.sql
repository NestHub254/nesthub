create table public.tenant_move_out_notices (
 id uuid primary key default gen_random_uuid(),
 property_id uuid not null references public.properties(id) on delete cascade,
 assignment_id uuid not null references public.unit_assignments(id),
 tenant_id uuid not null references public.users(id),
 intended_move_out date not null,
 note text not null check (length(note) between 10 and 1500),
 status text not null default 'Received' check (status in ('Received','Reviewed')),
 email_status text not null default 'Not configured' check (email_status in ('Accepted','Not configured','Failed')),
 created_at timestamptz not null default now(),
 reviewed_at timestamptz,
 reviewed_by uuid references public.users(id)
);
alter table public.tenant_move_out_notices enable row level security;
revoke all on public.tenant_move_out_notices from anon, authenticated;
grant all on public.tenant_move_out_notices to service_role;
create index tenant_move_out_notices_property_created on public.tenant_move_out_notices(property_id,created_at desc);
create index tenant_move_out_notices_tenant on public.tenant_move_out_notices(tenant_id,created_at desc);
