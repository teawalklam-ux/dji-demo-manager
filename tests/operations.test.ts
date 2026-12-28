import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'

test('operations health requires active administrators, separates delivery and scheduling, omits raw errors', async () => {
  const db = new PGlite()
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema auth; create function auth.uid() returns uuid language sql as $$select md5('user')::uuid$$;
      create table profiles(id uuid,role text,status text);
      insert into profiles values(auth.uid(),'user','active');
      create table system_settings(id boolean,overdue_wecom_notify boolean);
      insert into system_settings values(true,false);
      create table reservation_events(wecom_status text,delivered_at timestamptz,last_error text);
      insert into reservation_events values('failed',null,'private mobile value'),('sent',now(),null);
      create table return_photo_archive_jobs(status text,verified_at timestamptz,last_error text,
        next_attempt_at timestamptz,created_at timestamptz,lease_expires_at timestamptz);
      insert into return_photo_archive_jobs values('failed',null,'private hash value',now(),now()-interval '2 hours',null);
    `)
    await db.exec(readFileSync('supabase/migrations/20261210000200_operations_health.sql','utf8'))
    for (const role of ['user','approver','admin','super_admin']) {
      await db.exec("update profiles set role='"+role+"'; set role authenticated")
      const health = () => db.query<{h:{archive:{late:number};reservation:{sent:number};receipt:unknown}}>('select operations_health() h')
      await assert.rejects(db.query('select * from overdue_run_receipts'))
      if (role.includes('admin')) {
        const {h} = (await health()).rows[0]
        assert.equal(h.archive.late,1)
        assert.equal(h.reservation.sent,1)
        assert.equal(h.receipt,null)
        assert.doesNotMatch(JSON.stringify(h),/private/)
      } else await assert.rejects(health(),/禁止访问/)
      await db.exec('reset role')
    }
    await db.exec("update profiles set status='disabled'")
    await assert.rejects(db.query('select operations_health()'),/禁止访问/)
  } finally { await db.close() }
})
