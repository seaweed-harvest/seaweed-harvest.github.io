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
