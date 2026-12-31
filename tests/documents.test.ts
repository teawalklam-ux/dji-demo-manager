import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {PGlite} from '@electric-sql/pglite'
import * as X from 'xlsx'
import {emptyCompany,emptyCatalog,moveLine} from '../src/pages/documents/catalog.ts'
import {readPrices} from '../src/pages/documents/import.ts'
import {layout,templates,chineseAmount,validUntil,termPresets,type Draft,type Template} from '../src/pages/documents/templates.ts'
import {photoKey} from '../src/pages/documents/photos.ts'
import {excel,word} from '../src/pages/documents/exports.ts'

const items=['A','B','C'].map((name,i)=>({
  id:name,section:'样品',name,spec:'配置参数'.repeat(120),category:'配置',note:'',unit:'个',code:'',source:'',
  qty:i+1,cents:101+i,
}))

test('only retail column can reach the catalog, missing sheet rejects replacement',()=>{
  const w=X.utils.book_new()
  const bytes=()=>X.write(w,{bookType:'xlsx',type:'array'})
  for(const section of ['行业管控品（金华威）','行业配件','行业保险','农机+运载','消费主机','消费保险+配件']) {
    const sheet=X.utils.aoa_to_sheet([['产品名称','进货价','备注','出货价','零售价'],
      ['产品','机密内容','不可外发','内部','129.90'],
      ['无价格',42,43,44,'/'],['计算列',9,8,7,6]])
    sheet.E4.f='D4'
    X.utils.book_append_sheet(w,sheet,section)
  }
  const {catalog,issues}=readPrices(bytes(),emptyCatalog)
  assert.equal(catalog.products.length,6)
  assert.equal(issues.length,12)
  assert.ok(catalog.products.every(p=>p.cents===12990))
  assert.doesNotMatch(JSON.stringify(catalog),/机密内容|不可外发|内部|计算列/)
  const section=w.SheetNames[0]
  const base=catalog.products[0]
  catalog.products.push(
    {...base,name:'无价格',id:section+'|无价格|',confirmed:'missing',cents:3000},
    {...base,name:'计算列',id:section+'|计算列|',confirmed:'formula',cents:600},
  )
  const retained=readPrices(bytes(),catalog).catalog
  assert.deepEqual(retained.products.filter(p=>p.confirmed).map(p=>p.cents),[3000,600])
  w.Sheets[section].E3={t:'n',v:35}
  w.Sheets[section].E4.v=8
  const next=readPrices(bytes(),retained).catalog
  assert.equal(next.products.find(p=>p.name==='无价格')?.cents,3500)
  assert.ok(!next.products.some(p=>p.confirmed || p.name==='计算列'))
  w.SheetNames.pop()
  assert.throws(()=>readPrices(bytes(),catalog),/缺少工作表/)
})

test('quote validity uses calendar months with month-end clamping',()=>{
  assert.equal(validUntil('2026-11-30','3m'),'2027-02-28')
  assert.equal(validUntil('2023-11-30','3m'),'2024-02-29')
  assert.equal(validUntil('2026-12-31','7d'),'2027-01-07')
  assert.equal(validUntil('','3m'),'')
})

test('main product images match SKU variants without swallowing accessories or service plans',()=>{
  assert.equal(photoKey('DJI Matrice 4D 手飞套装（中国版）SP Plus +'),photoKey('M4D套装'))
  assert.equal(photoKey('DJI Matrice 5TD (含O4地面站(中国版)) SP Plus'),'m5td')
  assert.equal(photoKey('DJI AS2D 喊话器 + DJI Matrice 5TD安装支架'),'as2d喊话器')
  assert.equal(photoKey('DJI Matrice 4TD（中国版）SP Plus'),'m4td')
  for(const n of ['Matrice 4D 系列电池','DJI Care（M4D）','M4D保养服务','M4T','M4TD','M4D 系列 240W 充电管家'])
    assert.notEqual(photoKey(n),'m4d')
  assert.notEqual(photoKey('大疆机场 3 车载云台固定装置'),photoKey('大疆机场 3（中国版）SP Plus'))
})

