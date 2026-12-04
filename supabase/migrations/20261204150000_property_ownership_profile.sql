-- Property profile fields used by onboarding and branded reports.
alter table public.properties
  add column if not exists property_email text,
  add column if not exists ownership_mode text not null default 'individual'
    check (ownership_mode in ('individual','agency')),
  add column if not exists landlord_name text,
  add column if not exists landlord_email text,
  add column if not exists agency_name text,
  add column if not exists agency_email text,
  add column if not exists agency_phone text,
  add column if not exists setup_complete boolean not null default true;

-- Existing live properties remain usable without an onboarding interruption.
update public.properties set setup_complete = true where setup_complete is null;
