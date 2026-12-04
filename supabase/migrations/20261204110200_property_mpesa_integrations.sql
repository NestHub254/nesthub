create table public.property_mpesa_integrations (
 property_id uuid primary key references public.properties(id) on delete cascade,
 vault_secret_id uuid not null,
 environment text not null check(environment in ('sandbox','live')),
 transaction_type text not null check(transaction_type in ('CustomerPayBillOnline','CustomerBuyGoodsOnline')),
 enabled boolean not null default false,
 updated_by uuid not null references public.users(id),
 updated_at timestamptz not null default now()
);
alter table public.property_mpesa_integrations enable row level security;
revoke all on public.property_mpesa_integrations from anon,authenticated;
grant select,insert,update on public.property_mpesa_integrations to service_role;

create function public.save_property_mpesa_integration(p_actor uuid,p_property uuid,p_credentials jsonb,p_environment text,p_transaction_type text,p_enabled boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_secret uuid; v_name text;
begin
 if not exists(select 1 from public.users u join public.properties p on p.id=p_property where u.id=p_actor and ((u.role='owner' and p.owner_id=u.id) or (u.role='manager' and u.property_id=p.id))) then raise exception 'Property management access required.'; end if;
 if jsonb_typeof(p_credentials)<>'object' or length(p_credentials::text)>12000 then raise exception 'Invalid M-Pesa credentials.'; end if;
 if p_environment not in ('sandbox','live') or p_transaction_type not in ('CustomerPayBillOnline','CustomerBuyGoodsOnline') then raise exception 'Invalid M-Pesa integration settings.'; end if;
 v_name='nesthub-mpesa-'||p_property::text;
 select vault_secret_id into v_secret from public.property_mpesa_integrations where property_id=p_property for update;
 if v_secret is null then v_secret:=vault.create_secret(p_credentials::text,v_name,'NestHub Daraja credentials for property '||p_property::text);
 else perform vault.update_secret(v_secret,p_credentials::text,v_name,'NestHub Daraja credentials for property '||p_property::text);
 end if;
 insert into public.property_mpesa_integrations(property_id,vault_secret_id,environment,transaction_type,enabled,updated_by,updated_at)
 values(p_property,v_secret,p_environment,p_transaction_type,p_enabled,p_actor,now())
 on conflict(property_id) do update set vault_secret_id=excluded.vault_secret_id,environment=excluded.environment,transaction_type=excluded.transaction_type,enabled=excluded.enabled,updated_by=excluded.updated_by,updated_at=now();
 return jsonb_build_object('configured',true,'enabled',p_enabled,'environment',p_environment);
end $$;
revoke all on function public.save_property_mpesa_integration(uuid,uuid,jsonb,text,text,boolean) from public,anon,authenticated;
grant execute on function public.save_property_mpesa_integration(uuid,uuid,jsonb,text,text,boolean) to service_role;

create function public.read_property_mpesa_integration(p_actor uuid,p_property uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_secret uuid; v_user public.users; v_env text; v_type text; v_enabled boolean; v_value text;
begin
 select * into v_user from public.users where id=p_actor;
 if not exists(select 1 from public.properties p where p.id=p_property and ((v_user.role='owner' and p.owner_id=v_user.id) or (v_user.role='manager' and v_user.property_id=p.id) or (v_user.role='tenant' and exists(select 1 from public.unit_assignments a where a.property_id=p.id and a.tenant_id=v_user.id and a.ended_at is null)))) then raise exception 'Property access required.'; end if;
 select vault_secret_id,environment,transaction_type,enabled into v_secret,v_env,v_type,v_enabled from public.property_mpesa_integrations where property_id=p_property;
 if v_secret is null then return null; end if;
 select decrypted_secret into v_value from vault.decrypted_secrets where id=v_secret;
 return jsonb_build_object('credentials',v_value::jsonb,'environment',v_env,'transactionType',v_type,'enabled',v_enabled);
end $$;
revoke all on function public.read_property_mpesa_integration(uuid,uuid) from public,anon,authenticated;
grant execute on function public.read_property_mpesa_integration(uuid,uuid) to service_role;

create table public.mpesa_stk_attempts (
 id uuid primary key default gen_random_uuid(),
 property_id uuid not null references public.properties(id) on delete cascade,
 tenant_id uuid not null references public.users(id),
 charge_id uuid not null references public.rental_charges(id),
 amount numeric(12,2) not null check(amount>0),
 phone text not null,
 stk_timestamp text not null,
 checkout_request_id text unique,
 merchant_request_id text,
 status text not null default 'Initiating' check(status in ('Initiating','Pending','Confirmed','Failed')),
 receipt text,
 result_code text,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
alter table public.mpesa_stk_attempts enable row level security;
revoke all on public.mpesa_stk_attempts from anon,authenticated;
grant select,insert,update on public.mpesa_stk_attempts to service_role;
create index mpesa_stk_attempts_tenant_created on public.mpesa_stk_attempts(tenant_id,created_at desc);

alter table public.rental_payments drop constraint rental_payments_method_check;
alter table public.rental_payments add constraint rental_payments_method_check check(method in ('M-Pesa','Bank transfer','Cash','Credit'));
create table public.tenant_wallet_credits (
 id uuid primary key default gen_random_uuid(),
 property_id uuid not null references public.properties(id) on delete cascade,
 tenant_id uuid not null references public.users(id),
 source_attempt_id uuid not null unique references public.mpesa_stk_attempts(id),
 receipt text not null,
 amount numeric(12,2) not null check(amount>0),
 remaining numeric(12,2) not null check(remaining>=0 and remaining<=amount),
 created_at timestamptz not null default now()
);
alter table public.tenant_wallet_credits enable row level security;
revoke all on public.tenant_wallet_credits from anon,authenticated;
grant select,insert,update on public.tenant_wallet_credits to service_role;
create index tenant_wallet_credits_tenant_remaining on public.tenant_wallet_credits(tenant_id,created_at) where remaining>0;

create or replace function public.confirm_mpesa_stk_attempt(p_attempt uuid,p_amount numeric,p_receipt text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a public.mpesa_stk_attempts; c public.rental_charges; wallet public.tenant_wallet_credits; paid numeric(12,2); credited numeric(12,2); applied numeric(12,2); extra numeric(12,2); payment_id uuid;
begin
 select * into a from public.mpesa_stk_attempts where id=p_attempt for update;
 if a.id is null then raise exception 'Payment request not found.'; end if;
 if a.status='Confirmed' then return jsonb_build_object('duplicate',true); end if;
 if a.status<>'Pending' then raise exception 'Payment request is not pending.'; end if;
 if p_amount<>a.amount or p_receipt !~ '^[A-Za-z0-9]{6,24}$' then raise exception 'M-Pesa confirmation does not match the request.'; end if;
 select * into c from public.rental_charges where id=a.charge_id and tenant_id=a.tenant_id and property_id=a.property_id for update;
 if c.id is null then raise exception 'The rent charge no longer exists.'; end if;
 select coalesce(sum(amount),0) into paid from public.rental_payments where charge_id=c.id and status in ('Pending','Confirmed');
 select coalesce(sum(amount),0) into credited from public.rental_credit_notes where charge_id=c.id;
 applied=least(p_amount,greatest(0,c.amount-paid-credited));extra=p_amount-applied;
 perform set_config('nesthub.actor',a.tenant_id::text,true);
 if applied>0 then
  insert into public.rental_payments(property_id,charge_id,tenant_id,amount,method,reference,paid_on,status,submitted_by)
  values(a.property_id,a.charge_id,a.tenant_id,applied,'M-Pesa',p_receipt,current_date,'Confirmed',a.tenant_id) returning id into payment_id;
 end if;
 if extra>0 then
  insert into public.tenant_wallet_credits(property_id,tenant_id,source_attempt_id,receipt,amount,remaining) values(a.property_id,a.tenant_id,a.id,p_receipt,extra,extra) returning * into wallet;
  insert into public.workflow_events(property_id,actor_id,entity_type,entity_id,action,before_data,after_data,reason) values(a.property_id,a.tenant_id,'tenant-wallet-credit',wallet.id,'mpesa-overpayment-credit',null,to_jsonb(wallet),'Verified M-Pesa amount exceeded the selected bill balance.');
 end if;
 update public.mpesa_stk_attempts set status='Confirmed',receipt=p_receipt,updated_at=now() where id=a.id;
 insert into public.property_conversations(property_id,author_id,recipient_id,channel,body)
 values(a.property_id,a.tenant_id,a.tenant_id,'Private','M-Pesa payment confirmed · KES '||to_char(p_amount,'FM9999999990.00')||'. Receipt '||p_receipt||'. '||case when extra>0 then 'KES '||to_char(extra,'FM9999999990.00')||' is held as NestHub wallet credit.' else 'Your balance has been updated.' end);
 return jsonb_build_object('paymentId',payment_id,'applied',applied,'credit',extra,'message','M-Pesa payment confirmed.');
end $$;

create function public.apply_tenant_wallet_credits(p_tenant uuid)
returns numeric language plpgsql security definer set search_path='' as $$
declare u public.users; credit public.tenant_wallet_credits; charge public.rental_charges; paid numeric(12,2); credited numeric(12,2); available numeric(12,2); used numeric(12,2); total_used numeric(12,2)=0;
begin
 select * into u from public.users where id=p_tenant and role='tenant';
 if u.id is null then return 0; end if;
 perform set_config('nesthub.actor',u.id::text,true);
 for credit in select * from public.tenant_wallet_credits where tenant_id=u.id and remaining>0 order by created_at,id for update loop
  for charge in select * from public.rental_charges where tenant_id=u.id and property_id=credit.property_id and kind<>'Deposit' order by due_on,id for update loop
   select coalesce(sum(amount),0) into paid from public.rental_payments where charge_id=charge.id and status in ('Pending','Confirmed');
   select coalesce(sum(amount),0) into credited from public.rental_credit_notes where charge_id=charge.id;
   available=greatest(0,charge.amount-paid-credited);used=least(credit.remaining,available);
   if used>0 then
    insert into public.rental_payments(property_id,charge_id,tenant_id,amount,method,reference,paid_on,status,submitted_by)
    values(charge.property_id,charge.id,u.id,used,'Credit','WALLET-'||credit.id::text||'-'||charge.id::text,current_date,'Confirmed',u.id);
    update public.tenant_wallet_credits set remaining=remaining-used where id=credit.id returning * into credit;
    insert into public.workflow_events(property_id,actor_id,entity_type,entity_id,action,before_data,after_data,reason) values(charge.property_id,u.id,'tenant-wallet-credit',credit.id,'wallet-credit-applied',null,to_jsonb(credit),'Automatically applied to '||charge.description||'.');
    total_used=total_used+used;
   end if;
   exit when credit.remaining<=0;
  end loop;
 end loop;
 return total_used;
end $$;
revoke all on function public.apply_tenant_wallet_credits(uuid) from public,anon,authenticated;
grant execute on function public.apply_tenant_wallet_credits(uuid) to service_role;

