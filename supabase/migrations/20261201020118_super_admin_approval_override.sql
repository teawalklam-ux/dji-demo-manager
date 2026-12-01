-- Keep the assigned approver on the step. Actor ID and name are snapshots
-- so later account changes cannot alter the attribution of a delegated decision.
alter table public.approval_records
  add column override_actor_id uuid,
  add column override_actor_name text,
  add constraint approval_override_evidence check (
    (override_actor_id is null and override_actor_name is null) or
    (override_actor_id is not null and override_actor_name is not null and
     comment is not null and comment ~ '[^[:space:]]' and acted_at is not null)
  );

-- Only the database approval function may supply override evidence.
create policy approval_override_insert_guard on public.approval_records
  as restrictive for insert to authenticated
  with check (override_actor_id is null and override_actor_name is null);

create or replace function private.process_approval_step(
  p_request_id uuid,
  p_action text,
  p_comment text,
  p_record_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_record public.approval_records%rowtype;
  v_approver_id uuid := auth.uid();
  v_override_actor_id uuid;
  v_override_actor_name text;
  v_current_step integer;
  v_is_final boolean;
  v_requester_id uuid;
  v_request_number text;
  v_request_status text;
  v_borrow_type text;
  v_next_approver_id uuid;
  v_activated boolean := false;
begin
  perform private.require_current_user_active();
  if v_approver_id is null or p_action is null or p_action not in ('approved', 'rejected') then
    raise exception 'Invalid approval request';
  end if;

  select request.requester_id, request.request_number, request.status, request.borrow_type
  into v_requester_id, v_request_number, v_request_status, v_borrow_type
  from public.borrow_requests as request
  where request.id = p_request_id
  for update;

  if not found then
    raise exception 'Borrow request was not found';
  end if;

  if v_request_status not in ('pending', 'partially_approved', 'renewal_requested') then
    raise exception 'This approval flow is no longer pending' using errcode = '22023';
  end if;

  select min(step_level)
  into v_current_step
  from public.approval_records
  where request_id = p_request_id
    and acted_at is null;

  select *
  into v_record
  from public.approval_records
  where request_id = p_request_id
    and ((p_record_id is null and approver_id = v_approver_id) or id = p_record_id)
    and step_level = v_current_step
    and acted_at is null
  for update;

  if not found then
    raise exception '当前审批步骤已变化或未分配给你，请刷新后重试'
      using errcode = '42501';
  end if;

  if v_record.approver_id is distinct from v_approver_id then
    select id, coalesce(nullif(display_name, ''), id::text)
    into v_override_actor_id, v_override_actor_name
    from public.profiles
    where id = v_approver_id and role = 'super_admin' and status = 'active'
    for share;

    if not found then
      raise exception '仅超级管理员可代审' using errcode = '42501';
    end if;
    p_comment := regexp_replace(p_comment, '^[[:space:]]+|[[:space:]]+$', '', 'g');
    if nullif(p_comment, '') is null then
      raise exception '超管审批必须填写代审原因' using errcode = '22023';
    end if;
  end if;

  update public.approval_records
  set action = p_action, comment = p_comment, acted_at = now(),
      override_actor_id = v_override_actor_id, override_actor_name = v_override_actor_name
  where id = v_record.id;

  if p_action = 'rejected' then
    update public.approval_records
    set action = 'cancelled', acted_at = now()
    where request_id = p_request_id and acted_at is null;

    update public.borrow_request_items
    set status = 'cancelled', updated_at = now()
    where request_id = p_request_id and status in ('pending', 'reserved');

    update public.borrow_requests
    set status = 'rejected', rejection_reason = p_comment, updated_at = now()
    where id = p_request_id;

    insert into public.overdue_notifications (
      borrow_record_id, borrower_id, notification_type, notification_category,
      recipient_id, borrow_request_id, message, is_read
    ) values (
      null, v_requester_id, 'push', 'approval', v_requester_id, p_request_id,
      '审批已拒绝：' || v_request_number, false
    );

    return v_record.id;
  end if;

  v_is_final := not exists (
    select 1
    from public.approval_records
    where request_id = p_request_id
      and acted_at is null
      and id <> v_record.id
  );

  if v_is_final then
    if v_borrow_type = 'transfer' then
      v_activated := private.finalize_transfer_request(p_request_id);
    else
      perform public.reserve_borrow_request(p_request_id);
      v_activated := private.activate_borrow_request_if_due(
        p_request_id,
        (now() at time zone 'Asia/Shanghai')::date
      );
    end if;

    insert into public.overdue_notifications (
      borrow_record_id, borrower_id, notification_type, notification_category,
      recipient_id, borrow_request_id, message, is_read
    ) values (
      null,
      v_requester_id,
      'push',
      'approval',
      v_requester_id,
      p_request_id,
      case
        when v_borrow_type = 'transfer' and v_activated then '转借审批通过，设备已完成交接：'
        when v_borrow_type = 'transfer' then '转借申请因设备状态变化自动失效：'
        when v_activated then '审批通过，样机已出借：'
        else '审批通过，样机已预约：'
      end || v_request_number,
      false
    );
  else
    update public.borrow_requests
    set status = 'partially_approved', updated_at = now()
    where id = p_request_id;

    select approver_id
    into v_next_approver_id
    from public.approval_records
    where request_id = p_request_id
      and acted_at is null
    order by step_level
    limit 1;

    if v_next_approver_id is not null then
      insert into public.overdue_notifications (
        borrow_record_id, borrower_id, notification_type, notification_category,
        recipient_id, borrow_request_id, message, is_read
      ) values (
        null, v_requester_id, 'push', 'approval', v_next_approver_id,
        p_request_id, '新审批申请：' || v_request_number, false
      );
    end if;
  end if;

  return v_record.id;
end;
$function$;

-- Older clients can still act on a step assigned to their signed-in user.
create or replace function private.process_approval(
  p_request_id uuid, p_action text, p_comment text default null, p_approver_id uuid default null
) returns uuid language plpgsql security definer set search_path = '' as $$
begin
  if p_approver_id is not null and p_approver_id is distinct from auth.uid() then
    raise exception 'Approver identity does not match the signed-in user' using errcode = '42501';
  end if;
  return private.process_approval_step(p_request_id, p_action, p_comment, null);
end;
$$;

create function public.process_approval_step(
  p_request_id uuid, p_action text, p_comment text, p_record_id uuid
) returns uuid language sql security invoker set search_path = '' as $$
  select private.process_approval_step(p_request_id, p_action, p_comment, p_record_id);
$$;

revoke all on function private.process_approval_step(uuid, text, text, uuid),
  public.process_approval_step(uuid, text, text, uuid) from public, anon, service_role;
grant execute on function private.process_approval_step(uuid, text, text, uuid),
  public.process_approval_step(uuid, text, text, uuid) to authenticated;

create or replace function private.get_current_approval_progress(p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_role text;
  v_request_status text;
  v_current record;
  v_previous record;
begin
  if v_user_id is null then
    raise exception 'Login required' using errcode = '42501';
  end if;

  select profile.role into v_role
  from public.profiles as profile
  where profile.id = v_user_id;

  select request.status into v_request_status
  from public.borrow_requests as request
  where request.id = p_request_id;

  if v_request_status not in ('pending', 'partially_approved', 'renewal_requested') then
    raise exception 'This approval flow is no longer pending' using errcode = '22023';
  end if;

  select
    approval.step_level,
    approval.approver_id,
    approver.display_name,
    coalesce(
      approval.step_label,
      step ->> 'label',
      format('第 %s 级审批', approval.step_level)
    ) as step_label
  into v_current
  from public.approval_records as approval
  join public.profiles as approver on approver.id = approval.approver_id
  left join public.approval_chains as chain on chain.id = approval.chain_id
  left join lateral jsonb_array_elements(chain.steps) as step
    on (step ->> 'level')::integer = approval.step_level
  where approval.request_id = p_request_id
    and approval.acted_at is null
  order by approval.step_level
  limit 1;

  if not found then
    raise exception 'No pending approval step was found' using errcode = '22023';
  end if;

  if v_role not in ('super_admin', 'admin') and v_current.approver_id <> v_user_id then
    raise exception 'You are not the current approver for this request' using errcode = '42501';
  end if;

  select
    approval.step_level,
    approval.action,
    approval.comment,
    approval.acted_at,
    coalesce('超管审批 · ' || approval.override_actor_name, approver.display_name) as display_name
  into v_previous
  from public.approval_records as approval
  left join public.profiles as approver on approver.id = approval.approver_id
  where approval.request_id = p_request_id
    and approval.step_level < v_current.step_level
    and approval.acted_at is not null
  order by approval.step_level desc
  limit 1;

  return jsonb_build_object(
    'current_step', jsonb_build_object(
      'step_level', v_current.step_level,
      'approver_id', v_current.approver_id,
      'approver_name', v_current.display_name,
      'step_label', v_current.step_label
    ),
    'previous_step', case when v_previous.step_level is null then null else jsonb_build_object(
      'step_level', v_previous.step_level,
      'approver_name', v_previous.display_name,
      'action', v_previous.action,
      'comment', v_previous.comment,
      'acted_at', v_previous.acted_at
    ) end
  );
end;
$function$;
