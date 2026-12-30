import * as XLSX from 'xlsx'
import { catalogSchema, normalize, type Catalog, type Product } from './catalog.ts'

const sections = ['行业管控品（金华威）','行业配件','行业保险','农机+运载','消费主机','消费保险+配件']
const clean = (v: unknown) => String(v ?? '').trim().replace(/\s+/g,' ')
const forbidden = /成本|进货价|出货价|折扣|优惠价|点位|采购价|代理价|经销价|内部价/

// Read individual cells only. Never copy rows, notes, cached formulas or workbook metadata.
export function readPrices(bytes: ArrayBuffer, previous: Catalog) {
  const w = XLSX.read(bytes, { type:'array', cellHTML:false, cellText:false, sheetRows:20002 })
  const products = new Map<string,Product>()
  const old = new Map(previous.products.map(p => [p.id,p]))
  const issues: string[] = []
  const conflicts = new Set<string>()
  for (const section of sections) {
    const sheet = w.Sheets[section]
    if (!sheet?.['!ref']) throw new Error('缺少工作表「'+section+'」，未更新')
    const last = XLSX.utils.decode_range(sheet['!ref']).e.r
    if (last > 20000 || sheet['!fullref']) throw new Error('工作表行数超限')
    const read = (r:number,c:number) => {
      const cell = sheet[XLSX.utils.encode_cell({ r,c })]
      return cell && !cell.f && ['s','n'].includes(cell.t) ? clean(cell.v) : ''
    }
    const headers = Array.from({length:24},(_,i) => read(0,i))
    const column = (...labels:string[]) => {
      const matches = headers.flatMap((h,i) => labels.includes(h) ? [i] : [])
      if (matches.length > 1) throw new Error(section+' 存在重复列 '+labels.join('/'))
      return matches[0] ?? -1
    }
    const nameCol = column('产品名称','商品名称')
    const priceCol = column('零售价')
    const unitCol = column('单位')
    const codeCol = column('EAN','EAN码')
    if (nameCol < 0 || priceCol < 0) throw new Error(section+' 缺少品名或零售价列')
    let valid = 0
    for (let i=1;i<=last;i++) {
      const name = read(i,nameCol)
      const value = read(i,priceCol)
      if (!name && !value) continue
      const rawCode = codeCol < 0 ? '' : read(i,codeCol)
      const code = rawCode === '套装' ? '' : rawCode
      const unit = unitCol < 0 ? '' : read(i,unitCol)
      const id = section+'|'+normalize(name)+'|'+code
      const prev = old.get(id)
      const retail = sheet[XLSX.utils.encode_cell({r:i,c:priceCol})]
      // Only retain a previously confirmed exception for the identical SKU and condition.
      // A cached formula value can invalidate the confirmation but never sets a new price.
      if (prev?.confirmed && (
        (prev.confirmed==='missing' && !retail?.f && (value==='/' || !retail || retail.t==='z')) ||
        (prev.confirmed==='formula' && retail?.f && retail.t==='n' && retail.v===prev.cents/100)
      )) {
        if (products.has(id)) conflicts.add(id)
        products.set(id,prev)
        valid++
        continue
      }
      const cents = Math.round(Number(value)*100)
      if (!name || forbidden.test(name+code+unit) || !/^\d+(\.\d{1,2})?$/.test(value) || !cents ||
          (code && !/^[A-Za-z0-9._/-]+$/.test(code)) || (unit && !/^[\p{Script=Han}a-zA-Z]{1,8}$/u.test(unit))) {
        issues.push(section+' 第 '+(i+1)+' 行，需核实品名、编码、单位或零售价')
        continue
      }
      const duplicate = products.get(id)
      if (duplicate && (duplicate.cents !== cents || (unit && unit !== duplicate.unit))) {
        conflicts.add(id)
        issues.push(section+' 第 '+(i+1)+' 行，重复产品信息冲突')
      }
      products.set(id, {
        id, section, code, name, cents,
        unit: unit || prev?.unit || (/保险/.test(section) ? '份' : /套装|SP Plus/i.test(name) ? '套' : '件'),
        category: prev?.category || section.split('（')[0],
        spec: prev?.spec || '', note: prev?.note || '', source: prev?.source || '',
      })
      valid++
    }
    if (!valid) throw new Error(section+' 无可用零售价，未更新')
  }
  for (const id of conflicts) products.delete(id)
  const updated = [...products.values(),...previous.products.filter(p=>p.service)]
  const catalog = catalogSchema.parse({ ...previous, products:updated, date:new Date().toISOString() })
  return { catalog, issues }
}