test('transport kit photos keep lifting and power variants separate',()=>{
  const keys=new Set<string>()
  for(const kit of ['标准吊运','旗舰空吊']) {
    for(const power of ['RT充电站版','不含充发','充电器版','C12000']) {
      const name='DJI FlyCart 200 '+kit+'套装（'+power+'）'
      keys.add(photoKey(name))
      assert.equal(photoKey(name),photoKey('FlyCart 200 '+kit+'套装'))
      assert.notEqual(photoKey(name),photoKey(name+' 电池'))
    }
  }
  assert.equal(keys.size,2)
  for(const kit of ['标准','旗舰']) for(const power of ['充电站版','充电器版']) {
    const name='FlyCart 100 '+kit+'套装（'+power+'）'
    keys.add(photoKey(name))
    assert.equal(photoKey('DJI '+name),photoKey(name+'单北斗'))
    assert.notEqual(photoKey(name),photoKey(name+'单北斗 保险'))
  }
  assert.equal(keys.size,6)
  assert.equal(photoKey('DJI O4 地面站（单北斗）'),photoKey('DJI O4 地面站'))
  assert.equal(photoKey('D-RTK 3 BD 中继站固定部署版'),photoKey('D-RTK 3 中继站固定部署套装'))
  assert.notEqual(photoKey('DJI AL2 探照灯'),photoKey('DJI AL2D 探照灯'))
})

test('verified kits use the same main product image only on a full name match',()=>{
  const pairs=[
    ['Mavic 3 Multispectral（中国版）+三电一管','Mavic 3 Multispectral（中国版）'],
    ['DJI Neo 2 体感畅飞套装','DJI Neo 2'],
    ['DJI Mavic 3 Classic (DJI RC)（中国）','DJI Mavic 3 Classic （仅飞行器）'],
    ['T55 农业无人飞机旗舰套装(RP)-大屏遥控器','T55 农业无人飞机标准套装(RP)-大屏遥控器'],
    ['DJI OSMO NANO (128GB)','Osmo Nano (64GB)'],
    ['Osmo Mobile 8P Vlog 套装','Osmo Mobile 8P'],
    ['DJI RS 4 Pro 套装（2026）','DJI RS 4 Pro（除阿联酋）'],
  ]
  for(const [kit,base] of pairs) {
    assert.equal(photoKey(kit),photoKey(base))
    assert.notEqual(photoKey(kit+' 电池'),photoKey(base))
  }
  assert.notEqual(photoKey('DJI Mavic 3 Thermal Advanced（中国版）'),photoKey('Mavic 3 Multispectral（中国版）'))
  assert.notEqual(photoKey('DJI Neo 2 双向充电管家'),photoKey('DJI Neo 2'))
  assert.notEqual(photoKey('T55 农业无人飞机旗舰套装(RM)-迷你遥控器'),photoKey(pairs[3][1]))
})

test('locked rows, amounts and native files for every template',async()=>{
  const locked=new Set(['B'])
  assert.deepEqual(moveLine(items,'A','C',locked).map(p=>p.name),['C','B','A'])
  assert.equal(moveLine(items,'B','A',locked),items)
  assert.equal(chineseAmount(10001000206),'壹亿零壹万零贰元零陆分')
  for(const type of Object.keys(templates) as Template[]) {
    const draft:Draft={type,customer:'采购单位',company:{...emptyCompany,name:'公司',account:'private-account'},bank:false,
      date:'2026-12-30',agent:'演示人员',contact:'联系人',phone:'',mobile:'',service:'委托事项',terms:termPresets.police,validity:'3m',lines:items}
    const photo={model:'a',image:'data:image/jpeg;base64,/9j/AA==',width:160,height:90,source:'test'}
    const grid=layout(draft,new Map([['a',photo]]))
    assert.equal(grid.rows.flatMap(r=>r.cells).filter(c=>c.photo).length,type==='detailed'?1:0)
    for(const row of grid.rows) assert.equal(row.cells.reduce((s,c)=>s+(c.span||1),0),grid.widths.length)
    assert.doesNotMatch(JSON.stringify(grid),/private-account/)
    if(type==='acceptance')assert.doesNotMatch(JSON.stringify(grid),/单价|小计|总价|6\.14/)
    else assert.match(JSON.stringify(grid),/6\.14/)
    const x=X.read(await (await excel(grid)).arrayBuffer(),{bookFiles:true})
    const media=(book:unknown)=>Object.keys((book as {files:object}).files).filter(f=>/\/media\/.*\.jpe?g/.test(f))
    assert.equal(media(x).length,type==='detailed'?1:0)
    assert.equal(x.SheetNames.length,1)
    const values=Object.values(x.Sheets['单据'])
    if(['simple','detailed','police'].includes(type)) {
      assert.ok(values.some(c=>c.v==='3. 交付方式：非实物交付'))
      assert.ok(values.some(c=>c.v==='6. 报价有效期：3 个月（至 2027-03-30）'))
    } else assert.doesNotMatch(JSON.stringify(grid),/报价有效期|对公转账/)
    if(type==='detailed')assert.equal(values.filter(c=>c.f?.startsWith('ROUND(C')).length,3)
    if(!['acceptance','mandate'].includes(type))assert.ok(values.some(c=>c.f && c.v===6.14))
    const doc=await word(grid)
    assert.ok(doc.size>2000)
    assert.equal(Buffer.from(await doc.arrayBuffer()).includes(Buffer.from('word/media/')),type==='detailed')
  }
})

