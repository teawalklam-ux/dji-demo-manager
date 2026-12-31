import { Fragment, useEffect, useState, type ReactNode, type DragEvent } from 'react'
import { Building2, Check, ChevronDown, ChevronUp, GripVertical, LockKeyhole, LockKeyholeOpen, Pencil, Database, Download, FileText, PackagePlus, Plus, Trash2, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '@/contexts/auth-context'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { HaloLoader, PageLoader } from '@/components/ui/generative-loader'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { bundleLines, moveLine, company, emptyCompany, mergeLines, price, total, type Catalog, type Line, type Presets } from './catalog'
import { layout, templates, termPresets, validate, validQuantities, validityOptions, validUntil, type Draft, type Template, type Validity } from './templates'
import { loadWorkspace, savePhoto, updateCatalog, updatePresets, verifyRevision, type Workspace } from './store'
import { PillTabs } from './pill-tabs'
import { usePhotos } from './use-photos'
import { PhotoPanel } from './photo-panel'
import { SaveContacts } from './save-contacts'
import { photoKey, type Photo, type Photos } from './photos'
import './documents.css'
import { Table, TableBody, TableRow, TableHeader, TableHead, TableCell } from '@/components/ui/table'
import { ImportPanel, Library, type CardChoice, type Drag } from './library'

const panel='hm-data-surface min-w-0 p-4 sm:p-5'
const area='mt-1 w-full rounded-md border bg-background p-2 text-sm leading-6'
const modals={import:'更新资料库',company:'公司资料',products:'选择产品与套装',bundle:'保存常用套装',clear:'清空产品清单？'}
const companies={name:'公司名称',tax:'税号',phone:'公司电话',address:'地址',bank:'开户银行',account:'银行账号'}
const message=(e:unknown)=>toast.error(e instanceof Error && e.message.length<80?e.message:'操作失败，请检查输入并重试')
const today=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'})

function Paper({draft,photos}:{draft:Draft,photos:Photos}) {
  const sheet=layout(draft,photos)
  return <div className="min-w-[592px] rounded-md bg-white p-4 text-slate-900 shadow-sm">
    <table className="w-full min-w-[560px] table-fixed border-collapse text-center text-xs leading-relaxed">
      <colgroup>{sheet.widths.map((w,i)=><col key={i} style={{width:w+'%'}}/>)}</colgroup>
      <tbody>{sheet.rows.map((row,i)=><tr key={i} className={row.kind==='title'?'text-lg font-bold':row.kind==='head'||row.kind==='total'?'bg-slate-100 font-semibold':''}>
        {row.cells.map((cell,j)=><td key={j} colSpan={cell.span} className={'whitespace-pre-wrap break-words px-1 py-2 '+(cell.left?'text-left ':'')+(['title','text'].includes(row.kind)?'':'border border-slate-400')}>{cell.photo && <img src={cell.photo.image} alt="产品主图" className="mx-auto mb-1 h-28 w-full object-contain"/>}{cell.text}</td>)}
      </tr>)}</tbody>
    </table>
  </div>
}

function ContactStatus({label,value}:{label:string,value:string}) {
  const filled=!!value.trim()
  const status=label+(filled?'已填写':'未填写')
  return <span className="inline-flex shrink-0 items-center gap-1 text-xs font-normal text-muted-foreground"
    aria-label={status} title={filled?label+' · '+value:status} role="img">
    <span className={'size-2.5 rounded-full ring-1 ring-black/10 '+(filled?'bg-emerald-500':'bg-yellow-400')}/>{label}
  </span>
}

function QuoteTerms({draft,change}:{draft:Draft,change:(patch:Partial<Draft>)=>void}) {
  const {terms,validity,date}=draft
  const expiry=validUntil(date,validity)
  const [open,setOpen]=useState(false)
  return <section className="hm-data-surface px-4 sm:px-5">
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
      <Button size="sm" variant="ghost" className="-ml-2 mr-auto" aria-expanded={open} aria-controls="document-terms" onClick={()=>setOpen(!open)}>
        报价条款 {open?<ChevronUp/>:<ChevronDown/>}
      </Button>
      <label className="flex items-center gap-2 text-xs text-muted-foreground">报价有效期
        <select className="rounded-md border bg-card px-2 py-2 text-sm text-foreground" value={validity} onChange={e=>change({validity:e.target.value as Validity})}>
          {Object.entries(validityOptions).map(([value,label])=><option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      {expiry && <span className="text-xs whitespace-nowrap tabular-nums text-muted-foreground">至 {expiry}</span>}
    </div>
    <div hidden={!open} id="document-terms" className="space-y-2 border-t py-3">
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        套用条款
        <Button size="sm" variant="outline" onClick={()=>change({terms:termPresets.police})}>非实物交付</Button>
        <Button size="sm" variant="outline" onClick={()=>change({terms:termPresets.goods})}>实物配送</Button>
      </div>
      {terms.map((term,i)=><div className="flex items-center gap-2" key={i}>
        <span className="w-5 text-right text-xs tabular-nums text-muted-foreground">{i+1}.</span>
        <Input aria-label={'第'+(i+1)+'条报价条款'} value={term} maxLength={300}
          onChange={e=>change({terms:terms.map((t,j)=>j===i?e.target.value:t)})}/>
        <Button aria-label={'删除第'+(i+1)+'条报价条款'} variant="ghost" size="icon-sm" onClick={()=>change({terms:terms.filter((_,j)=>j!==i)})}><Trash2/></Button>
      </div>)}
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <Button size="sm" variant="ghost" onClick={()=>change({terms:[...terms,'']})}><Plus/>添加条款</Button>
        报价单位、联系人及有效期自动附在末尾
      </div>
    </div>
  </section>
}

function Field({label,value,edit,type='text',list}:{label:string,value:string,edit:(v:string)=>void,type?:string,list?:string}) {
  return <label className="block min-w-0 space-y-1 text-xs font-medium text-muted-foreground">{label}
    <Input type={type} list={list} autoComplete="off" className="mt-1 h-10 text-foreground" maxLength={150} value={value} onChange={e=>edit(e.target.value)}/>
  </label>
}

export default function Documents() {
  const {profile}=useAuth()
  const [data,setData]=useState<Workspace>()
  const [error,setError]=useState(false)
  const [attempt,setAttempt]=useState(0)
  const id=profile!.id
  useEffect(()=>{
    let active=true
    loadWorkspace(id).then(result=>{if(active)setData(result)},()=>{if(active)setError(true)})
    return ()=>{active=false}
  },[id,attempt])
  if (!data) return error ? <div role="alert">无法读取单据资料，请检查访问权限及数据库迁移。<Button variant="outline" onClick={()=>{setError(false);setAttempt(attempt+1)}}>重试</Button></div> : <PageLoader label="正在读取单据资料" />
  return <Editor initial={data}/>
}

function Editor({initial}:{initial:Workspace}) {
  const {profile,canManageDocumentLibrary:canManage}=useAuth()
  const [{catalog,revision,presets},setData]=useState(initial)
  const [modal,show]=useState<keyof typeof modals>()
  const [busy,setBusy]=useState(false)
  const [bundle,setBundle]=useState('')
  const [cleared,setCleared]=useState<{lines:Line[],locked:string[]}>()
  const [companyIndex,setCompanyIndex]=useState(0)
  const [collapsed,setCollapsed]=useState(false)
  const [savedTerms,setSavedTerms]=useState<Partial<Record<Template,string[]>>>({})
  const [d,setDraft]=useState<Draft>({
    type:'police',company:catalog.companies[0]??emptyCompany,
    customer:'',contact:'',phone:'',agent:profile!.display_name,mobile:profile!.phone??'',
    service:'',terms:termPresets.police,validity:'3m',bank:false,date:today(),lines:[],
  })
  const change=(patch:Partial<Draft>)=>setDraft(prev=>({...prev,...patch}))
  function selectTemplate(type:Template) {
    if (type===d.type) return
    setSavedTerms(prev=>({...prev,[d.type]:d.terms}))
    change({type,terms:savedTerms[type]??(type==='police'?termPresets.police:termPresets.goods)})
  }
  const clients=[...presets.clients,...initial.clients]
  const agents=[...presets.agents,{name:profile!.display_name,phone:profile!.phone??''}]
  const quote=['police','simple','detailed'].includes(d.type)
  const amount=total(d.lines)
  const missing=d.lines.filter(p=>!p.spec.trim()).length
  const pictures=usePhotos(d.type==='detailed'?d.lines:[])
  async function upload(photo:Photo) {
    if(!canManage)return false
    setBusy(true)
    try {
      await savePhoto(photo)
      pictures.update(photo)
      toast.success('已保存同型号共用的产品图')
      return true
    } catch(e){message(e);return false}
    finally {setBusy(false)}
  }
  function editLine(id:string,patch:Partial<Line>) {
    change({lines:d.lines.map(p=>p.id===id?{...p,...patch}:p)})
  }
  async function saveShared(next:Catalog,patch:Partial<Draft>={}) {
    if(!canManage)return
    setBusy(true)
    try {
      await updateCatalog(next,revision)
      setCleared(undefined)
      setData(prev=>({...prev,catalog:next,revision:revision+1}))
      change(patch)
      show(undefined)
      toast.success('资料库已更新')
    } catch(e) { message(e) }
    finally { setBusy(false) }
  }
  async function remember(patch:Partial<Presets>) {
    setBusy(true)
    try {
      const next={...presets,...patch}
      await updatePresets(profile!.id,next)
      setData(prev=>({...prev,presets:next}))
      if(patch.bundles) {
        toast.success('已保存到我的常用资料')
        show(undefined)
      }
      return true
    } catch(e) { message(e);return false }
    finally { setBusy(false) }
  }
  function saveLine(line:Line) {
    if(!line.unit.trim()||!line.category.trim()) return toast.error('请填写单位和类别')
    const {unit,category,spec,note}=line
    const fields={unit,category,spec,note,source:'管理员维护'}
    return saveShared({...catalog,products:catalog.products.map(p=>p.id===line.id?{...p,...fields}:p)},
      {lines:d.lines.map(p=>p.id===line.id?{...p,...fields}:p)})
  }
  function saveCompany() {
    if(!company.safeParse(d.company).success) return toast.error('请填写公司名称')
    const list=[...catalog.companies]
    list[companyIndex]=d.company
    void saveShared({...catalog,companies:list})
  }
  async function issue(format:'xlsx'|'docx'|'pdf') {
    const problem=validate(d)
    if(problem) return toast.error(problem)
    setBusy(true)
    try {
      await verifyRevision(revision)
      const {download}=await import('./exports')
      await download(layout(d,pictures.photos),format,d.customer+'-'+templates[d.type]+'-'+d.date)
    } catch(e) { message(e) }
    finally { setBusy(false) }
  }

  const [drag,setDrag]=useState<Drag>()
  const [locks,setLocks]=useState(new Set<string>())
  const [editing,setEditing]=useState(new Set<string>())
  const [over,setOver]=useState('')
  const [options,setOptions]=useState<ReturnType<typeof bundleLines>>([])
  const [picked,setPicked]=useState<Line[]>([])
  const toggle=(set:Set<string>,key:string)=>{
    const next=new Set(set)
    if(set.has(key))next.delete(key)
    else next.add(key)
    return next
  }
  function add(lines:Line[]) {
    if(lines.some(p=>locks.has(p.id))) return toast.error('清单中有相同的锁定产品，请先解锁或取消勾选')
    setCleared(undefined)
    change({lines:mergeLines(d.lines,lines)})
    show(undefined)
  }
  function remove(id:string) {
    if(locks.has(id))return toast.error('产品已锁定，请先解锁')
    if(editing.has(id))setEditing(toggle(editing,id))
    change({lines:d.lines.filter(l=>l.id!==id)})
  }
  const lockedRows=d.lines.filter(p=>locks.has(p.id))
  function clearLines() {
    if(busy||!d.lines.length)return
    if(lockedRows.length && modal!=='clear')return show('clear')
    const ids=new Set(d.lines.map(p=>p.id))
    setCleared({lines:d.lines,locked:lockedRows.map(p=>p.id)})
    setLocks(new Set([...locks].filter(key=>!ids.has(key))))
    setEditing(new Set([...editing].filter(key=>!ids.has(key))))
    setPicked([])
    setOptions([])
    change({lines:[]})
    show(undefined)
  }
  function restoreLines() {
    if(busy||!cleared||d.lines.length)return
    change({lines:cleared.lines})
    setLocks(new Set([...locks,...cleared.locked]))
    setCleared(undefined)
  }
  const selectable=options.flatMap(({line})=>line&&!locks.has(line.id)?[line]:[])
  const allPicked=!!selectable.length && picked.length===selectable.length
  function choose(choice:CardChoice,mode:'click'|'drop'|'supplement'='click') {
    if(locks.has(choice.kind)) return toast.error('这张卡片已锁定，请先解锁')
    switch(choice.kind) {
      case 'company':
        setCompanyIndex(choice.index)
        change({company:catalog.companies[choice.index]})
        break
      case 'customer':
        change({customer:choice.client.name,contact:choice.client.contact,phone:choice.client.phone})
        break
      case 'agent':
        change({agent:choice.person.name,mobile:choice.person.phone})
        break
      case 'products': {
        if(mode==='click' && d.lines.some(p=>p.id===choice.id))return remove(choice.id)
        const p=catalog.products.find(p=>p.id===choice.id)
        if(p) add([{...p,qty:1}])
        break
      }
      case 'bundle': {
        const items=choice.name?presets.bundles.find(b=>b.name===choice.name)?.items:catalog.dock
        if(!items)return
        const opts=bundleLines(catalog,items).filter(({item})=>mode!=='supplement'||!d.lines.some(p=>p.id===item.id))
        setOptions(opts)
        setPicked(opts.flatMap(({line,item})=>line&&!locks.has(line.id)&&(choice.name||items.slice(0,3).includes(item))?[line]:[]))
        show('products')
        break
      }
    }
  }
  function dropTarget(key:string,row=false) {
    const accepts=drag && !locks.has(key) && (row?drag.kind==='row' && drag.id!==key:
      drag.kind===key || key==='products' && drag.kind==='bundle')
    return {
      'data-drop': accepts ? (over===key?'over':'ready') : undefined,
      onDragOver:(e:DragEvent)=>{
        if(!accepts)return
        e.preventDefault()
        e.dataTransfer.dropEffect=row?'move':'copy'
        setOver(key)
      },
      onDrop:(e:DragEvent)=>{
        if(!accepts || !drag)return
        e.preventDefault()
        e.stopPropagation()
        if(drag.kind==='row') change({lines:moveLine(d.lines,drag.id,key,locks)})
        else choose(drag,'drop')
        setDrag(undefined)
        setOver('')
      },
    }
  }
  function controls(key:string,label:string) {
    const locked=locks.has(key)
    const open=editing.has(key)
    const Icon=locked?LockKeyhole:LockKeyholeOpen
    return <div className="flex shrink-0">
      <Button variant="ghost" size="icon-sm" disabled={locked} aria-label={(open?'完成':'编辑')+label} title={open?'完成编辑':'编辑'} onClick={()=>setEditing(toggle(editing,key))}>
        {open?<Check/>:<Pencil/>}
      </Button>
      <Button variant="ghost" size="icon-sm" title={locked?'解锁':'锁定'} aria-label={(locked?'解锁':'锁定')+label} aria-pressed={locked} className="aria-pressed:text-primary"
        onClick={()=>{setLocks(toggle(locks,key));if(open)setEditing(toggle(editing,key))}}><Icon/></Button>
    </div>
  }
  function info(key:'company'|'agent'|'customer',label:string,value:string,sub:string,fields:ReactNode) {
    return <div {...dropTarget(key)} className="document-slot rounded-[var(--radius-input)] border px-3 py-2">
      <div className="flex items-center justify-between gap-1">
        <div className="text-xs font-semibold text-muted-foreground">{label}</div>{controls(key,label)}
      </div>
      {editing.has(key)?<div className="space-y-2 pb-2">{fields}</div>:
        <button className="block min-h-11 w-full text-left" disabled={locks.has(key)} onClick={()=>setEditing(toggle(editing,key))}>
          <span className={'block whitespace-normal break-words text-sm font-semibold '+(!value?'text-primary':'')}>{value||'点此填写或拖入'}</span>
          <span className="block whitespace-normal break-words text-xs text-muted-foreground">{sub}</span>
        </button>}
    </div>
  }
  function summary(key:'company'|'agent'|'customer',label:string,value:string) {
    return <div {...dropTarget(key)} className="document-slot min-w-0 rounded-md px-1">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        {label}
        {key==='customer' && <><ContactStatus label="联系人" value={d.contact}/><ContactStatus label="电话" value={d.phone}/></>}
        {locks.has(key) && <LockKeyhole className="size-3 text-primary" aria-label="已锁定"/>}
      </div>
      <div className="mt-1 flex items-center gap-2 text-sm font-semibold">
        <span className="truncate" title={value}>{value||'未填写'}</span>
        {key==='agent' && <span className="shrink-0 font-normal tabular-nums">{d.mobile||'未填电话'}</span>}
      </div>
    </div>
  }
  function shift(id:string,delta:number) {
    const free=d.lines.filter(p=>!locks.has(p.id))
    const target=free[free.findIndex(p=>p.id===id)+delta]
    if(target)change({lines:moveLine(d.lines,id,target.id,locks)})
  }
  function saveBundle() {
    if(!bundle.trim() || !validQuantities(d.lines)) return toast.error('请检查名称、产品及数量')
    void remember({bundles:[{name:bundle.trim(),items:d.lines.map(p=>({id:p.id,qty:p.qty}))},...presets.bundles.filter(p=>p.name!==bundle.trim())]})
  }
  const actions=<div className="flex flex-wrap gap-2 [&>button]:flex-1 [&>button]:px-2">
    {(['docx','xlsx','pdf'] as const).map((format,i)=><Button key={format} variant={i===2?'default':'outline'} disabled={busy} onClick={()=>issue(format)}>
      {busy?<HaloLoader/>:<Download/>} {['Word','Excel','PDF'][i]}</Button>)}
  </div>
  return <div className="hm-page documents-page space-y-5">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 className="hm-page-title">报价与单据</h1>
        <p className="mt-1 text-xs text-muted-foreground">{catalog.products.length ? <><span>{catalog.products.length} 个条目 · 资料版本 {revision}</span> <span>仅使用零售价</span></> : '尚未导入产品资料'}</p>
      </div>
      {canManage && <Button variant="outline" onClick={()=>show('import')}><Database/>更新资料库</Button>}
    </header>
    <nav aria-label="单据模板" className="min-w-0">
      <PillTabs labels={templates} value={d.type} change={selectTemplate}/>
    </nav>

    <div className="documents-columns grid items-start gap-4 lg:grid-cols-[minmax(265px,32%)_minmax(0,1fr)]">
      <Library catalog={catalog} presets={{...presets,
        clients:clients.filter((c,i)=>clients.findIndex(x=>x.name===c.name)===i),
        agents:agents.filter((c,i)=>agents.findIndex(x=>x.name===c.name)===i)}}
        apply={choose} drag={v=>{setDrag(v);setOver('')}} selected={d.lines.map(p=>p.id)}/>
      <div className="document-editor min-w-0 space-y-4" role="region" aria-label="单据编辑区">
      {collapsed ? <section className="hm-data-surface flex items-center gap-2 px-3 py-3" aria-label="出具信息摘要">
        <div className="document-summary grid min-w-0 flex-1 gap-3">
          {summary('customer',d.type==='mandate'?'委托单位':'客户单位',d.customer)}
          {summary('company','出具公司',d.company.name)}
          {summary('agent',quote?'报价人':'经办人',d.agent)}
        </div>
        <Button variant="ghost" size="icon" title="展开出具信息" aria-label="展开出具信息" aria-expanded={false} onClick={()=>setCollapsed(false)}><ChevronDown/></Button>
      </section> : <section className={panel+' space-y-3'}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">出具信息</h2>
          <div className="flex flex-wrap items-center gap-2">
            <Input aria-label="制单日期" className="h-10 w-44" type="date" value={d.date} onChange={e=>change({date:e.target.value})}/>
            {canManage && <Button size="sm" variant="outline" disabled={locks.has('company')} onClick={()=>{setCompanyIndex(catalog.companies.length);change({company:emptyCompany});show('company')}}><Building2/>新增公司</Button>}
            <Button size="sm" variant="ghost" aria-label="收起出具信息" aria-expanded={true} onClick={()=>setCollapsed(true)}>收起<ChevronUp/></Button>
          </div>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          {info('company','出具公司',d.company.name,d.company.phone,
            <Button variant="outline" onClick={()=>show('company')}>编辑公司资料</Button>)}
          {info('customer',d.type==='mandate'?'委托单位':'客户单位',d.customer,[d.contact,d.phone].join(' '),<>
            <Field label="单位名称" value={d.customer} edit={customer=>change({customer})}/>
            <Field label="客户联系人" value={d.contact} edit={contact=>change({contact})}/>
            <Field label="联系电话" value={d.phone} edit={phone=>change({phone})}/>
          </>)}
          {info('agent',quote?'报价人':'经办人',d.agent,d.mobile,<>
            <Field label="姓名" value={d.agent} edit={agent=>change({agent})}/>
            <Field label="经办人电话" value={d.mobile} edit={mobile=>change({mobile})}/>
          </>)}
          <div className="flex flex-col justify-center gap-2">
            <SaveContacts disabled={busy||(!d.customer.trim()&&!d.agent.trim())} save={()=>remember({
              clients:d.customer.trim()?[{name:d.customer.trim(),contact:d.contact,phone:d.phone},...presets.clients.filter(c=>c.name!==d.customer.trim())]:presets.clients,
              agents:d.agent.trim()?[{name:d.agent.trim(),phone:d.mobile},...presets.agents.filter(a=>a.name!==d.agent.trim())]:presets.agents,
            })}/>
            {quote && <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={d.bank} onChange={e=>change({bank:e.target.checked})}/>附公司税号与收款资料</label>}
          </div>
        </div>
      </section>}
        {d.type==='mandate' && <section className={panel}>
          <label className="block text-sm">委托服务内容<textarea className={area} value={d.service} rows={4} maxLength={1500} onChange={e=>change({service:e.target.value})}/></label>
          <Button variant="outline" size="sm" disabled={!d.lines.length} onClick={()=>change({service:d.lines.map(l=>l.name+' × '+l.qty+l.unit).join('\n')})}>从清单填入服务内容</Button>
        </section>}

        <section {...dropTarget('products')} className={panel+' document-slot'}>
          <header className="flex flex-wrap items-center justify-between gap-2 pb-3">
            <h2 className="font-semibold">产品清单 <span className="ml-1 text-sm text-muted-foreground">{d.lines.length}</span></h2>
            {d.lines.length>0 ? <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="ghost" className="text-destructive hover:bg-destructive/10 hover:text-destructive" disabled={busy} onClick={clearLines}><Trash2/>清空清单</Button>
              <Button size="sm" variant="outline" onClick={()=>show('bundle')}>保存套装</Button>
            </div> : cleared && <Button size="sm" variant="outline" disabled={busy} onClick={restoreLines}><Undo2/>撤销清空</Button>}
          </header>
          {d.lines.some(p=>p.id===catalog.dock[0]?.id) && !d.lines.some(p=>p.id===catalog.dock[1]?.id) &&
            <Button variant="outline" size="sm" disabled={locks.has(catalog.dock[0].id)}
              onClick={()=>choose({kind:'bundle',name:''},'supplement')}>
              <PackagePlus/>补选机场 4 组合配件
            </Button>}
          {!d.lines.length ? <div className="mb-4 flex flex-col items-center gap-3 rounded-xl border border-dashed bg-muted/25 px-4 py-8 text-center text-sm">
            <PackagePlus className="size-8 text-primary"/>
            <p>{catalog.products.length?'点选或拖入产品和套装':canManage?'首次使用请先导入单据初始化资料':'请联系管理员导入产品资料'}</p>
          </div> : <Table className="document-table">
            <TableHeader><TableRow><TableHead>产品 / 单价</TableHead><TableHead>数量</TableHead><TableHead className="text-right">小计（元）</TableHead><TableHead className="text-right">操作</TableHead></TableRow></TableHeader>
            <TableBody>
            {d.lines.map(p=>{
              const locked=locks.has(p.id)
              return <Fragment key={p.id}>
                <TableRow {...dropTarget(p.id,true)} className="document-slot" data-product={p.name}>
                  <TableCell className="whitespace-normal px-1">
                    <div className="flex items-center">
                      <Button variant="ghost" size="icon-sm" className="cursor-grab active:cursor-grabbing" disabled={locked} draggable={!locked}
                        aria-label={'拖动排序 '+p.name} title="拖动排序，或使用方向键"
                        onKeyDown={e=>{if(['ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();shift(p.id,e.key==='ArrowUp'?-1:1)}}}
                        onDragStart={e=>{e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('application/x-document-row','row');setDrag({kind:'row',id:p.id})}}
                        onDragEnd={()=>{setDrag(undefined);setOver('')}}><GripVertical/></Button>
                      <div className="min-w-0 break-words text-sm font-medium">{p.name}
                        <p className="mt-1 text-xs text-muted-foreground">¥{price(p.cents)} / {p.unit} {p.code}</p>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="px-1"><Input className="h-9 w-[4.5rem]" type="number" aria-label={p.name+' 数量'} disabled={locked} min={1} max={9999} value={p.qty||''} onChange={e=>editLine(p.id,{qty:Number(e.target.value)})}/></TableCell>
                  <TableCell className="px-1 text-right font-semibold">{price(p.qty*p.cents)}</TableCell>
                  <TableCell className="px-0"><div className="flex justify-end">
                    {controls(p.id,p.name)}
                    <Button variant="ghost" size="icon-sm" disabled={locked} aria-label={'移除 '+p.name} onClick={()=>remove(p.id)}><Trash2/></Button>
                  </div></TableCell>
                </TableRow>
                {editing.has(p.id) && <TableRow><TableCell colSpan={4} className="whitespace-normal bg-muted/30">
                  <div className="space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <p>参数来源 · {p.source||'待补充'}</p>
                      <div><Button variant="ghost" size="sm" onClick={()=>shift(p.id,-1)}>上移</Button>
                      <Button variant="ghost" size="sm" onClick={()=>shift(p.id,1)}>下移</Button></div>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <Field label="类别" value={p.category} edit={category=>editLine(p.id,{category})}/>
                      <Field label="单位" value={p.unit} edit={unit=>editLine(p.id,{unit})}/>
                    </div>
                    {d.type==='detailed' && <PhotoPanel model={photoKey(p.name)} photo={pictures.photos.get(photoKey(p.name))}
                      save={canManage?upload:undefined} disabled={busy||pictures.loading||pictures.failed}/>}
                    <label className="block">规格参数 / 服务说明<textarea className={area} rows={4} maxLength={4000} value={p.spec} onChange={e=>editLine(p.id,{spec:e.target.value})}/></label>
                    <Field label="备注 / 套装内容" value={p.note} edit={note=>editLine(p.id,{note})}/>
                    {canManage && <Button variant="outline" size="sm" disabled={busy} onClick={()=>saveLine(p)}>确认并保存到产品库</Button>}
                  </div>
                </TableCell></TableRow>}
              </Fragment>
            })}
            </TableBody>
          </Table>}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-4">
            <span className="text-sm text-muted-foreground">清单合计</span>
            <strong className="text-xl tabular-nums text-primary">¥ {price(amount)}</strong>
          </div>
        </section>
        {quote && <QuoteTerms draft={d} change={change}/>}
      </div>
    <Sheet>
      <SheetTrigger asChild>
        <Button className="document-preview-button h-11 rounded-full px-3 shadow-md" size="lg"><FileText/>预览与导出</Button>
      </SheetTrigger>
      <SheetContent side="right" className="document-preview w-full gap-0 sm:max-w-[min(880px,95vw)]">
        <SheetHeader className="shrink-0 border-b bg-card pr-14">
          <SheetTitle>{templates[d.type]}预览</SheetTitle>
          <SheetDescription>共 {d.lines.length} 项，核对后可下载文件。{missing>0 && ['acceptance','detailed'].includes(d.type) && '有 '+missing+' 项缺少参数，导出时将留空。'}</SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-auto overscroll-contain bg-muted p-3 sm:p-5">
          <Paper draft={d} photos={pictures.photos}/>
        </div>
        <div className="shrink-0 border-t bg-card px-3 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {pictures.failed?<div role="alert">图片库读取失败 <Button variant="outline" onClick={pictures.retry}>重试</Button></div>:pictures.loading?<p role="status">正在匹配产品图…</p>:validate(d)?<p className="text-sm" role="alert">{validate(d)}</p>:actions}
        </div>
      </SheetContent>
    </Sheet>
    </div>
    <Dialog open={!!modal} onOpenChange={open=>{if(!open && !busy)show(undefined)}}>
      <DialogContent className="max-h-[90dvh] grid-cols-[minmax(0,1fr)] overflow-y-auto sm:max-w-2xl" aria-describedby={undefined}>
        <DialogTitle>{modal && modals[modal]}</DialogTitle>
        {modal==='clear' && <>
          <p className="text-sm">共 {d.lines.length} 项产品，其中 {lockedRows.length} 项已锁定。清空后保留出具信息和报价条款。</p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" onClick={()=>show(undefined)}>取消</Button>
            <Button variant="destructive" disabled={busy} onClick={clearLines}>解锁并全部清空</Button>
          </div>
        </>}
        {modal==='import' && canManage && (d.lines.length ? <p>请先导出当前单据，再点击产品清单旁的“清空清单”，避免混用两版价格。</p> :
          <ImportPanel catalog={catalog} save={c=>saveShared(c,locks.has('company')?{}:{company:c.companies[companyIndex]??emptyCompany})}/>)}

        {modal==='products' && <>
          <p className="text-sm text-muted-foreground">按需勾选配置，加入清单后可调整数量。金额按当前零售价计算。</p>
          <label className="flex min-h-10 cursor-pointer items-center gap-3 rounded-md bg-muted px-2 text-sm font-semibold">
            <input type="checkbox" className="size-4 accent-primary" checked={allPicked} disabled={!selectable.length}
              ref={node=>{if(node)node.indeterminate=picked.length>0&&!allPicked}}
              onChange={()=>setPicked(allPicked?[]:selectable)}/>
            {allPicked?'取消全选':'全选'}
            <span className="ml-auto text-xs text-muted-foreground">已选 {picked.length} / {selectable.length}</span>
          </label>
          {options.map(({item,line})=>{
            if(!line) return <p key={item.id} className="text-sm text-destructive">产品已移除，无法加入 {item.id}</p>
            const selected=picked.some(p=>p.id===item.id)
            return <label key={item.id} className="flex min-h-11 cursor-pointer flex-wrap items-center gap-2 border-b pb-2 text-sm">
              <input type="checkbox" className="size-4 shrink-0 accent-primary" disabled={locks.has(item.id)} checked={selected} onChange={()=>setPicked(selected?picked.filter(p=>p.id!==item.id):[...picked,line])}/>
              <span className="min-w-20 flex-1 wrap-anywhere">{line.name}{locks.has(item.id)&&'（已锁定）'}<small className="block text-muted-foreground">{line.note}</small></span>
              <span>× {line.qty}</span><span className="tabular-nums">{price(line.qty*line.cents)}</span>
            </label>
          })}
          <Button disabled={!picked.length} onClick={()=>add(selectable.filter(line=>picked.some(p=>p.id===line.id)))}>加入清单 ¥{price(total(picked))}</Button>
        </>}
        {modal==='bundle' && <>
          <Field label="套装名称（同名覆盖）" value={bundle} edit={setBundle}/>
          <p className="text-sm">保存 SKU 和数量，下次调用时按最新零售价重新计算。</p>
          <Button disabled={busy} onClick={saveBundle}>保存套装</Button>
        </>}
        {modal==='company' && <>
          {Object.entries(companies).map(([key,label])=><Field key={key} label={label} value={d.company[key as keyof typeof companies]} edit={value=>change({company:{...d.company,[key]:value}})}/>)}
          <p className="text-sm">修改立即用于本单。{canManage?'保存后所有出单人均可使用。':''}</p>
          {canManage && <Button disabled={busy} onClick={saveCompany}>保存公司资料</Button>}
        </>}
      </DialogContent>
    </Dialog>
  </div>
}
