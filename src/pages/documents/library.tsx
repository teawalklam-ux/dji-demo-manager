import { useIsMobile } from '@/hooks/use-mobile'
import { Sheet, SheetContent, SheetTitle, SheetDescription, SheetTrigger, SheetClose } from '@/components/ui/sheet'
import { useState } from 'react'
import { Upload, GripVertical, Search, PackageOpen, Building2, UserRound, Package, Contact, Minus, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { PillTabs } from './pill-tabs'
import { Input } from '@/components/ui/input'
import { HaloLoader } from '@/components/ui/generative-loader'
import { toast } from 'sonner'
import { catalogSchema, normalize, price, type Catalog, type Presets } from './catalog'

export function ImportPanel({catalog,save}:{catalog:Catalog,save:(c:Catalog)=>Promise<void>}) {
  const [pending,setPending]=useState<{catalog:Catalog,issues:string[]}>()
  const [busy,setBusy]=useState(false)
  async function read(file:File) {
    setBusy(true)
    setPending(undefined)
    try {
      if(file.size>12*1024*1024) throw new Error('文件超过 12 MB')
      if (/\.json$/i.test(file.name) && !catalog.products.length) {
        const result=catalogSchema.safeParse(JSON.parse(await file.text()))
        if(!result.success || !result.data.products.length) throw new Error('初始化资料格式不正确')
        setPending({catalog:result.data,issues:[]})
      } else {
        if(!/\.xlsx$/i.test(file.name)) throw new Error('请选择同格式的 Excel 价格表')
        const {readPrices}=await import('./import')
        setPending(readPrices(await file.arrayBuffer(),catalog))
      }
    } catch(e) { toast.error(e instanceof Error && e.message.length<90 ? e.message : '无法读取文件，请检查格式') }
    finally { setBusy(false) }
  }
  const old=new Map(catalog.products.map(p=>[p.id,p.cents]))
  const next=pending?.catalog.products ?? []
  const ids=new Set(next.map(p=>p.id))
  const removed=catalog.products.filter(p=>!ids.has(p.id))
  const changed=next.filter(p=>old.has(p.id) && old.get(p.id)!==p.cents)
  return <div className="space-y-4 text-sm">
    <p className="text-muted-foreground">{!catalog.products.length?'首次请选择单据初始化 JSON，载入公司、产品和机场方案。':'上传同格式的六表 Excel，全量替换价格。相同品名和编码保留已核对的参数。'}</p>
    <label className="flex cursor-pointer flex-col items-center gap-3 rounded-xl border border-dashed border-primary/40 bg-primary/5 p-5">
      {busy?<HaloLoader/>:<Upload className="text-primary" />}
      {busy?'正在处理…':'选择本地文件'}
      <input className="max-w-full text-xs" type="file" disabled={busy} accept={catalog.products.length?'.xlsx':'.json,.xlsx'}
        onChange={e=>{ const f=e.target.files?.[0]; if(f) void read(f); e.target.value='' }} />
    </label>
    <p>原表只在本机解析。确认后仅保存产品资料和零售价。确认前请核对变更。</p>
    {pending && <>
      <p className="font-semibold">新增 {next.filter(p=>!old.has(p.id)).length} 调价 {changed.length} 移除 {removed.length} 异常 {pending.issues.length}</p>
      <div className="max-h-56 space-y-1 overflow-auto text-xs">
        {pending.issues.map(s=><p key={s} className="text-destructive">{s}</p>)}
        {removed.map(p=><p key={p.id}>移除 {p.name}</p>)}
        {changed.map(p=><p key={p.id}>{p.name} {price(old.get(p.id)!)} → {price(p.cents)}</p>)}
        {next.filter(p=>!old.has(p.id)).map(p=><p key={p.id}>新增 {p.name} {price(p.cents)}</p>)}
      </div>
      <Button disabled={busy} onClick={async()=>{setBusy(true);try{await save(pending.catalog)}finally{setBusy(false)}}}>确认更新资料库</Button>
    </>}
  </div>
}


export type CardChoice =
  | { kind:'company', index:number }
  | { kind:'customer', client:Presets['clients'][number] }
  | { kind:'agent', person:Presets['agents'][number] }
  | { kind:'products', id:string }
  | { kind:'bundle', name:string }

export type Drag = CardChoice | {kind:'row',id:string}
const labels={products:'产品',bundle:'套装',company:'公司',customer:'客户',agent:'报价人'}
const icons={products:Package,bundle:PackageOpen,company:Building2,customer:Contact,agent:UserRound}
type LibraryCard={choice:CardChoice,title:string,detail:string,extra?:string,amount?:string}

export function Library({catalog,presets,apply,drag,selected}:{
  catalog:Catalog,presets:Presets,apply:(c:CardChoice)=>void,drag:(c?:Drag)=>void,selected:string[]
}) {
  const compact=useIsMobile(1024)
  const [open,setOpen]=useState(false)
  const [tab,setTab]=useState<CardChoice['kind']>('products')
  const [query,setQuery]=useState('')
  const [section,setSection]=useState('')
  const [limit,setLimit]=useState(30)
  const cards:LibraryCard[]=[]
  if(tab==='products') {
    for(const p of catalog.products) {
      if(section && section!==p.section) continue
      cards.push({choice:{kind:tab,id:p.id},title:p.name,detail:[p.section,p.code].filter(Boolean).join(' · '),
        amount:'¥'+price(p.cents)+' / '+p.unit+(p.confirmed?' · 人工确认':''),extra:[p.category,p.note,p.spec].join(' ')})
    }
  }
  if(tab==='company') catalog.companies.forEach((c,index)=>cards.push({choice:{kind:tab,index},title:c.name,detail:c.phone,extra:c.address}))
  if(tab==='agent') presets.agents.forEach(person=>cards.push({choice:{kind:tab,person},title:person.name,detail:person.phone}))
  if(tab==='customer') presets.clients.forEach(client=>cards.push({choice:{kind:tab,client},title:client.name,detail:client.contact+' '+client.phone}))
  if(tab==='bundle' || tab==='products' && !section) {
    if(catalog.dock.length) cards.unshift({choice:{kind:'bundle',name:''},title:'大疆机场 4 组合',detail:'5TD · 电池 · 可选配件及服务',extra:'大疆机场4'})
    if(tab==='bundle') presets.bundles.forEach(b=>cards.push({choice:{kind:'bundle',name:b.name},title:b.name,detail:b.items.length+' 项产品',extra:b.items.map(i=>i.id).join(' ')}))
  }
  const keyword=normalize(query)
  const results=cards.filter(c=>!keyword||normalize(c.title+' '+c.detail+' '+(c.extra??'')).includes(keyword))
  const library=<aside aria-label="资料库" className="document-library hm-data-surface min-w-0 space-y-3 p-3">
    {!compact && <div className="flex items-center justify-between px-1">
      <h2 className="font-semibold">资料库</h2><span className="text-xs text-muted-foreground">点选或拖入单据</span>
    </div>}
    <PillTabs compact labels={labels} value={tab} change={t=>{setTab(t);setQuery('');setLimit(30)}}/>
    <div className="relative"><Search className="pointer-events-none absolute left-3 top-3.5 size-4 text-muted-foreground"/>
      <Input className="h-11 pl-9" type="search" placeholder={tab==='products'?'搜索品名、SKU / EAN 或参数':'搜索'+labels[tab]} value={query}
        onChange={e=>{setQuery(e.target.value);setLimit(30)}}/>
    </div>
    <div className="flex items-center justify-between text-xs text-muted-foreground">
      {tab==='products' && <select aria-label="产品分类" className="max-w-[72%] rounded-md border bg-card px-2 py-2" value={section} onChange={e=>{setSection(e.target.value);setLimit(30)}}>
        <option value="">全部分类</option>
        {[...new Set(catalog.products.map(p=>p.section))].map(s=><option key={s}>{s}</option>)}
      </select>}
      <span>{results.length} 条</span>
    </div>
    <div className="document-results max-h-[37vh] space-y-2 overflow-y-auto p-0.5" key={tab+query+section}>
      {results.slice(0,limit).map(({choice,title,detail,amount},i)=>{
        const Icon=icons[choice.kind]
        const active=choice.kind==='products'&&selected.includes(choice.id)
        return <button key={i} type="button" draggable={!compact} aria-label={(active?'取消选取 ':'填入 ')+title} aria-pressed={choice.kind==='products'?active:undefined}
          onClick={()=>{if(choice.kind!=='products')setOpen(false);apply(choice)}} onDragStart={e=>{e.dataTransfer.effectAllowed='copy';e.dataTransfer.setData('application/x-document-card','card');drag(choice)}} onDragEnd={()=>drag()}
          className={'group flex w-full cursor-grab items-start gap-2 rounded-[var(--radius-input)] border p-3 text-left transition-[color,background-color,border-color,box-shadow,transform] duration-short ease-hm-out hover:border-primary/50 hover:bg-accent/30 active:translate-y-px active:cursor-grabbing '+(active?'border-primary/40 bg-accent/40':'bg-card')}>
          <Icon className="mt-0.5 size-4 shrink-0 text-primary"/>
          <span className="min-w-0 flex-1 whitespace-normal break-words text-sm">
            <span className="block font-semibold leading-5">{title}</span>
            <span className="mt-1 block text-xs text-muted-foreground">{detail}</span>
            {amount && <span className="mt-2 block text-xs font-semibold tabular-nums text-primary">{amount}{active?' · 已选，再点取消':''}</span>}
          </span>
          <span className="grid justify-items-end gap-3 text-muted-foreground">{!compact && <GripVertical className="size-4"/>}{active?<Minus className="size-4 text-primary"/>:<Plus className="size-4 text-primary"/>}</span>
        </button>
      })}
      {limit<results.length && <Button variant="ghost" onClick={()=>setLimit(limit+50)}>显示更多</Button>}
      {!results.length && <p className="py-6 text-center text-sm text-muted-foreground">{query?'没有匹配的资料':'暂无资料，可在单据中录入并保存'}</p>}
    </div>
  </aside>
  if(!compact)return library
  return <Sheet open={open} onOpenChange={setOpen}>
    <SheetTrigger asChild>
      <Button variant="outline" className="document-library-open h-11 rounded-full bg-card px-2 shadow-sm"><PackageOpen/>资料库</Button>
    </SheetTrigger>
    <SheetContent side="bottom" className="document-library-sheet gap-0 rounded-t-2xl"
      onOpenAutoFocus={event=>{event.preventDefault();document.querySelector<HTMLButtonElement>('.document-library-sheet button[aria-pressed=true]')?.focus()}}>
      <div className="flex shrink-0 items-center justify-between gap-2 px-4 pt-3 pr-14">
        <SheetTitle>资料库</SheetTitle>
        <SheetDescription className="sr-only">点选产品，再次点选取消</SheetDescription>
        <SheetClose asChild><Button size="sm" variant="ghost">完成 · 已选 {selected.length}</Button></SheetClose>
      </div>
      {library}
    </SheetContent>
  </Sheet>
}
