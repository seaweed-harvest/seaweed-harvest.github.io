begin;
set local role anon;
do $test$
declare i integer; payload jsonb; result jsonb; token text:=repeat('x',40);
begin
  for i in 1..8 loop
    payload:=jsonb_build_object('dryer_location_code','bati-dryer-shed-t'||i,'drying_configuration','no_configuration','bays','[{}]'::jsonb);
    result:=public.submit_seaweed_drying_observation(payload,token);
    if result->>'table_location'<>'Dryer Shed - T'||i or result->>'station_uid'<>'ST-0102' or result->>'bay_count'<>'1' then raise exception 'Mapping incorrect'; end if;
    begin
      perform public.submit_seaweed_drying_observation(payload||'{"drying_configuration":"cover_open_back_open"}',token);
      raise exception 'Invalid configuration accepted';
    exception when raise_exception then if sqlerrm<>'Dryer Shed tables must use no configuration' then raise; end if; end;
    begin
      perform public.submit_seaweed_drying_observation(payload||'{"bays":[{},{}]}',token);
      raise exception 'Invalid bay count accepted';
    exception when raise_exception then if sqlerrm<>'Dryer Shed tables must use one bay' then raise; end if; end;
  end loop;
  begin
    perform public.submit_seaweed_drying_observation(payload||'{"dryer_location_code":"bati-dryer-shed-t9"}',token);
    raise exception 'Invalid location accepted';
  exception when raise_exception then if sqlerrm<>'Invalid dryer location' then raise; end if; end;
  begin
    perform public.submit_seaweed_drying_observation(payload||'{"dryer_location_code":"bati-dryer-shed"}',token);
    raise exception 'Legacy location accepted for new record';
  exception when raise_exception then if sqlerrm<>'Select Dryer Shed - T1 through T8 for a new record' then raise; end if; end;
  begin
    perform public.submit_seaweed_drying_observation(payload,'short');
    raise exception 'Invalid token accepted';
  exception when raise_exception then if sqlerrm<>'Invalid drying record token' then raise; end if; end;
  result:=public.submit_seaweed_drying_observation('{"dryer_location_code":"bati-table-1","drying_configuration":"cover_open_back_open","bays":[{},{}]}',token);
  if result->>'bay_count'<>'2' then raise exception 'Existing table regression'; end if;
end $test$;
rollback;

begin;
-- Both trigger row types must succeed; deferred check verifies complete record.
insert into public.seaweed_drying_submissions values('22222222-2222-4222-8222-222222222222','complete',true,'fixture');
insert into public.seaweed_drying_bay_records values('22222222-2222-4222-8222-222222222222',1,'2026-10-01T08:00:00Z','2026-10-02T08:00:00Z',10000,2000,'fixture');
set constraints all immediate;
update public.seaweed_drying_submissions set notes='metadata only' where id='11111111-1111-4111-8111-111111111111';
update public.seaweed_drying_bay_records set notes='metadata only' where submission_id='11111111-1111-4111-8111-111111111111';
do $test$
begin
 begin
  update public.seaweed_drying_bay_records set unloading_weight_g=10000 where submission_id='22222222-2222-4222-8222-222222222222';
  raise exception 'Invalid completed measurement accepted';
 exception when check_violation then if sqlerrm not like 'Dryer record cannot be marked complete:%' then raise;end if;end;
 begin
  update public.seaweed_drying_submissions set confirmed_accurate=false where id='11111111-1111-4111-8111-111111111111';
  raise exception 'Invalid legacy measurement allowed a substantive completion change';
 exception when check_violation then if sqlerrm not like 'Dryer record cannot be marked complete:%' then raise;end if;end;
end
$test$;
rollback;
