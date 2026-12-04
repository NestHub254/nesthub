-- Keep audit-trigger writes compatible with the required workflow_events.reason column.
create or replace function public.audit_rental_money()
returns trigger
language plpgsql
set search_path=''
as $$
declare
 actor uuid;
 before_row jsonb;
 after_row jsonb;
 property uuid;
 entity uuid;
begin
 actor=nullif(current_setting('nesthub.actor',true),'')::uuid;
 if TG_OP='DELETE' then
  before_row=to_jsonb(old);
  property=old.property_id;
  entity=old.id;
 else
  after_row=to_jsonb(new);
  property=new.property_id;
  entity=new.id;
  if TG_OP='UPDATE' then before_row=to_jsonb(old); end if;
 end if;
 insert into public.workflow_events(property_id,actor_id,entity_type,entity_id,action,before_data,after_data,reason)
 values(property,actor,TG_TABLE_NAME,entity,TG_OP,before_row,after_row,
        coalesce(case when TG_OP='DELETE' then 'Deleted financial record retained in the immutable audit stream.' end,''));
 if TG_OP='DELETE' then return old; end if;
 return new;
end $$;
