import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'

test('super-admin decisions require the current step and a reason and preserve both identities', async () => {
  const db = new PGlite()
  const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`
  const [admin, assignee, other, request, first, second] = [1, 2, 3, 4, 5, 6].map(id)
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema auth; create schema private;
      create function auth.uid() returns uuid language sql stable as
        $$ select nullif(current_setting('test.actor', true), '')::uuid $$;
      create table profiles (id uuid primary key, role text, status text, display_name text);
      create function private.require_current_user_active() returns void language plpgsql as $$
      begin
        if not exists (select 1 from public.profiles where id = auth.uid() and status = 'active')
          then raise exception 'inactive'; end if;
      end; $$;
      create table borrow_requests (id uuid primary key, requester_id uuid, request_number text,
        status text, borrow_type text, rejection_reason text, updated_at timestamptz);
      create table approval_chains (id uuid, steps jsonb);
      create table approval_records (id uuid primary key, request_id uuid references borrow_requests on delete cascade, approver_id uuid,
        step_level int, step_label text, chain_id uuid, comment text, action text, acted_at timestamptz);
      create table items (id uuid primary key, status text, current_borrower_id uuid, updated_at timestamptz);
      create table borrow_request_items (request_id uuid references borrow_requests on delete cascade,
        item_id uuid references items, status text, updated_at timestamptz);
      create table borrow_records (id uuid primary key, request_id uuid references borrow_requests, item_id uuid references items, status text);
      create table stock_movements (item_id uuid references items, borrow_record_id uuid);
      create table return_photos (borrow_record_id uuid, storage_path text, photo_deleted_at timestamptz);
      alter table borrow_requests add column parent_request_id uuid;
      create table overdue_notifications (borrow_record_id uuid, borrower_id uuid, notification_type text,
        notification_category text, recipient_id uuid, borrow_request_id uuid, message text, is_read boolean);
      create table finalizations (kind text);
      create function private.finalize_transfer_request(uuid) returns boolean language sql as
        $$ insert into public.finalizations values ('transfer'); select true $$;
      create function public.reserve_borrow_request(uuid) returns void language sql as
        $$ insert into public.finalizations values ('reserve') $$;
      create function private.activate_borrow_request_if_due(uuid, date) returns boolean language sql as
        $$ insert into public.finalizations values ('activate'); select true $$;
      grant usage on schema private to authenticated;
      grant select, insert, delete on borrow_requests to authenticated;
      grant update (status, updated_at) on borrow_requests to authenticated;
      grant all on approval_records, items, stock_movements, borrow_records to authenticated;
    `)
    await db.exec(readFileSync(new URL('../supabase/migrations/20261201020118_super_admin_approval_override.sql', import.meta.url), 'utf8'))
    await db.exec(readFileSync(new URL('../supabase/migrations/20260722041710_admin_delete_test_or_cancelled_requests.sql', import.meta.url), 'utf8'))
    await db.exec(readFileSync(new URL('../supabase/migrations/20261201074554_secure_approval_workflow_writes.sql', import.meta.url), 'utf8'))
    await db.query("insert into profiles values ($1,'super_admin','active','超管甲'),($2,'approver','active','甲'),($3,'admin','active','乙')", [admin, assignee, other])
    await db.query("insert into borrow_requests values ($1,$2,'TEST','pending','transfer',null,null)", [request, assignee])
    await db.query('insert into approval_records (id,request_id,approver_id,step_level) values ($1,$3,$4,1),($2,$3,$4,2)', [first, second, request, assignee])
    async function signIn(actor: string) {
      await db.query("select set_config('test.actor', $1, false)", [actor])
    }
    function decide(step: string | null, action: string, reason: string | null) {
      return db.query('select public.process_approval_step($1,$2,$3,$4)', [request, action, reason, step])
    }
    await db.exec('set role authenticated')
    await signIn(other)
    for (const [table, privilege] of [
      ['borrow_requests', 'INSERT'], ['borrow_requests', 'DELETE'],
      ['approval_records', 'INSERT'], ['approval_records', 'UPDATE'], ['approval_records', 'DELETE'],
      ['private.borrow_request_deletion_audit', 'SELECT'], ['private.borrow_request_deletion_audit', 'DELETE'],
    ]) {
      assert.equal((await db.query('select has_table_privilege(current_user, $1, $2) as allowed', [table, privilege])).rows[0].allowed, false)
    }
    assert.equal((await db.query("select has_column_privilege(current_user,'borrow_requests','status','UPDATE') as allowed")).rows[0].allowed, true)
    await assert.rejects(decide(first, 'approved', '代审'), /仅超级管理员/)
    await signIn(admin)
    await assert.rejects(decide(second, 'approved', '提前处理'), /当前审批步骤/)
    await assert.rejects(decide(first, 'approved', ' \t\n '), /必须填写/)
    await assert.rejects(decide(first, 'rejected', null), /必须填写/)
    await db.exec('reset role')
    await db.query("update profiles set status='disabled' where id=$1", [admin])
    await assert.rejects(decide(first, 'approved', '原因'), /inactive/)
    await db.query("update profiles set status='active' where id=$1", [admin])
    await db.exec('set role authenticated')
    await decide(first, 'approved', '  已核对交接单  ')
    await assert.rejects(decide(first, 'approved', '重复提交'), /当前审批步骤/)
    await db.exec('reset role')
    assert.deepEqual((await db.query('select approver_id, override_actor_id, override_actor_name, comment, action from approval_records where id=$1', [first])).rows[0],
      { approver_id: assignee, override_actor_id: admin, override_actor_name: '超管甲', comment: '已核对交接单', action: 'approved' })
    assert.equal((await db.query('select status from borrow_requests')).rows[0].status, 'partially_approved')
    const progress = await db.query<{ result: { previous_step: { approver_name: string } } }>('select private.get_current_approval_progress($1) as result', [request])
    assert.equal(progress.rows[0].result.previous_step.approver_name, '超管审批 · 超管甲')
    for (const kind of ['transfer', 'customer']) {
      await db.exec('begin')
      await db.query('update borrow_requests set borrow_type=$1', [kind])
      await decide(second, 'approved', '确认完成')
      const calls = (await db.query('select kind from finalizations')).rows.map(row => row.kind)
      assert.deepEqual(calls, kind === 'transfer' ? ['transfer'] : ['reserve', 'activate'])
      await db.exec('rollback')
    }
    await db.exec('begin')
    await signIn(assignee)
    await db.exec('set local role authenticated')
    await assert.rejects(db.query("select public.process_approval($1,'approved',null,null)", [request]), /刷新/)
    await db.exec('rollback')
    await signIn(assignee)
    await assert.rejects(decide(null, 'approved', null), /选择当前审批步骤/)
    await db.exec('begin')
    await decide(second, 'approved', null)
    assert.deepEqual((await db.query('select action, override_actor_id from approval_records where id=$1', [second])).rows[0],
      { action: 'approved', override_actor_id: null })
    await db.exec('rollback')
    await signIn(admin)
    await decide(second, 'rejected', '交接信息不符')
    assert.deepEqual((await db.query('select action, override_actor_id, comment from approval_records where id=$1', [second])).rows[0],
      { action: 'rejected', override_actor_id: admin, comment: '交接信息不符' })
    await assert.rejects(decide(second, 'approved', '重复提交'), /no longer pending/)
    const item = id(7)
    await db.query('insert into items(id) values ($1)', [item])
    await db.query('insert into stock_movements(item_id) values ($1)', [item])
    await db.query('insert into borrow_request_items(request_id,item_id) values ($1,$2)', [request, item])
    await db.exec('set role authenticated')
    await signIn(assignee)
    await assert.rejects(db.query('select public.delete_unused_item($1)', [item]), /仅启用的管理员/)
    await signIn(other)
    await assert.rejects(db.query('select public.delete_unused_item($1)', [item]), /有关联业务记录/)
    assert.equal((await db.query('select * from stock_movements')).rows.length, 1)
    await assert.rejects(db.query('select public.delete_eligible_borrow_request($1)', [request]), /仅可删除/)
    await db.exec('reset role')
    await db.query("update borrow_requests set borrow_type='测试' where id=$1", [request])
    await db.exec('set role authenticated')
    await db.query('select public.delete_eligible_borrow_request($1)', [request])
    await db.query('select public.delete_unused_item($1)', [item])
    await db.exec('reset role')
    const audit = (await db.query('select * from private.borrow_request_deletion_audit')).rows[0]
    assert.equal(audit.deleted_by, other)
    assert.equal(audit.request_id, request)
    assert.equal(audit.approval_steps.length, 2)
    assert.equal(audit.approval_steps[1].override_actor_id, admin)
    assert.equal(audit.approval_steps[1].comment, '交接信息不符')
    assert.equal((await db.query('select * from approval_records')).rows.length, 0)
    assert.equal((await db.query('select * from items')).rows.length, 0)
    await db.exec('set role anon')
    await assert.rejects(decide(second, 'approved', '匿名'), /permission denied/)
  } finally {
    await db.close()
  }
})
