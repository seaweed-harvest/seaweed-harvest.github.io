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

-- Minimal synthetic row shapes and exact installed completion trigger (MD5 2c69d34b885fe72e7e839624e151bc2f).
create schema private;
create table public.seaweed_drying_submissions(id uuid primary key,record_status text not null,confirmed_accurate boolean not null,notes text);
create table public.seaweed_drying_bay_records(submission_id uuid not null references public.seaweed_drying_submissions(id),bay_number smallint not null,loading_at timestamptz,unloading_at timestamptz,loading_weight_g numeric,unloading_weight_g numeric,notes text,primary key(submission_id,bay_number));
-- A legacy invalid measurement is retained; metadata-only updates must remain possible.
insert into public.seaweed_drying_submissions values('11111111-1111-4111-8111-111111111111','complete',true,'legacy');
insert into public.seaweed_drying_bay_records values('11111111-1111-4111-8111-111111111111',1,'2026-10-01T08:00:00Z','2026-10-01T10:00:00Z',10000,2000,'legacy');
CREATE OR REPLACE FUNCTION private.seaweed_drying_assert_valid_completion()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_id uuid;
 v_status text;
 v_issue text;
begin
 -- Photo-only updates and harmless submission touch events must not be blocked
 -- by historic bad measurements. They still receive their own audit if changed.
 if tg_op='UPDATE' and tg_table_name='seaweed_drying_bay_records'
    and new.loading_at is not distinct from old.loading_at
    and new.loading_weight_g is not distinct from old.loading_weight_g
    and new.unloading_at is not distinct from old.unloading_at
    and new.unloading_weight_g is not distinct from old.unloading_weight_g then return new; end if;
 if tg_op='UPDATE' and tg_table_name='seaweed_drying_submissions'
    and new.record_status is not distinct from old.record_status
    and new.confirmed_accurate is not distinct from old.confirmed_accurate then return new; end if;
 v_id := case
   when tg_table_name='seaweed_drying_submissions'
     then case when tg_op='DELETE' then old.id else new.id end
   else case when tg_op='DELETE' then old.submission_id else new.submission_id end
 end;
 select s.record_status into v_status
 from public.seaweed_drying_submissions s where s.id=v_id;
 if v_status <> 'complete' then
   if tg_op='DELETE' then return old; end if;
   return new;
 end if;

 select format('Bay %s: %s',b.bay_number,
   case
     when b.loading_at is null or b.loading_weight_g is null
       or b.unloading_at is null or b.unloading_weight_g is null then 'loading and unloading both need dates and weights'
     when b.unloading_at <= b.loading_at then 'unloading must be after loading'
     when b.unloading_at < b.loading_at + interval '12 hours' then 'drying duration below 12 hours needs review'
     when b.loading_weight_g <= 0 then 'fresh loading weight must be greater than zero'
     when b.unloading_weight_g >= b.loading_weight_g then 'unloading weight must be lower than fresh loading weight'
     else null
   end
 ) into v_issue
 from public.seaweed_drying_bay_records b
 where b.submission_id=v_id and
   (b.loading_at is null or b.loading_weight_g is null or
    b.unloading_at is null or b.unloading_weight_g is null or
    b.unloading_at < b.loading_at + interval '12 hours' or
    b.loading_weight_g <= 0 or b.unloading_weight_g >= b.loading_weight_g)
 order by b.bay_number limit 1;

 if not exists (select 1 from public.seaweed_drying_bay_records where submission_id=v_id) then
   raise exception 'A completed dryer submission must have at least one bay measurement'
     using errcode='23514';
 end if;
 if v_issue is not null then
   raise exception 'Dryer record cannot be marked complete: %. Save as in progress and correct the measurement.',v_issue
     using errcode='23514';
 end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end;
$function$;
create constraint trigger seaweed_drying_validate_completed_submission after insert or update on public.seaweed_drying_submissions deferrable initially deferred for each row execute function private.seaweed_drying_assert_valid_completion();
create constraint trigger seaweed_drying_validate_completed_bay after insert or update or delete on public.seaweed_drying_bay_records deferrable initially deferred for each row execute function private.seaweed_drying_assert_valid_completion();
