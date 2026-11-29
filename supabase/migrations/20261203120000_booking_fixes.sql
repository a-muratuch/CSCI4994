-- 1. A customer can no longer book a proposed appointment whose arrival
--    window has already ended (Central Time), and administrators cannot
--    propose one. Earlier only the date was compared with today.
-- 2. Booking messages agree with accept-to-book: the default terms and the
--    estimate-published notification no longer say acceptance never confirms
--    a date. Saved estimates keep their own terms.
begin;

create or replace function rebel_move_private.set_estimate_proposal(p_estimate_id uuid, p_date date, p_start time, p_end time,
  p_arrival_start time, p_arrival_end time, p_worker_ids uuid[], p_truck_id uuid,
  p_end_date date default null, p_return_date date default null) returns void
language plpgsql security definer set search_path='' as $$
declare e public.estimates%rowtype; end_day date := coalesce(p_end_date, p_date);
begin
  perform rebel_move_private.require_active_account();
  if not rebel_move_private.is_admin() then raise exception 'Administrator required' using errcode = '42501'; end if;
  select * into e from public.estimates where id = p_estimate_id for update;
  if not found or e.status <> 'draft' then
    raise exception 'Only a draft estimate can carry a proposed appointment' using errcode = '22023'; end if;
  if p_date is null then
    delete from public.estimate_proposals where estimate_id = p_estimate_id;
    update public.estimates set proposed_date = null, proposed_arrival_start = null, proposed_arrival_end = null where id = p_estimate_id;
    return;
  end if;
  if p_date < (now() at time zone 'America/Chicago')::date or p_start is null or p_end is null
     or (p_arrival_end is not null and p_date + p_arrival_end <= (now() at time zone 'America/Chicago'))
     or p_arrival_start is null or p_arrival_end is null or p_arrival_start < p_start or p_arrival_start >= p_arrival_end
     or (end_day = p_date and (p_start >= p_end or p_arrival_end > p_end))
     or end_day < p_date or end_day - p_date > 30
     or (p_return_date is null and end_day <> p_date)
     or (p_return_date is not null and (p_return_date < end_day or p_return_date - p_date > 30))
     or p_worker_ids is null or cardinality(p_worker_ids) < 1 or array_ndims(p_worker_ids) <> 1
     or exists (select 1 from unnest(p_worker_ids) as x(id) where id is null)
     or (select count(distinct id) from unnest(p_worker_ids) as x(id)) <> cardinality(p_worker_ids) then
    raise exception 'Provide a future interval, an arrival window on the first day and a crew' using errcode = '22023'; end if;
  if not rebel_move_private.slot_free(p_date, p_start, end_day, p_end, p_return_date, p_worker_ids, p_truck_id) then
    raise exception 'The crew or truck is unavailable or booked at that time' using errcode = '22023'; end if;
  insert into public.estimate_proposals(estimate_id, scheduled_date, start_time, end_time, end_date, return_date,
    arrival_start, arrival_end, worker_ids, truck_id, day_jobs, proposed_by)
  values (p_estimate_id, p_date, p_start, p_end, end_day, p_return_date, p_arrival_start, p_arrival_end, p_worker_ids, p_truck_id,
    rebel_move_private.resource_day_jobs(p_date, coalesce(p_return_date, end_day), p_worker_ids, p_truck_id, e.request_id), auth.uid())
  on conflict (estimate_id) do update set scheduled_date = excluded.scheduled_date, start_time = excluded.start_time,
    end_time = excluded.end_time, end_date = excluded.end_date, return_date = excluded.return_date,
    arrival_start = excluded.arrival_start, arrival_end = excluded.arrival_end,
    worker_ids = excluded.worker_ids, truck_id = excluded.truck_id, day_jobs = excluded.day_jobs,
    proposed_by = excluded.proposed_by, created_at = now();
  update public.estimates set proposed_date = p_date, proposed_arrival_start = p_arrival_start,
    proposed_arrival_end = p_arrival_end where id = p_estimate_id;
end $$;