test('documents RLS gates shared data, personal presets, delegation and revocation',async()=>{
  const db=new PGlite()
  try {
    await db.exec("create role anon; create role authenticated; create schema auth; grant usage on schema auth to authenticated; create function auth.uid() returns uuid language sql stable as $$select current_setting('request.jwt.claim.sub')::uuid$$; create table profiles(id uuid primary key,role text,status text);grant select on profiles to authenticated;")
    await db.exec(readFileSync('supabase/migrations/20261230000100_sales_documents.sql','utf8'))
    await db.exec(readFileSync('supabase/migrations/20261230000200_document_images.sql','utf8'))
    const images=async()=> (await db.query('select model from document_images')).rows.length
    const id=(i:number)=>'00000000-0000-0000-0000-00000000000'+i
    const login=async(i:number)=>{
      await db.exec('reset role')
      await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id(i)])
      await db.exec('set role authenticated')
    }
    for(const [i,role] of ['user','admin','super_admin','approver'].entries())await db.query("insert into profiles values ($1,$2,'active')",[id(i),role])
    const read=async()=> (await db.query('select * from document_catalog')).rows.length
    await login(0)
    assert.equal(await read(),0)
    assert.equal(await images(),0)
    await assert.rejects(db.query('insert into document_access values ($1)',[id(0)]))
    await login(1)
    await db.exec("insert into document_images values ('a','data:image/jpeg;base64,/9j/AA==',160,90,'test')")
    assert.equal(await images(),1)
    await assert.rejects(db.exec("update document_images set image='https://public.invalid/file'"))
    assert.equal((await db.query('update document_catalog set revision=1 returning revision')).rows.length,1)
    await assert.rejects(db.query('insert into document_access values ($1)',[id(0)]))
    await login(2)
    await db.query('insert into document_access values ($1)',[id(0)])
    await login(0)
    assert.equal(await read(),1)
    assert.equal(await images(),1)
    assert.equal((await db.query("update document_images set source='denied' returning model")).rows.length,0)
    await assert.rejects(db.exec("insert into document_images values ('b','data:image/jpeg;base64,/9j/AA==',160,90,'test')"))
    await db.query("insert into document_presets values ($1,'{}')",[id(0)])
    assert.equal((await db.query('update document_catalog set revision=2 returning revision')).rows.length,0)
    await login(3)
    assert.equal(await read(),0)
    assert.equal(await images(),0)
    await login(2)
    assert.equal((await db.query('select * from document_presets')).rows.length,0)
    await db.exec("reset role;update profiles set status='disabled' where role='user'")
    await login(0)
    assert.equal(await read(),0)
    assert.equal(await images(),0)
    await db.exec("reset role;update profiles set status='active'")
    await login(2)
    await db.exec('delete from document_access')
    await login(0)
    assert.equal(await read(),0)
    assert.equal(await images(),0)
    await db.exec('reset role;set role anon')
    await assert.rejects(db.exec('select * from document_catalog'))
    await assert.rejects(db.exec('select * from document_images'))
  } finally { await db.close() }
})
