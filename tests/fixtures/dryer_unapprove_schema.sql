-- Isolated synthetic fixture for patch anchors, lock order and decisions. Not the full live payment engine.
create role anon;
create role authenticated;
create role service_role;
create schema auth;
create schema private;
create function auth.uid() returns uuid language sql stable as $uid$
select nullif(current_setting('fixture.uid',true),'')::uuid
$uid$;
create table public.seaweed_drying_activity_day_decisions(
 id uuid primary key default gen_random_uuid(), assistant_key text not null, activity_date date not null,
 approved_at timestamptz not null default clock_timestamp(), updated_at timestamptz not null default clock_timestamp(),
 approved_work_amount_kes integer not null,phone_data_allowance_kes integer not null,
 unique(assistant_key,activity_date)
);
create table public.seaweed_drying_payment_activity_days(activity_day_decision_id uuid primary key, assistant_key text default 'ra',activity_date date default '2026-10-02');
create table public.seaweed_drying_payment_reviews(id uuid primary key default gen_random_uuid(),status text not null,activity_day_decision_ids uuid[] not null);
create function private.seaweed_harvest_cosme_finance_owner_profile(p_account_access_token text) returns jsonb
language plpgsql security definer set search_path='' as $owner$
begin
 if auth.uid() is distinct from '11111111-1111-4111-8111-111111111111'::uuid then
   raise exception 'Owner only' using errcode='42501';
 end if;
 return jsonb_build_object('id',auth.uid(),'display_name','Synthetic owner');
end
$owner$;
create function private.seaweed_drying_activity_day_snapshot(p_assistant_key text,p_activity_date date) returns jsonb
language sql stable as $snapshot$ select '{}'::jsonb $snapshot$;
create function public.list_authenticated_seaweed_drying_payment_workspace(p_account_access_token text,p_limit integer) returns jsonb language plpgsql security definer set search_path='public','private','pg_temp' as $workspace$
declare v_rows jsonb;
begin
 perform private.seaweed_harvest_cosme_finance_owner_profile(p_account_access_token);
 select jsonb_agg(to_jsonb(row_data)) into v_rows from (
    select decision.id,
      decision.approved_at,
      decision.approved_work_amount_kes,
      decision.phone_data_allowance_kes,
      case
        when allocation.activity_day_decision_id is not null then 'paid'
        else 'approved_unpaid' end as payment_status
    from public.seaweed_drying_activity_day_decisions decision left join public.seaweed_drying_payment_activity_days allocation on allocation.activity_day_decision_id=decision.id
 ) row_data;
 return v_rows;
end
$workspace$;
create function public.save_authenticated_seaweed_drying_activity_day_decision(p_account_access_token text,p_assistant_key text,p_activity_date date,p_approved_work_amount_kes integer,p_phone_data_allowance_kes integer,p_approval_note text) returns jsonb language plpgsql security definer set search_path='public','private','pg_temp' as $save$
declare v_decision public.seaweed_drying_activity_day_decisions%rowtype;
begin
 perform private.seaweed_harvest_cosme_finance_owner_profile(p_account_access_token);
 perform pg_advisory_xact_lock(hashtextextended('dryer-decision:'||p_assistant_key||':'||p_activity_date::text,0));
 insert into public.seaweed_drying_activity_day_decisions(assistant_key,activity_date,approved_work_amount_kes,phone_data_allowance_kes,approved_at)
 values(p_assistant_key,p_activity_date,p_approved_work_amount_kes,p_phone_data_allowance_kes,clock_timestamp())
 on conflict(assistant_key,activity_date) do update set
    approved_at = excluded.approved_at,
    approved_work_amount_kes=excluded.approved_work_amount_kes,phone_data_allowance_kes=excluded.phone_data_allowance_kes
 returning * into v_decision;
 return to_jsonb(v_decision);
end
$save$;
create function public.record_authenticated_seaweed_drying_activity_payment(p_account_access_token text,p_client_request_id uuid,p_activity_day_decision_ids uuid[],p_payment_date date,p_reference text,p_note text) returns jsonb language plpgsql security definer set search_path='public','private','pg_temp' as $pay$
declare v_decision public.seaweed_drying_activity_day_decisions%rowtype;v_snapshot jsonb;v_key text;
begin
 perform private.seaweed_harvest_cosme_finance_owner_profile(p_account_access_token);
 select min(assistant_key) into v_key from public.seaweed_drying_activity_day_decisions where id=any(p_activity_day_decision_ids);
 perform pg_advisory_xact_lock(hashtextextended('dryer-payment:'||v_key,0));
 for v_decision in select * from public.seaweed_drying_activity_day_decisions where id=any(p_activity_day_decision_ids) order by id for update
  loop
    v_snapshot := private.seaweed_drying_activity_day_snapshot(v_decision.assistant_key,v_decision.activity_date);
    insert into public.seaweed_drying_payment_activity_days values(v_decision.id);
  end loop;
 return '{"paid":true}';
