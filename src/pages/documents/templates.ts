import { photoKey, type Photo, type Photos } from './photos.ts'
import { price, total, type Company, type Line } from './catalog.ts'
import { addDays, addMonths, format, isValid, parseISO } from 'date-fns'

export const templates = {
  police:'公安报价单', detailed:'详细报价单', simple:'简易报价单',
  delivery:'送货单', acceptance:'交付验收单', mandate:'委托书',
}
export type Template = keyof typeof templates
export const termPresets = {
  police: ['以上报价为含税价格', '交货期：委托书签订后10个工作日内', '交付方式：非实物交付', '付款方式：对公转账'],
  goods: ['以上报价为含税含运价格', '交货期：以大疆实际货期为准', '交付方式：顺丰快递', '付款方式：对公转账'],
}
export const validityOptions = {
  '7d':'7 天', '15d':'15 天', '30d':'30 天', '1m':'1 个月', '2m':'2 个月', '3m':'3 个月', '6m':'6 个月', '12m':'12 个月',
}
export type Validity = keyof typeof validityOptions
export function validUntil(date:string, duration:Validity) {
  const start=parseISO(date)
  if(!isValid(start)) return ''
  const count=parseInt(duration,10)
  return format(duration.endsWith('m')?addMonths(start,count):addDays(start,count),'yyyy-MM-dd')
}
export interface Draft {
  type: Template
  company: Company
  customer: string
  contact: string
  phone: string
  agent: string
  mobile: string
  date: string
  terms: string[]
  validity: Validity
  service: string
  bank: boolean
  lines: Line[]
}
export type Cell = { photo?:Photo, text:string, span?:number, number?:number, formula?:string, left?:boolean }
export type Row = { kind:'title'|'text'|'head'|'line'|'spec'|'total'|'sign', cells:Cell[] }
export type Layout = { widths:number[], rows:Row[] }
const widths = {
  police:[13,30,7,7,14,14,15],
  detailed:[13,30,7,7,14,14,15],
  simple:[8,40,15,9,28],
  delivery:[8,38,16,9,10,19],
  acceptance:[8,24,37,8,8,15],
  mandate:[17,18,26,15,24],
}
const digits = '零壹贰叁肆伍陆柒捌玖'
export function chineseAmount(cents: number) {
  const parts = String(Math.floor(cents/100)).split('').reverse()
  let result = ''
  let zero = false
  for (let i=parts.length-1;i>=0;i--) {
    const n = Number(parts[i])
    if (n) {
      if (zero && result) result += '零'
      result += digits[n]+['','拾','佰','仟'][i%4]
    }
    zero = !n
    if (i && i%4===0 && parts.slice(i,i+4).some(s=>s!=='0')) result += ['','万','亿','万亿'][i/4]
  }
  const jiao = Math.floor(cents/10)%10
  const fen = cents%10
  return (result||'零')+'元'+(jiao ? digits[jiao]+'角' : fen && result ? '零' : '')+(fen ? digits[fen]+'分' : !jiao ? '整' : '')
}

export function validQuantities(lines:Line[]) {
  return lines.length>0 && lines.every(p=>Number.isInteger(p.qty) && p.qty>=1 && p.qty<=9999)
}
export function validate(d:Draft) {
  if (!d.customer.trim() || !d.company.name.trim() || !d.date) return '请填写出具公司、客户单位和日期'
  if (!d.agent.trim()) return '请填写经办人'
  if (!d.lines.length) return '请先添加产品或套装'
  if (!validQuantities(d.lines) || d.lines.some(p=>!p.unit.trim())) return '请检查单位和数量（1 至 9999）'
  if (/进货价|出货价|成本价|中间优惠价|经销价|内部价|代理价|采购成本|返点金额/.test(JSON.stringify(layout(d).rows))) return '内容中包含内部价格说明，请删除后再导出'
  if (total(d.lines)>=1e14) return '单据金额超出上限'
  if (d.type==='mandate' && (!d.contact.trim() || !d.phone.trim() || !d.mobile.trim() || !d.service.trim())) return '请补齐双方联系人、电话和委托服务内容'
  if (d.type==='police' || d.type==='detailed') {
    if (d.lines.some(p=>!p.category.trim())) return '请补齐产品类别'
  }
  return ''
}

