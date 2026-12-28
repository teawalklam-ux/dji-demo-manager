-- The edge writer is append-only. Never store URLs, recipients or raw failures.
create table public.overdue_run_receipts (
  run_id uuid primary key,
  created_at timestamptz not null default now(),
  total integer not null check (total >= 0),
  channel text not null check (channel in ('no_recipients','disabled','unconfigured','settings_error','failed','delivered','job_error')),
  inbox text not null check (inbox in ('recorded','failed','no_recipients','unknown'))
);
alter table public.overdue_run_receipts enable row level security;
revoke all on public.overdue_run_receipts from public, anon, authenticated, service_role;
grant insert on public.overdue_run_receipts to service_role;
create index overdue_receipt_latest on public.overdue_run_receipts(created_at desc);

create function public.operations_health() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare schedule jsonb;
begin
  if not exists (select 1 from public.profiles where id=auth.uid() and status='active'
                 and role in ('admin','super_admin')) then
    raise exception '禁止访问' using errcode='42501';
  end if;
  if to_regclass('cron.job') is not null and to_regclass('cron.job_run_details') is not null then
    select jsonb_build_object('active',bool_or(j.active),
      'success',max(r.start_time) filter(where r.status='succeeded'),
      'failed',max(r.start_time) filter(where r.status='failed'))
    into schedule from cron.job j left join cron.job_run_details r on j.jobid=r.jobid
      and r.start_time>now()-interval '7 days' where j.jobname='check-overdue-daily';
  end if;
  return jsonb_build_object(
    'schedule',schedule, 'checked',now(),
    'inventory',to_regprocedure('public.get_items_page_v2(text,uuid,text,integer,integer,text,text)') is not null,
    'enabled',(select overdue_wecom_notify from public.system_settings where id is true),
    'receipt',(select jsonb_build_object('time',created_at,'total',total,'channel',channel,'inbox',inbox)
               from public.overdue_run_receipts order by created_at desc limit 1),
    'reservation',(select jsonb_build_object(
      'pending',count(*) filter(where wecom_status in ('pending','processing')),
      'failed',count(*) filter(where wecom_status='failed'),
      'partial',count(*) filter(where wecom_status='partial'),
      'sent',count(*) filter(where wecom_status='sent' and delivered_at>now()-interval '24 hours'),
      'last',max(delivered_at),
      'reason',max(case when last_error ilike '%mobile%' then '缺少接收号码'
                       when last_error ilike '%WeCom rejected%' then '企微拒收'
                       else '投递异常' end) filter(where wecom_status='failed'))
      from public.reservation_events),
    'archive',(select jsonb_build_object(
      'pending',count(*) filter(where status in ('pending','leased','deleting')),
      'failed',count(*) filter(where status='failed'),
      'reason',max(case when last_error ilike '%hash%' or last_error ilike '%sha256%' then '文件校验异常'
                       when last_error ilike '%timeout%' then '连接超时' else '归档异常' end) filter(where status='failed'),
      'late',count(*) filter(where status in ('pending','failed','leased')
        and coalesce(next_attempt_at,created_at)<=now()
        and coalesce(lease_expires_at,'-infinity'::timestamptz)<=now()
        and created_at<now()-interval '1 hour'),
      'last',max(verified_at))
      from public.return_photo_archive_jobs)
  );
end $$;
revoke all on function public.operations_health() from public, anon;
grant execute on function public.operations_health() to authenticated;
