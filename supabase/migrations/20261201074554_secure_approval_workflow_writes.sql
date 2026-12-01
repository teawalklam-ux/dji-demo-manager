-- Application writes to these records run in the checked workflow functions.
-- The existing column-level UPDATE for requester cancellation is preserved.
revoke insert, update, delete, truncate on public.approval_records from public, anon, authenticated;
revoke insert, delete, truncate on public.borrow_requests from public, anon, authenticated;
drop policy if exists "审批人可创建审批记录" on public.approval_records;
drop policy if exists "管理员可删除审批记录" on public.approval_records;
drop policy if exists "用户可创建申请" on public.borrow_requests;
drop policy if exists "管理员可删除借用申请" on public.borrow_requests;

-- Preserve the evidence even for an eligible cleanup. The snapshot and parent
-- deletion commit or roll back together, before the foreign key cascades.
create table private.borrow_request_deletion_audit (
  id bigint generated always as identity primary key,
  request_id uuid not null,
  request_number text not null,
  borrow_type text not null,
  request_status text not null,
  deleted_by uuid,
  deleted_at timestamptz not null default now(),
  approval_steps jsonb not null
);
revoke all on private.borrow_request_deletion_audit from public, anon, authenticated;

create function private.audit_borrow_request_deletion()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into private.borrow_request_deletion_audit (
    request_id, request_number, borrow_type, request_status, deleted_by, approval_steps
  )
  select old.id, old.request_number, old.borrow_type, old.status, auth.uid(),
    coalesce(jsonb_agg(to_jsonb(step) order by step.step_level, step.id), '[]'::jsonb)
  from public.approval_records as step where step.request_id = old.id;
  return old;
end;
$$;
revoke all on function private.audit_borrow_request_deletion() from public, anon, authenticated;
create trigger audit_borrow_request_deletion before delete on public.borrow_requests
  for each row execute function private.audit_borrow_request_deletion();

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

  if p_record_id is null then
    raise exception '请刷新页面并选择当前审批步骤' using errcode = '22023';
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
    and id = p_record_id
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

-- The old signature cannot identify the step the operator saw.
create or replace function public.process_approval(
  p_request_id uuid, p_action text, p_comment text default null, p_approver_id uuid default null
) returns uuid language plpgsql security invoker set search_path = '' as $$
begin
  raise exception '审批页面版本已更新，请刷新后重新选择审批步骤' using errcode = '22023';
end;
$$;
revoke all on function public.process_approval(uuid, text, text, uuid) from public, anon;
grant execute on function public.process_approval(uuid, text, text, uuid) to authenticated;
revoke execute on function private.process_approval(uuid, text, text, uuid)
  from public, anon, authenticated, service_role;

-- Replace the old series of client deletes with an atomic inventory operation.
-- Foreign keys from request headers, multi-item lines and loans protect history.
revoke delete, truncate on public.items, public.borrow_records, public.stock_movements
  from public, anon, authenticated;

create function private.delete_unused_item(p_item_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.profiles
  where id = auth.uid() and status = 'active' and role in ('admin', 'super_admin') for share;
  if not found then
    raise exception '仅启用的管理员可删除样机' using errcode = '42501';
  end if;

  perform 1 from public.items where id = p_item_id for update;
  if not found then
    raise exception '样机不存在' using errcode = 'P0002';
  end if;
  delete from public.stock_movements where item_id = p_item_id;
  delete from public.items where id = p_item_id;
exception when foreign_key_violation then
  raise exception '该样机有关联业务记录，无法删除' using errcode = '23503';
end;
$$;
create function public.delete_unused_item(p_item_id uuid)
returns void language sql security invoker set search_path = '' as $$
  select private.delete_unused_item(p_item_id);
$$;
revoke all on function private.delete_unused_item(uuid), public.delete_unused_item(uuid)
  from public, anon, service_role;
grant execute on function private.delete_unused_item(uuid), public.delete_unused_item(uuid)
  to authenticated;

notify pgrst, 'reload schema';
