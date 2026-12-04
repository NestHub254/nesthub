create table if not exists public.property_media (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  unit_id uuid references public.workspace_records(id) on delete cascade,
  object_path text not null unique,
  caption text not null default '',
  created_by uuid not null references public.users(id),
  created_at timestamptz not null default now()
);

create index if not exists property_media_gallery_idx
  on public.property_media(property_id, unit_id, created_at desc);

alter table public.property_media enable row level security;
revoke all on public.property_media from anon, authenticated;
grant all on public.property_media to service_role;
