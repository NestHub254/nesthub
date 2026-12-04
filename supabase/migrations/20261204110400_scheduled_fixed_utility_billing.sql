-- Generate fixed recurring utility charges automatically, even when nobody opens the portal.
create function public.bill_fixed_utilities(p_property uuid, p_date date default (now() at time zone 'Africa/Nairobi')::date)
returns integer
language plpgsql
security invoker
set search_path=''
as $$
declare created_count integer;
begin
 insert into public.rental_charges(property_id,tenant_id,assignment_id,kind,description,amount,due_on,period)
 select r.property_id,r.tenant_id,a.id,r.utility_type,
        'Monthly '||r.utility_type||' · '||to_char(date_trunc('month',p_date)::date,'YYYY-MM'),
        r.monthly_amount,
        date_trunc('month',p_date)::date+least(28,greatest(1,a.due_day))-1,
        date_trunc('month',p_date)::date
 from public.utility_billing_rules r
 join public.unit_assignments a on a.unit_id=r.unit_id and a.tenant_id=r.tenant_id
 where r.property_id=p_property and r.active and r.billing_mode='fixed'
   and a.ended_at is null and a.starts_on<=p_date
   and (a.ends_on is null or a.ends_on>=p_date)
 on conflict(assignment_id,kind,period) do nothing;
 get diagnostics created_count=row_count;
 return created_count;
end $$;
revoke all on function public.bill_fixed_utilities(uuid,date) from public,anon,authenticated;
grant execute on function public.bill_fixed_utilities(uuid,date) to service_role;

create function public.run_scheduled_fixed_utilities() returns void
language plpgsql
security invoker
set search_path=''
as $$
declare p record; n integer; local_date date:=(now() at time zone 'Africa/Nairobi')::date;
begin
 if not pg_try_advisory_xact_lock(80231024) then return; end if;
 for p in select id from public.properties loop
  begin
   n=public.bill_fixed_utilities(p.id,local_date);
   insert into public.billing_runs(property_id,status,charges_created)
   values(p.id,'Succeeded',n);
  exception when others then
   insert into public.billing_runs(property_id,status,detail)
   values(p.id,'Failed',left(sqlerrm,500));
  end;
 end loop;
end $$;
revoke all on function public.run_scheduled_fixed_utilities() from public,anon,authenticated;
grant execute on function public.run_scheduled_fixed_utilities() to service_role;

select cron.schedule('nesthub-daily-fixed-utilities','15 21 * * *','select public.run_scheduled_fixed_utilities()');
