-- Synthetic mapping/validation fixture; never run on a deployed database.
create role anon;
create role authenticated;
create role service_role;
create function public.submit_seaweed_drying_observation(p_payload jsonb,p_upload_token text)
returns jsonb language plpgsql security definer set search_path='public','pg_temp' as $function$
declare v_location_code text; v_station_uid text; v_table_location text; v_bays jsonb;
  v_is_existing boolean := false; v_existing_location_code text;
begin
  if p_upload_token is null or length(p_upload_token)<32 then raise exception 'Invalid drying record token'; end if;
  v_location_code := btrim(coalesce(p_payload->>'dryer_location_code',''));
  select station_uid,table_location into v_station_uid,v_table_location from (values
      ('bati-table-1', 'ST-0102', 'Bati (Table 1)'),
      ('bati-dryer-shed-t1', 'ST-0102', 'Dryer Shed - T1'),
      ('bati-dryer-shed-t2', 'ST-0102', 'Dryer Shed - T2'),
      ('bati-dryer-shed-t3', 'ST-0102', 'Dryer Shed - T3'),
      ('bati-dryer-shed-t4', 'ST-0102', 'Dryer Shed - T4'),
      ('bati-dryer-shed-t5', 'ST-0102', 'Dryer Shed - T5'),
      ('bati-dryer-shed', 'ST-0102', 'Dryer Shed'),
      ('shangani-table-1','ST-0103','Shangani (Table 1)')
  ) location(location_code,station_uid,table_location) where location.location_code=v_location_code;
  if not found then raise exception 'Invalid dryer location'; end if;
  if v_location_code = 'bati-dryer-shed'
     and not (v_is_existing and v_existing_location_code = 'bati-dryer-shed') then
    raise exception 'Select Dryer Shed - T1, T2, T3, T4 or T5 for a new record';
  end if;
  if v_location_code in (
    'bati-dryer-shed',
    'bati-dryer-shed-t1',
    'bati-dryer-shed-t2',
    'bati-dryer-shed-t3',
    'bati-dryer-shed-t4',
    'bati-dryer-shed-t5'
  ) then
    if coalesce(p_payload->>'drying_configuration','')<>'no_configuration' then raise exception 'Dryer Shed tables must use no configuration'; end if;
  elsif coalesce(p_payload->>'drying_configuration','')<>'cover_open_back_open' then raise exception 'Drying configuration is invalid'; end if;
  v_bays := p_payload->'bays';
  if v_location_code in (
    'bati-dryer-shed',
    'bati-dryer-shed-t1',
    'bati-dryer-shed-t2',
    'bati-dryer-shed-t3',
    'bati-dryer-shed-t4',
    'bati-dryer-shed-t5'
  ) and jsonb_array_length(v_bays)<>1 then raise exception 'Dryer Shed tables must use one bay'; end if;
  return jsonb_build_object('station_uid',v_station_uid,'table_location',v_table_location,'bay_count',jsonb_array_length(v_bays));
end;
$function$;
revoke all on function public.submit_seaweed_drying_observation(jsonb,text) from public;
grant execute on function public.submit_seaweed_drying_observation(jsonb,text) to anon,authenticated,service_role;