create or replace function rebel_move_private.accept_estimate(p_estimate_id uuid) returns text
language plpgsql security definer set search_path='' as $$
declare e public.estimates%rowtype; p public.estimate_proposals%rowtype; job_id uuid := gen_random_uuid();
begin
  perform rebel_move_private.decide_estimate(p_estimate_id, 'accepted');
  select * into e from public.estimates where id = p_estimate_id;
  select * into p from public.estimate_proposals where estimate_id = p_estimate_id;
  -- A proposal whose arrival window has already ended cannot be booked.
  if not found or p.scheduled_date + p.arrival_end <= (now() at time zone 'America/Chicago') then return 'accepted'; end if;
  perform 1 from public.profiles where id = any(p.worker_ids) order by id for update;
  perform 1 from public.trucks where id = p.truck_id for update;
  if exists (select 1 from public.jobs where request_id = e.request_id)
     or not rebel_move_private.slot_free(p.scheduled_date, p.start_time, p.end_date, p.end_time, p.return_date, p.worker_ids, p.truck_id)
     or exists (select 1 from jsonb_each_text(rebel_move_private.resource_day_jobs(p.scheduled_date, coalesce(p.return_date, p.end_date),
                  p.worker_ids, p.truck_id, e.request_id)) as now_jobs(id, revision)
                where p.day_jobs->>now_jobs.id is distinct from now_jobs.revision) then
    return 'accepted';
  end if;
  insert into public.jobs(id, request_id, estimate_id, scheduled_date, start_time, end_time, end_date, return_date, arrival_start, arrival_end, truck_id)
  values (job_id, e.request_id, e.id, p.scheduled_date, p.start_time, p.end_time, p.end_date, p.return_date, p.arrival_start, p.arrival_end, p.truck_id);
  insert into public.job_workers(job_id, worker_id) select job_id, id from unnest(p.worker_ids) as x(id);
  insert into public.job_events(job_id, actor_id, action, details)
  values (job_id, p.proposed_by, 'scheduled', jsonb_build_object('date', p.scheduled_date, 'start', p.start_time,
    'end', p.end_time, 'end_date', p.end_date, 'return_date', p.return_date, 'arrival_start', p.arrival_start,
    'arrival_end', p.arrival_end, 'truck_id', p.truck_id, 'worker_ids', p.worker_ids, 'revision', 1, 'booked_on_acceptance', true));
  return 'booked';
end $$;

create or replace function public.notification_snapshot(p_unread boolean default false,p_page integer default 1) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare result jsonb;actor_role text;
begin
 if not rebel_move_private.active_account() then raise exception 'Active account required' using errcode='42501';end if;
 if p_unread is null or p_page is null or p_page not between 1 and 1000000 then raise exception 'Invalid notification filters' using errcode='22023';end if;
 select role into actor_role from public.profiles where id=auth.uid();
 with visible as (select * from public.notifications),
 page_rows as (select * from visible where not p_unread or read_at is null order by created_at desc,id desc limit 20 offset (p_page-1)*20),
 items as (select n.id,n.kind,n.created_at,n.read_at,
  case when n.kind in ('estimate-published','estimate-declined') then 'estimate' when n.kind='message' then 'conversation' when actor_role='customer' then 'move' else 'job' end as target_kind,
  case when n.kind in ('estimate-published','estimate-declined') then n.estimate_id when n.kind='message' then n.conversation_id when actor_role='customer' then j.request_id else n.job_id end as target_id,
  case when n.kind='estimate-published' then 'Estimate ready to review'
   when n.kind='estimate-declined' then case when e.decline_reason is null or e.decline_reason='not-moving'
     then 'Customer declined an estimate' else 'Customer requested estimate changes' end
   when n.kind='job-scheduled' then 'Move scheduled'
   when n.kind='job-updated' then 'Appointment or team updated'
   when n.kind='crew-on-the-way' then 'Your crew is on the way'
   when n.kind='crew-arrived' then 'Your crew has arrived'
   when n.kind='delivery-photos' then 'Delivery photos added'
   when c.kind='move-team' then 'New team message'
   when c.kind='customer-support' and m.sender_id=c.owner_id then 'New customer message'
   when c.kind='worker-support' and m.sender_id=c.owner_id then 'New worker message'
   else 'New company message' end as title,
  case when n.kind='message' then case when c.kind='move-team' then 'Move-team conversation' else 'Company support' end
   when n.kind='estimate-published' then case when e.proposed_date is not null
     then 'Includes a proposed appointment you can book' else 'Acceptance does not confirm your moving date' end
   when n.kind='estimate-declined' then case e.decline_reason
     when 'price' then 'Reason: the price is too high'
     when 'date' then 'Reason: the date or timing does not work'
     when 'scope' then 'Reason: items or services need changes'
     when 'not-moving' then 'Reason: no longer moving'
     when 'other' then 'Reason: other (see the note)'
     else 'Review the estimate and follow up' end
   when n.kind in ('crew-on-the-way','crew-arrived') then 'Follow progress on your move page'
   when n.kind='delivery-photos' then 'Review the delivery condition photos'
   else 'Review the latest appointment details' end as detail
  from page_rows n left join public.jobs j on j.id=n.job_id
  left join public.estimates e on e.id=n.estimate_id
  left join public.conversations c on c.id=n.conversation_id left join public.messages m on m.id=n.message_id)
 select jsonb_build_object('items',coalesce((select jsonb_agg(to_jsonb(i) order by i.created_at desc,i.id desc) from items i),'[]'::jsonb),
  'total',(select count(*) from visible where not p_unread or read_at is null),
  'unread',(select count(*) from visible where read_at is null),
  'through',(select id from visible order by created_at desc,id desc limit 1)) into result;
 return result;
end $$;

alter table public.pricing_settings alter column default_terms set default
  'These terms are not a binding quote. No payment is collected. Acceptance books a proposed appointment only when this estimate shows one and the crew and truck are still free; otherwise an admin schedules the move and assigns resources.';
update public.pricing_settings set default_terms =
  'These terms are not a binding quote. No payment is collected. Acceptance books a proposed appointment only when this estimate shows one and the crew and truck are still free; otherwise an admin schedules the move and assigns resources.'
where default_terms = 'These terms are not a binding quote. No payment is collected. Acceptance does not confirm a date; an admin must schedule the move and assign resources.';

commit;
