-- Run through existing approved database access. Emits counts/times only.
with archive as (
  select count(*) filter (
           where status in ('pending', 'failed', 'leased')
             and coalesce(next_attempt_at, created_at) <= now()
             and coalesce(lease_expires_at, '-infinity'::timestamptz) <= now()
             and created_at < now() - interval '1 hour'
         ) as archive_over_one_hour,
         max(verified_at) as archive_last_verified
  from public.return_photo_archive_jobs
), reminders as (
  select coalesce(bool_or(j.active), false) as reminder_cron_active,
         max(r.start_time) filter (where r.status='succeeded') as reminder_last_cron_success
  from cron.job j
  left join cron.job_run_details r on j.jobid=r.jobid and r.start_time>now()-interval '7 days'
  where j.jobname='check-overdue-daily'
)
select a.*, r.*,
       (select overdue_wecom_notify from public.system_settings where id is true) as reminder_wecom_enabled
from archive a cross join reminders r;
