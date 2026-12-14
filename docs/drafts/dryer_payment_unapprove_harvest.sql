-- Unapprove only an unpaid approval, retaining its values and an audit snapshot.
-- REVIEW DRAFT ONLY: current Harvest database, not Station. Apply only after approval.
-- No source activity or transfer is changed.
begin;

alter table public.seaweed_drying_activity_day_decisions
  add column approval_active boolean not null default true;

create table private.seaweed_drying_approval_withdrawals (
  id uuid primary key default gen_random_uuid(),
  decision_id uuid not null references public.seaweed_drying_activity_day_decisions(id) on delete restrict,
  withdrawn_at timestamptz not null default clock_timestamp(),
  withdrawn_by_user_id uuid not null,
  withdrawn_by_name text,
  approval_snapshot jsonb not null
);
alter table private.seaweed_drying_approval_withdrawals enable row level security;
revoke all on table private.seaweed_drying_approval_withdrawals from public, anon, authenticated;

create or replace function public.unapprove_authenticated_seaweed_drying_activity_day_decision(
  p_account_access_token text,
  p_decision_id uuid,
  p_expected_approved_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = 'public', 'private', 'pg_temp'
as $$
declare
  v_profile jsonb;
  v_decision public.seaweed_drying_activity_day_decisions%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
  v_profile := private.seaweed_harvest_cosme_finance_owner_profile(p_account_access_token);
  if p_decision_id is null or p_expected_approved_at is null then
    raise exception 'Choose an approved activity day and refresh before trying again.';
  end if;

  select * into v_decision
  from public.seaweed_drying_activity_day_decisions where id = p_decision_id;
  if not found then
    raise exception 'The activity-day approval was not found. Refresh and try again.';
  end if;

  -- Share the existing payment lock first, then the save-decision lock and row lock.
  -- This prevents a concurrent payment or reapproval from being silently withdrawn.
  perform pg_advisory_xact_lock(hashtextextended('dryer-payment:' || v_decision.assistant_key, 0));
  perform pg_advisory_xact_lock(hashtextextended(
    'dryer-decision:' || v_decision.assistant_key || ':' || v_decision.activity_date::text, 0));
  select * into v_decision
  from public.seaweed_drying_activity_day_decisions where id = p_decision_id for update;
  if not found then
    raise exception 'The activity-day approval was not found. Refresh and try again.';
  end if;
  if exists (select 1 from public.seaweed_drying_payment_activity_days
             where activity_day_decision_id = p_decision_id) then
    raise exception 'This activity day has already been paid and cannot be unapproved.';
  end if;
  -- Existing payment review creation shares the payment lock above.
  if exists (select 1 from public.seaweed_drying_payment_reviews
             where status='review_generated' and activity_day_decision_ids @> array[p_decision_id]) then
    raise exception 'Cancel the saved payment review before unapproving this day.';
  end if;
  if v_decision.approved_at is distinct from p_expected_approved_at then
    raise exception 'This approval changed. Refresh and review it before unapproving.';
  end if;
  if not v_decision.approval_active then
    return to_jsonb(v_decision);
  end if;

  insert into private.seaweed_drying_approval_withdrawals (
    decision_id, withdrawn_by_user_id, withdrawn_by_name, approval_snapshot
  ) values (
    v_decision.id, (v_profile->>'id')::uuid,
    nullif(btrim(coalesce(v_profile->>'display_name', v_profile->>'email', '')), ''),
    to_jsonb(v_decision)
  );
  update public.seaweed_drying_activity_day_decisions
  set approval_active = false, updated_at = clock_timestamp()
  where id = p_decision_id
  returning * into v_decision;
  return to_jsonb(v_decision);
end;
$$;
revoke all on function public.unapprove_authenticated_seaweed_drying_activity_day_decision(text, uuid, timestamptz)
  from public, anon, authenticated;
-- Match the current authenticated Harvest finance RPCs; never grant anonymous access.
grant execute on function public.unapprove_authenticated_seaweed_drying_activity_day_decision(text, uuid, timestamptz)
  to authenticated, service_role;

-- Narrow, fail-closed edits to the installed functions preserve their other behaviour,
-- existing grants, daily calculations and payment snapshots. Do not rewrite old migrations.
do $migration$
declare
  v_target regprocedure;
  v_old text;
  v_new text;
  v_definition text;
  v_acl aclitem[];
  v_owner oid;
  v_config text[];
  v_security boolean;
begin
  for v_target, v_old, v_new in
    select * from (values
      ('public.list_authenticated_seaweed_drying_payment_workspace(text,integer)'::regprocedure,
       $old$      decision.approved_at,$old$,
       $new$      decision.approved_at,
      coalesce(decision.approval_active, false) as approval_active,$new$),
      ('public.list_authenticated_seaweed_drying_payment_workspace(text,integer)'::regprocedure,
       $old$        when allocation.activity_day_decision_id is not null then 'paid'$old$,
       $new$        when allocation.activity_day_decision_id is not null then 'paid'
        when decision.id is not null and not decision.approval_active then 'needs_review'$new$),
      ('public.save_authenticated_seaweed_drying_activity_day_decision(text,text,date,integer,integer,text)'::regprocedure,
       $old$    approved_at = excluded.approved_at,$old$,
       $new$    approved_at = excluded.approved_at,
    approval_active = true,$new$),
      ('public.record_authenticated_seaweed_drying_activity_payment(text,uuid,uuid[],date,text,text)'::regprocedure,
       $old$  loop
    v_snapshot := private.seaweed_drying_activity_day_snapshot($old$,
       $new$  loop
    if not v_decision.approval_active then
      raise exception 'Activity day % is not approved. Review and approve it before payment.',
        v_decision.activity_date;
    end if;
    v_snapshot := private.seaweed_drying_activity_day_snapshot($new$)
      ,('public.create_authenticated_seaweed_drying_payment_review(text,uuid,uuid[])'::regprocedure,
       $old$ loop
   v_snap:=private.seaweed_drying_activity_day_snapshot($old$,
       $new$ loop
    if not v_decision.approval_active then
      raise exception 'Activity day is not approved. Review and approve it before generating a payment review.';
    end if;
    v_snap:=private.seaweed_drying_activity_day_snapshot($new$)
    ) as patches(target, old_text, new_text)
  loop
    select pg_get_functiondef(oid),proacl,proowner,proconfig,prosecdef
      into v_definition,v_acl,v_owner,v_config,v_security from pg_proc where oid=v_target;
    if v_definition is null or not v_security
       or has_function_privilege('anon',v_target,'EXECUTE')
       or not has_function_privilege('authenticated',v_target,'EXECUTE')
       or strpos(v_definition,v_new)>0 then
      raise exception 'Unapprove draft stopped: unexpected function or grant state in %.',v_target;
    end if;
    if (length(v_definition) - length(replace(v_definition, v_old, ''))) / length(v_old) <> 1 then
      raise exception 'Unapprove migration stopped: expected one patch anchor in %.', v_target;
    end if;
    execute replace(v_definition, v_old, v_new);
    if not exists(select 1 from pg_proc where oid=v_target and proowner=v_owner
      and proacl is not distinct from v_acl and proconfig is not distinct from v_config
      and prosecdef=v_security) then raise exception 'Function privilege drift: %',v_target; end if;
  end loop;
end;
$migration$;

-- Preserve the installed measurement-integrity trigger. Only a pure, unpaid withdrawal
-- can bypass its existing source-validity check; reapproval, settlement and review still enforce it.
do $integrity$
declare
  f regprocedure:='private.seaweed_drying_guard_payment_integrity()'::regprocedure;
  d text; a text; b text; owner_before oid; acl_before aclitem[]; config_before text[]; security_before boolean;
begin
  select pg_get_functiondef(oid),proowner,proacl,proconfig,prosecdef
    into d,owner_before,acl_before,config_before,security_before from pg_proc where oid=f;
  if d is null or not security_before then raise exception 'Unexpected dryer payment integrity authority'; end if;
  for a,b in select * from (values
    ($old$  if tg_table_name='seaweed_drying_activity_day_decisions' then
    if new.approved_at is null then return new; end if;$old$,$new$  if tg_table_name='seaweed_drying_activity_day_decisions' then
    -- Withdrawal must remain possible when formerly approved measurements become invalid.
    -- Only the inactive marker and its update time may change; never permit paid/reserved withdrawal.
    if tg_op='UPDATE' then
      if old.approval_active and not new.approval_active
         and (to_jsonb(new)-'approval_active'-'updated_at') is not distinct from
             (to_jsonb(old)-'approval_active'-'updated_at') then
        if exists(select 1 from public.seaweed_drying_payment_activity_days a where a.activity_day_decision_id=old.id)
           or exists(select 1 from public.seaweed_drying_payment_reviews r where r.status='review_generated' and old.id=any(r.activity_day_decision_ids)) then
          raise exception 'Paid or reserved approvals cannot be withdrawn.' using errcode='23514';
        end if;
        return new;
      end if;
    end if;
    if not new.approval_active then
      raise exception 'Inactive approval cannot be changed except by reapproval.' using errcode='23514';
    end if;
    if new.approved_at is null then return new; end if;$new$),
    ($old$  elsif tg_table_name='seaweed_drying_payment_activity_days' then
    v_bad_date:=new.activity_date;$old$,$new$  elsif tg_table_name='seaweed_drying_payment_activity_days' then
    if exists(select 1 from public.seaweed_drying_activity_day_decisions d where d.id=new.activity_day_decision_id and not d.approval_active) then
      raise exception 'Activity day is not approved for payment.' using errcode='23514';
    end if;
    v_bad_date:=new.activity_date;$new$),
    ($old$    if new.status<>'review_generated' then return new; end if;
    select d.id,d.assistant_key,d.activity_date$old$,$new$    if new.status<>'review_generated' then return new; end if;
    if exists(select 1 from public.seaweed_drying_activity_day_decisions d where d.id=any(new.activity_day_decision_ids) and not d.approval_active) then
      raise exception 'Activity day is not approved for review.' using errcode='23514';
    end if;
    select d.id,d.assistant_key,d.activity_date$new$)
  ) as changes(old_text,new_text)
  loop
    if (length(d)-length(replace(d,a,'')))/length(a)<>1 or strpos(d,b)>0 then
      raise exception 'Payment integrity patch anchor changed; re-review before release';
    end if;
    d:=replace(d,a,b);
  end loop;
  execute d;
  if not exists(select 1 from pg_proc where oid=f and proowner=owner_before
    and proacl is not distinct from acl_before and proconfig is not distinct from config_before and prosecdef=security_before) then
    raise exception 'Payment integrity trigger authority drift';
  end if;
end
$integrity$;

commit;
