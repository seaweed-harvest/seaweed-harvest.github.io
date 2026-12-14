begin;
insert into public.seaweed_drying_activity_day_decisions(id,assistant_key,activity_date,approved_work_amount_kes,phone_data_allowance_kes,approved_at) values
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','ra','2026-10-01',500,100,'2026-10-02T00:00:00Z'),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','ra','2026-10-02',525,100,'2026-10-03T00:00:00Z'),
 ('cccccccc-cccc-4ccc-8ccc-cccccccccccc','ra','2026-10-03',550,0,'2026-10-04T00:00:00Z');
insert into public.seaweed_drying_payment_activity_days values('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
insert into public.seaweed_drying_payment_reviews(status,activity_day_decision_ids) values('review_generated',array['cccccccc-cccc-4ccc-8ccc-cccccccccccc'::uuid]);
-- The source was valid at approval, then became unverified. Withdrawal must still work.
insert into private.fixture_unverified_days values('ra','2026-10-01');
set local role authenticated;
do $test$
declare d uuid:='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'; old_at timestamptz:='2026-10-02T00:00:00Z'; x jsonb;
begin
 perform set_config('fixture.uid','22222222-2222-4222-8222-222222222222',true);
 begin
  perform public.unapprove_authenticated_seaweed_drying_activity_day_decision('fixture',d,old_at);
  raise exception 'Nonowner accepted';
 exception when insufficient_privilege then null; end;
 perform set_config('fixture.uid','11111111-1111-4111-8111-111111111111',true);
 begin
  perform public.unapprove_authenticated_seaweed_drying_activity_day_decision('fixture',d,'2026-10-01');
  raise exception 'Stale accepted';
 exception when raise_exception then if sqlerrm not like 'This approval changed%' then raise;end if;end;
 begin
  perform public.unapprove_authenticated_seaweed_drying_activity_day_decision('fixture','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','2026-10-03');
  raise exception 'Paid accepted';
 exception when raise_exception then if sqlerrm not like 'This activity day has already been paid%' then raise;end if;end;
 begin
  perform public.unapprove_authenticated_seaweed_drying_activity_day_decision('fixture','cccccccc-cccc-4ccc-8ccc-cccccccccccc','2026-10-04');
  raise exception 'Reserved accepted';
 exception when raise_exception then if sqlerrm not like 'Cancel the saved payment review%' then raise;end if;end;
 x:=public.unapprove_authenticated_seaweed_drying_activity_day_decision('fixture',d,old_at);
 if x->>'approval_active'<>'false' or x->>'approved_work_amount_kes'<>'500' or x->>'phone_data_allowance_kes'<>'100' then raise exception 'Withdrawal did not retain amounts';end if;
 perform public.unapprove_authenticated_seaweed_drying_activity_day_decision('fixture',d,old_at);
 x:=public.list_authenticated_seaweed_drying_payment_workspace('fixture',100);
 if not exists(select 1 from jsonb_array_elements(x) r where r->>'id'=d::text and r->>'payment_status'='needs_review' and r->>'approval_active'='false') then raise exception 'Workspace still payable';end if;
 begin
  perform public.create_authenticated_seaweed_drying_payment_review('fixture',gen_random_uuid(),array[d]);
  raise exception 'Withdrawn review accepted';
 exception when raise_exception then if sqlerrm not like 'Activity day is not approved%' then raise;end if;end;
 begin
  perform public.record_authenticated_seaweed_drying_activity_payment('fixture',gen_random_uuid(),array[d],current_date,null,null);
  raise exception 'Withdrawn payment accepted';
 exception when raise_exception then if sqlerrm not like 'Activity day % is not approved%' then raise;end if;end;
 begin
  perform public.save_authenticated_seaweed_drying_activity_day_decision('fixture','ra','2026-10-01',500,100,null);
  raise exception 'Invalid measurement reapproved';
 exception when check_violation then if sqlerrm not like 'Dryer activity on % includes unverified%' then raise;end if;end;
end
$test$;
reset role;
-- Trigger-level defenses also cover alternate privileged payment routes.
do $direct$
begin
 begin
  insert into public.seaweed_drying_payment_activity_days(activity_day_decision_id) values('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
  raise exception 'Withdrawn direct allocation accepted';
 exception when check_violation then if sqlerrm not like 'Activity day is not approved for payment%' then raise;end if;end;
 begin
  insert into public.seaweed_drying_payment_reviews(status,activity_day_decision_ids) values('review_generated',array['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid]);
  raise exception 'Withdrawn direct review accepted';
 exception when check_violation then if sqlerrm not like 'Activity day is not approved for review%' then raise;end if;end;
end
$direct$;
delete from private.fixture_unverified_days;
set local role authenticated;
do $reapprove$
declare d uuid:='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'; old_at timestamptz:='2026-10-02T00:00:00Z'; x jsonb;
begin
 x:=public.save_authenticated_seaweed_drying_activity_day_decision('fixture','ra','2026-10-01',500,100,null);
 if x->>'approval_active'<>'true' or (x->>'approved_at')::timestamptz=old_at then raise exception 'Reapproval failed';end if;
 begin
  perform public.unapprove_authenticated_seaweed_drying_activity_day_decision('fixture',d,old_at);
  raise exception 'Old approval replay accepted';
 exception when raise_exception then if sqlerrm not like 'This approval changed%' then raise;end if;end;
end
$reapprove$;
reset role;
do $verify$
begin
 if (select count(*) from private.seaweed_drying_approval_withdrawals)<>1 then raise exception 'Audit duplicated or missing';end if;
 if (select count(*) from public.seaweed_drying_payment_activity_days)<>1 or (select count(*) from public.seaweed_drying_payment_reviews)<>1 then raise exception 'Existing payment/review changed';end if;
 if has_function_privilege('anon','public.unapprove_authenticated_seaweed_drying_activity_day_decision(text,uuid,timestamptz)','EXECUTE') or has_table_privilege('authenticated','private.seaweed_drying_approval_withdrawals','SELECT') then raise exception 'Privilege leak';end if;
end
$verify$;
rollback;