end
$pay$;
create function public.create_authenticated_seaweed_drying_payment_review(p_account_access_token text,p_client_request_id uuid,p_activity_day_decision_ids uuid[]) returns jsonb language plpgsql security definer set search_path='public','private','pg_temp' as $review$
declare v_decision public.seaweed_drying_activity_day_decisions%rowtype;v_snap jsonb;v_key text;
begin
 perform private.seaweed_harvest_cosme_finance_owner_profile(p_account_access_token);
 select min(assistant_key) into v_key from public.seaweed_drying_activity_day_decisions where id=any(p_activity_day_decision_ids);
 perform pg_advisory_xact_lock(hashtextextended('dryer-payment:'||v_key,0));
 for v_decision in select * from public.seaweed_drying_activity_day_decisions where id=any(p_activity_day_decision_ids) order by id for update
 loop
   v_snap:=private.seaweed_drying_activity_day_snapshot(v_decision.assistant_key,v_decision.activity_date);
 end loop;
 insert into public.seaweed_drying_payment_reviews(status,activity_day_decision_ids) values('review_generated',p_activity_day_decision_ids);
 return '{"review":true}';
end
$review$;
do $grants$
declare f regprocedure;
begin
 for f in select oid::regprocedure from pg_proc where pronamespace='public'::regnamespace and proname like '%authenticated_seaweed_drying%' loop
 execute format('revoke all on function %s from public,anon,authenticated',f);
 execute format('grant execute on function %s to authenticated,service_role',f);
 end loop;
end
$grants$;

-- Exact current measurement-integrity routine, with synthetic invalid-day source only.
create table private.fixture_unverified_days(assistant_key text,activity_date date,primary key(assistant_key,activity_date));
create function private.seaweed_drying_unverified_day_count(p_key text,p_date date) returns bigint language sql stable as $$select count(*) from private.fixture_unverified_days where assistant_key=p_key and activity_date=p_date$$;
CREATE OR REPLACE FUNCTION private.seaweed_drying_guard_payment_integrity()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_bad_date date;
  v_assistant text;
  v_decision uuid;
begin
  if tg_table_name='seaweed_drying_activity_day_decisions' then
    if new.approved_at is null then return new; end if;
    v_bad_date:=new.activity_date;
    v_assistant:=new.assistant_key;
  elsif tg_table_name='seaweed_drying_payment_activity_days' then
    v_bad_date:=new.activity_date;
    v_assistant:=new.assistant_key;
  elsif tg_table_name='seaweed_drying_payment_reviews' then
    if new.status<>'review_generated' then return new; end if;
    select d.id,d.assistant_key,d.activity_date
      into v_decision,v_assistant,v_bad_date
    from public.seaweed_drying_activity_day_decisions d
    where d.id=any(new.activity_day_decision_ids)
      and private.seaweed_drying_unverified_day_count(d.assistant_key,d.activity_date)>0
    order by d.activity_date limit 1;
    if v_bad_date is null then return new; end if;
  else
    raise exception 'Unexpected dryer payment integrity trigger on %',tg_table_name;
  end if;

  if private.seaweed_drying_unverified_day_count(v_assistant,v_bad_date)>0 then
    raise exception
      'Dryer activity on % includes unverified or implausible measurements. Correct or resolve flagged source records before approval/payment.',
      v_bad_date
      using errcode='23514';
  end if;
  return new;
end;
$function$

;
create trigger seaweed_drying_guard_approval_integrity before insert or update on public.seaweed_drying_activity_day_decisions for each row execute function private.seaweed_drying_guard_payment_integrity();
create trigger seaweed_drying_guard_settlement_integrity before insert on public.seaweed_drying_payment_activity_days for each row execute function private.seaweed_drying_guard_payment_integrity();
create trigger seaweed_drying_guard_review_integrity before insert on public.seaweed_drying_payment_reviews for each row execute function private.seaweed_drying_guard_payment_integrity();
