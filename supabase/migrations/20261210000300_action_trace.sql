-- Evaluate the first open level before filtering by assignee.
create function public.current_approval_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select a.id from public.approval_records a
  join public.borrow_requests r on r.id=a.request_id
  join public.profiles p on p.id=auth.uid() and p.status='active'
  where r.status in ('pending','partially_approved','renewal_requested')
    and (a.approver_id=p.id or p.role in ('admin','super_admin'))
    and a.acted_at is null
    and not exists(select 1 from public.approval_records b where b.request_id=a.request_id
                   and b.acted_at is null and b.step_level<a.step_level)
$$;
revoke all on function public.current_approval_ids() from public,anon;
grant execute on function public.current_approval_ids() to authenticated;

-- A single transaction may touch many requests. Group by transaction AND request.
-- Keep identifiers and state transitions only. No photos, messages, contacts or comments.
create table private.business_events (
  seq bigint generated always as identity primary key,
  created_at timestamptz not null default clock_timestamp(),
  tx xid8 not null default pg_current_xact_id(),
  request_id uuid not null,
  action_id uuid not null,
  parent_id uuid,
  actor_id uuid,
  resource text not null,
  row_id uuid not null,
  state text not null
);
create index business_request_events on private.business_events(request_id,seq desc);
create index business_row_events on private.business_events(resource,row_id,seq desc);
create index business_tx_events on private.business_events(tx,request_id);
revoke all on private.business_events from public,anon,authenticated,service_role;

create function private.trace_business_change() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  payload jsonb := to_jsonb(new);
  v_request uuid;
  v_action uuid;
  v_parent uuid;
  v_state text;
begin
  v_state := coalesce(payload->>tg_argv[0],'created');
  if tg_op='UPDATE' and (to_jsonb(old)->>tg_argv[0]) is not distinct from (payload->>tg_argv[0]) then
    return new;
  end if;
  v_request := case when tg_table_name='borrow_requests' then new.id
    else coalesce(payload->>'request_id',payload->>'borrow_request_id')::uuid end;
  if v_request is null and payload->>'borrow_record_id' is not null then
    select request_id into v_request from public.borrow_records where id=(payload->>'borrow_record_id')::uuid;
  end if;
  if v_request is null then return new; end if;
  select action_id,parent_id into v_action,v_parent from private.business_events
    where request_id=v_request and tx=pg_current_xact_id() order by seq desc limit 1;
  if v_action is null then
    v_action := gen_random_uuid();
    select action_id into v_parent from private.business_events
      where request_id=v_request and resource=tg_table_name and row_id=new.id order by seq desc limit 1;
    if v_parent is null then
      select action_id into v_parent from private.business_events
        where request_id=v_request and resource in ('borrow_records','approval_records','borrow_requests')
        order by seq desc limit 1;
    end if;
  end if;
  insert into private.business_events(request_id,action_id,parent_id,actor_id,resource,row_id,state)
    values(v_request,v_action,v_parent,auth.uid(),tg_table_name,new.id,v_state);
  return new;
end $$;
revoke all on function private.trace_business_change() from public,anon,authenticated,service_role;
create trigger audit_borrow_requests after insert or update of status on public.borrow_requests
  for each row execute function private.trace_business_change('status');
create trigger audit_approval_records after insert or update of action on public.approval_records
  for each row execute function private.trace_business_change('action');
create trigger audit_borrow_records after insert or update of status on public.borrow_records
  for each row execute function private.trace_business_change('status');
create trigger audit_return_photo_archive_jobs after insert or update of status on public.return_photo_archive_jobs
  for each row execute function private.trace_business_change('status');
create trigger audit_reservation_events after insert or update of wecom_status on public.reservation_events
  for each row execute function private.trace_business_change('wecom_status');
create trigger audit_overdue_notifications after insert or update of notification_type on public.overdue_notifications
  for each row execute function private.trace_business_change('notification_type');

create function public.request_action_trace(p_request_id uuid)
returns table(action_id uuid,parent_id uuid,resource text,state text,created_at timestamptz)
language sql stable security definer set search_path='' as $$
  select e.action_id,e.parent_id,e.resource,e.state,e.created_at from private.business_events e
    where e.request_id=p_request_id and exists(select 1 from public.profiles p
      where p.id=auth.uid() and p.status='active' and p.role in ('admin','super_admin'))
    order by e.seq desc limit 100
$$;
revoke all on function public.request_action_trace(uuid) from public,anon;
grant execute on function public.request_action_trace(uuid) to authenticated;

-- Return a typed relation for PostgREST embedding, still subject to caller RLS.
create function public.current_approval_rows() returns setof public.approval_records
language sql stable security invoker set search_path='' as $$
  select a.* from public.approval_records a where a.id in (select public.current_approval_ids())
$$;
revoke all on function public.current_approval_rows() from public,anon;
grant execute on function public.current_approval_rows() to authenticated;
