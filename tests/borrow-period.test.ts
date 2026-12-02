import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { getBorrowPeriodStatus } from '../src/lib/borrow-record.ts'

test('return deadline uses the Shanghai calendar and freezes completed loans', () => {
  const record = { status: 'active' as const, due_date: '2026-11-26' }
  assert.equal(getBorrowPeriodStatus(record, new Date('2026-11-25T15:59:59Z')).label, '借用中')
  assert.equal(getBorrowPeriodStatus(record, new Date('2026-11-25T16:00:00Z')).label, '今日应还')
  assert.equal(getBorrowPeriodStatus(record, new Date('2026-11-26T16:00:00Z')).overdueDays, 1)
  assert.equal(getBorrowPeriodStatus(record, new Date('2026-12-02T02:18:12Z')).overdueDays, 6)
  for (const status of ['returned', 'transferred', 'revoked', 'reserved'] as const) {
    assert.equal(getBorrowPeriodStatus({ ...record, status, overdue_days: 0 }).overdueDays, 0)
  }
})

test('late loan activation records the requested period and classifies all items atomically', async () => {
  const db = new PGlite()
  try {
    await db.exec(`
      create schema private;
      create table public.borrow_requests(id uuid primary key default gen_random_uuid(),request_number text,
        requester_id uuid default gen_random_uuid(), borrow_type text default 'customer',status text,
        expected_borrow_date date,expected_return_date date,actual_borrow_date date,actual_return_date date,
        updated_at timestamptz,invalidated_at timestamptz,invalidation_reason text);
      create table public.items(id uuid primary key default gen_random_uuid(),name text,status text,
        current_borrower_id uuid,updated_at timestamptz);
      create table public.borrow_request_items(id uuid primary key default gen_random_uuid(),request_id uuid,
        item_id uuid,status text,actual_borrow_date date,updated_at timestamptz);
      create table public.borrow_records(id uuid primary key default gen_random_uuid(),request_id uuid,request_item_id uuid,
        item_id uuid,borrower_id uuid,borrow_type text,borrow_date date,due_date date,return_date date,
        status text,overdue_days integer default 0);
      create table public.stock_movements(item_id uuid,movement_type text,borrow_record_id uuid,operator_id uuid,notes text);
    `)
    const source = readFileSync(new URL('../supabase/migrations/20260821023619_multi_item_transfer_workflow.sql', import.meta.url), 'utf8')
    const refresh = source.match(/create or replace function private\.refresh_borrow_request_status\([\s\S]*?\$function\$;/i)
    assert.ok(refresh)
    await db.exec(refresh[0])
    const migration = readFileSync(new URL('../supabase/migrations/20261202024857_apply_original_borrow_period_on_approval.sql', import.meta.url), 'utf8')
    await db.exec(`
      insert into borrow_requests(request_number,status,expected_borrow_date,expected_return_date,actual_borrow_date)
      select 'late', 'borrowed', d-11, d-6, d from (select (now() at time zone 'Asia/Shanghai')::date as d) clock;
      insert into items(status,current_borrower_id) select 'borrowed',requester_id from borrow_requests;
      insert into borrow_request_items(request_id,item_id,status,actual_borrow_date)
      select r.id,i.id,'borrowed',r.actual_borrow_date from borrow_requests r cross join items i;
      insert into borrow_records(request_id,request_item_id,item_id,borrower_id,borrow_date,due_date,status)
      select r.id,l.id,l.item_id,r.requester_id,r.actual_borrow_date,r.expected_return_date,'active'
      from borrow_requests r join borrow_request_items l on l.request_id=r.id;
    `)
    await db.exec(migration)
    assert.deepEqual((await db.query(`
      select b.status, b.overdue_days, b.borrow_date=r.expected_borrow_date and
        l.actual_borrow_date=b.borrow_date and r.actual_borrow_date=b.borrow_date as correct_start,
        r.status=i.status and i.status=b.status as consistent
      from borrow_records b join borrow_requests r on r.id=b.request_id
      join items i on i.id=b.item_id join borrow_request_items l on l.id=b.request_item_id
    `)).rows[0], {status:'overdue', overdue_days:6, correct_start:true, consistent:true})

    for (const [date, recordStatus, days] of [
      ['2026-11-20','reserved',0], ['2026-11-24','active',0],
      ['2026-11-26','active',0], ['2026-12-02','overdue',6],
    ] as const) {
      const request = (await db.query<{id:string}>(`insert into borrow_requests
        (request_number,status,expected_borrow_date,expected_return_date)
        values ('sample','approved','2026-11-21','2026-11-26') returning id`)).rows[0].id
      await db.query(`with stock as (insert into items(status) values ('in_stock'),('in_stock') returning id)
        insert into borrow_request_items(request_id,item_id,status) select $1,id,'reserved' from stock`, [request])
      const activate = () => db.query<{ok:boolean}>('select private.activate_borrow_request_if_due($1,$2) as ok',[request,date])
      assert.equal((await activate()).rows[0].ok, recordStatus !== 'reserved')
      assert.equal((await activate()).rows[0].ok, false)
      const records = (await db.query(`select b.status, b.overdue_days, b.borrow_date::text, b.due_date::text,
        i.status as item_status, r.status as request_status, l.actual_borrow_date::text as line_start
        from borrow_records b join borrow_requests r on r.id=b.request_id
        join items i on i.id=b.item_id join borrow_request_items l on l.id=b.request_item_id
        where b.request_id=$1`, [request])).rows
      assert.equal(records.length, recordStatus === 'reserved' ? 0 : 2)
      for (const row of records) {
        const status = days > 0 ? 'overdue' : 'borrowed'
        assert.deepEqual(row, {status:recordStatus, overdue_days:days, borrow_date:'2026-11-21',
          due_date:'2026-11-26', item_status:status, request_status:status, line_start:'2026-11-21'})
      }
    }
  } finally {
    await db.close()
  }
})