export function layout(d:Draft,photos?:Photos): Layout {
  const {type,company,customer,lines} = d
  const rows:Row[] = []
  const n = widths[type].length
  function add(kind:Row['kind'], ...cells:(Cell|string)[]) {
    rows.push({kind,cells:cells.map(cell=>typeof cell==='string'?{text:cell}:cell)})
  }
  const full = (text:string,kind:Row['kind']='text') => add(kind,{text,span:n,left:kind!=='title'})
  const money = (number:number,formula?:string) => ({text:price(number),number:number/100,formula})
  const sum = total(lines)
  const quote = ['police','detailed','simple'].includes(type)
  full(type==='police' ? 'DJI 大疆无人机产品报价清单' : type==='acceptance' ? '产品交付验收单' : templates[type],'title')
  const actor = [d.agent,d.mobile].filter(Boolean).join('  ')
  const buyer = [customer,d.contact,d.phone].filter(Boolean).join('  ')
  if (type==='mandate') {
    add('line','委托单位','单位名称',{text:customer,span:3})
    add('line','','联系人姓名',d.contact,'联系电话',d.phone)
    add('line','被委托单位','单位名称',{text:company.name,span:3})
    add('line','','联系人姓名',d.agent,'联系电话',d.mobile)
    add('line','委托服务内容',{text:customer+'委托'+company.name+'办理以下事项\n'+d.service,span:4,left:true})
    add('total','委托金额',{text:price(sum)+' 元（'+chineseAmount(sum)+'）',span:4})
    add('sign',...['委托单位','被委托单位'].map((s,i)=>({text:s+'（盖章）\n\n代表人签字 __________\n\n      年    月    日',span:i?2:3})))
    full('制单日期  '+d.date)
  } else {
    full((quote?'需方':'收货单位')+'  '+buyer)
    full((quote?'供方':'送货单位')+'  '+company.name+'      日期  '+d.date)
    if (type==='simple') add('head','序号','产品名称','单价（元）','数量','备注')
    else if (type==='delivery') add('head','序号','名称','单价（元）','数量','单位','小计（元）')
    else if (type==='acceptance') add('head','序号','产品 / 服务名称','规格参数 / 服务说明','数量','单位','备注')
    else add('head','类别','产品名称','数量','单位','单价（元）','总价（元）','备注')
    lines.forEach((p,i)=>{
      const r=rows.length+1
      const name={text:p.name,left:true}
      const qty={text:String(p.qty),number:p.qty}
      const idx=String(i+1)
      const cost=money(p.cents)
      if (type==='simple') add('line',idx,name,cost,qty,p.note)
      else if (type==='delivery') add('line',idx,name,cost,qty,p.unit,money(p.cents*p.qty,'ROUND(C'+r+'*D'+r+',2)'))
      else if (type==='acceptance') add('line',idx,name,{text:p.spec,left:true},qty,p.unit,p.note)
      else {
        add('line',p.category,name,qty,p.unit,cost,money(p.cents*p.qty,'ROUND(C'+r+'*E'+r+',2)'),p.note)
        if (type==='detailed') {
          const photo=photos?.get(photoKey(p.name))
          if(p.spec||photo)add('spec',{text:'规格与配置',span:2,photo},{text:p.spec,span:5,left:true})
        }
      }
    })
    const end=rows.length
    if (type==='acceptance') {
      full('验收意见','head')
      add('head',{text:'内容',span:2},{text:'实际验收',span:2},{text:'备注',span:2})
      for (const item of ['配置','数量','外观']) add('line',{text:item,span:2},{text:item==='外观'?'（ ）完好    （ ）破损':'（ ）相符    （ ）不符',span:2},{text:'',span:2})
      add('sign',...['交付单位  '+company.name,'验收单位  '+customer].map(s=>({text:s+'\n\n签字 __________\n日期 ____年__月__日',span:3})))
    } else {
      const simple=type==='simple'
      const formula=simple?'ROUND(SUMPRODUCT(C5:C'+end+',D5:D'+end+'),2)':'ROUND(SUM(F5:F'+end+'),2)'
      const label = type==='delivery' ? '合计    '+chineseAmount(sum) : '合计（元）'
      add('total',{text:label,span:simple?2:5},{...money(sum,formula),span:simple?3:n-5})
      if (type==='delivery') {
        full('甲方  '+customer+'\n收货人 ______________          收货时间 ____年__月__日','sign')
        full('乙方  '+company.name+'\n送货人 ______________          送货时间 ____年__月__日','sign')
      } else {
        const terms=d.terms.map(term=>term.trim()).filter(Boolean)
        terms.push('报价单位及联系人：'+company.name+'    '+actor)
        terms.push('报价有效期：'+validityOptions[d.validity]+'（至 '+validUntil(d.date,d.validity)+'）')
        terms.forEach((term,i)=>full((i+1)+'. '+term))
      }
    }
  }
  if (d.bank && quote) {
    full('税号  '+company.tax+'    电话  '+company.phone+'\n地址  '+company.address+'\n开户银行  '+company.bank+'    账号  '+company.account)
  }
  return {widths:widths[type],rows}
}
