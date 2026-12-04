alter table public.users
  add column if not exists removed_at timestamptz;

create index if not exists users_active_property_role
  on public.users(property_id, role)
  where removed_at is null;

create or replace function public.remove_property_staff(
  p_owner uuid,
  p_property uuid,
  p_staff uuid
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  target public.users;
  removed_time timestamptz := clock_timestamp();
begin
  if not exists (
    select 1 from public.properties
    where id = p_property and owner_id = p_owner
  ) then
    raise exception 'You do not own this property.' using errcode = 'P0001';
  end if;

  select * into target
  from public.users
  where id = p_staff
    and property_id = p_property
    and role in ('manager', 'maintenance')
    and removed_at is null
  for update;
  if not found then
    raise exception 'Active staff member not found.' using errcode = 'P0001';
  end if;

  update public.users set removed_at = removed_time where id = p_staff;
  delete from public.app_sessions where user_id = p_staff;

  insert into public.workflow_events(
    property_id, actor_id, entity_type, entity_id, action,
    before_data, after_data, reason
  ) values (
    p_property, p_owner, 'staff', p_staff, 'staff-removed',
    jsonb_build_object('full_name', target.full_name, 'role', target.role),
    jsonb_build_object('removed_at', removed_time),
    'The property owner removed this staff member. Historical records are retained.'
  );

  return jsonb_build_object(
    'message', 'Staff access removed. Historical records are retained.',
    'removedAt', removed_time
  );
end;
$$;

revoke all on function public.remove_property_staff(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.remove_property_staff(uuid, uuid, uuid) to service_role;
