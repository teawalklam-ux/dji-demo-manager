import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'

test('inventory SQL sorts before pagination and filters literal text, category and computed reservations', async () => {
  const db = new PGlite()
  try {
    await db.exec(`
      create role anon; create role authenticated; create schema auth;
      create function auth.uid() returns uuid language sql as $$select md5('user')::uuid$$;
      create table categories(id uuid,name text);
      insert into categories values (md5('1')::uuid,'A'), (md5('0')::uuid,'B');
      create table items(id uuid,barcode text,name text,model text,category_id uuid,status text,
        location text,created_at timestamptz,updated_at timestamptz,serial_number text);
      insert into items select md5(i::text)::uuid,lpad(i::text,3,'0'),'test','model',
        md5((i%2)::text)::uuid,'in_stock',null,now(),now(),'sn_%'||i from generate_series(105,1,-1) i;
      create function get_reserved_item_ids() returns table(item_id uuid) language sql as $$select md5('5')::uuid$$;
    `)
    await db.exec(readFileSync('supabase/migrations/20261210000100_inventory_order.sql','utf8'))
    const query = async (args:string) => (await db.query<{barcode:string}>(
      'select barcode from get_items_page_v2('+args+')')).rows.map(row=>row.barcode)
    for (const field of ['barcode','name','model','category','location','status']) {
      const args = "p_sort=>'"+field+"'"
      const rows = (await query(args)).concat(await query(args+',p_offset=>50'),await query(args+',p_offset=>100'))
      assert.equal(new Set(rows).size,105)
      assert.deepEqual(rows.slice(0,100),await query(args+',p_limit=>100'))
      if (field === 'barcode') assert.deepEqual(rows,Array.from({length:105},(_,i)=>String(i+1).padStart(3,'0')))
    }
    assert.deepEqual(await query("p_status=>'reserved', p_category_id=>md5('1')::uuid"),['005'])
    assert.deepEqual(await query("p_status=>'in_stock', p_search=>'sn_%5',p_sort=>'barcode',p_direction=>'desc'"),
      ['059','058','057','056','055','054','053','052','051','050'])
    assert.deepEqual(await query("p_search=>'__'"),[])
    await assert.rejects(query("p_sort=>'unknown'"))
  } finally { await db.close() }
})
