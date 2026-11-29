-- Booking fixes: an appointment whose arrival window has ended today cannot be
-- proposed or booked. Fictional temporary accounts only; every change is rolled back.
-- Uses the first minutes after midnight (Central Time) as the ended window;
-- right after midnight it first waits until that window has ended.
select pg_sleep(greatest(0, 125 - extract(epoch from (now() at time zone 'America/Chicago')::time)));
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(1);
do $test$
declare
  owner_id uuid := gen_random_uuid();
  admin_id uuid := gen_random_uuid();
  wid uuid := gen_random_uuid();
  tid uuid;
  today date := (now() at time zone 'America/Chicago')::date;
  req uuid := gen_random_uuid();
  est uuid := gen_random_uuid();
  outcome text;
  checks integer := 0;
  as_user text := 'request.jwt.claims';
begin
  insert into auth.users(id,email,raw_user_meta_data) values
    (owner_id,owner_id::text||'@example.invalid','{}'),
    (admin_id,admin_id::text||'@example.invalid','{}'),
    (wid,wid::text||'@example.invalid','{}');
  update public.profiles set role='admin' where id=admin_id;
  update public.profiles set role='worker' where id=wid;
  insert into public.worker_availability(worker_id,day,available,start_time,end_time)
    select wid, d, true, '00:00', '23:59' from generate_series(1,7) d;
  insert into public.trucks(name) values ('Ended window truck') returning id into tid;
  insert into public.move_requests(id,customer_id,pickup,destination,requested_date,property_type,move_size,items,access_details) values
    (req,owner_id,'1 Late Lane','2 Late Court',today,'House','Studio','Boxes','None');
  insert into public.estimates(id,request_id,status,terms,created_by) values (est,req,'draft','Terms',admin_id);
  insert into public.estimate_items(estimate_id,position,label,amount_cents) values (est,1,'Move',30000);

  -- An administrator cannot propose today's already-ended arrival window.
  set local role authenticated;
  perform set_config(as_user,json_build_object('sub',admin_id,'role','authenticated')::text,true);
  begin perform public.set_estimate_proposal(est,today,'00:00','00:02','00:00','00:01',array[wid],tid);
    raise exception 'Ended arrival window proposed';
  exception when sqlstate '22023' then checks := checks + 1; end;

  -- A proposal saved earlier in the day, published, then accepted after its window.
  reset role;
  insert into public.estimate_proposals(estimate_id,scheduled_date,start_time,end_time,end_date,arrival_start,arrival_end,
    worker_ids,truck_id,day_jobs,proposed_by)
  values (est,today,'00:00','00:02',today,'00:00','00:01',array[wid],tid,'{}'::jsonb,admin_id);
  update public.estimates set proposed_date=today,proposed_arrival_start='00:00',proposed_arrival_end='00:01',
    status='awaiting',published_at=now(),total_cents=30000 where id=est;
  set local role authenticated;
  perform set_config(as_user,json_build_object('sub',owner_id,'role','authenticated')::text,true);
  outcome := public.accept_estimate(est);
  if outcome <> 'accepted' then raise exception 'Ended arrival window booked: %', outcome; end if;
  reset role;
  if exists (select 1 from public.jobs where request_id=req) then raise exception 'Job created for ended window'; end if;
  if (select status from public.estimates where id=est) <> 'accepted' then raise exception 'Acceptance not saved'; end if;
  checks := checks + 1;

  if checks <> 2 then raise exception 'Expected 2 checks, ran %', checks; end if;
end $test$;
select pass('Ended arrival windows are neither proposed nor booked');
select * from finish();
rollback;
