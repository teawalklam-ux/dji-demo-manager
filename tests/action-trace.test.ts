import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'

test('current step relation, action identity, retries and administrative reads',async ()=>{
  const db = new PGlite()
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema private; create schema auth; create function auth.uid() returns uuid language sql as $$select md5('user')::uuid$$;
      create table profiles(id uuid,role text,status text);
      insert into profiles values(auth.uid(),'user','active');
      create table borrow_requests(id uuid,status text);
      create table approval_records(id uuid,request_id uuid,approver_id uuid,step_level int,acted_at timestamptz,action text);
      create table borrow_records(id uuid,request_id uuid,status text);
      create table return_photo_archive_jobs(id uuid,request_id uuid,status text);
      create table reservation_events(id uuid,borrow_request_id uuid,wecom_status text);
      create table overdue_notifications(id uuid,borrow_record_id uuid,notification_type text);
      insert into borrow_requests values(md5('req')::uuid,'pending');
      insert into approval_records values(md5('a')::uuid,md5('req')::uuid,md5('other')::uuid,1,null,null),
        (md5('b')::uuid,md5('req')::uuid,auth.uid(),2,null,null);
    `)
    await db.exec(readFileSync('supabase/migrations/20261210000300_action_trace.sql','utf8'))
    const current = async ()=>(await db.query('select current_approval_ids()')).rows.length
    assert.equal(await current(),0)
    await db.exec("update profiles set role='approver'")
    assert.equal(await current(),0)
    await db.exec("update approval_records set action='approved',acted_at=now() where step_level=1")
    assert.equal(await current(),1)
    await db.exec(`begin;
      update approval_records set action='approved',acted_at=now() where step_level=2;
      insert into borrow_records values(md5('r')::uuid,md5('req')::uuid,'active');
      insert into overdue_notifications values(gen_random_uuid(),md5('r')::uuid,'push');
      commit;`)
    const trace = async ()=>(await db.query<{action_id:string;parent_id:string}>("select * from request_action_trace(md5('req')::uuid)")).rows
    assert.equal((await trace()).length,0)
    await db.exec("update profiles set role='admin'")
    const first = await trace()
    assert.equal(first.length,4)
    assert.equal(new Set(first.map(r=>r.action_id)).size,2)
    await db.exec("insert into return_photo_archive_jobs values(gen_random_uuid(),md5('req')::uuid,'pending')")
    await db.exec("update return_photo_archive_jobs set status='failed'")
    await db.exec("update return_photo_archive_jobs set status='failed'")
    await db.exec("update return_photo_archive_jobs set status='leased'")
    const last = await trace()
    assert.equal(last.length,7)
    assert.equal(last[0].parent_id,last[1].action_id)
    assert.notEqual(last[0].action_id,last[1].action_id)
    await db.exec("update profiles set role='super_admin',status='disabled'")
    assert.equal((await trace()).length,0)
  } finally { await db.close() }
})
