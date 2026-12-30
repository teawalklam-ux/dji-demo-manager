import { z } from 'zod'

const label = z.string().trim().min(1).max(300)
const short = z.string().max(300)
const product = z.object({
  id: label, name: label, section: label, code: short,
  cents: z.number().int().min(0).max(1e10),
  unit: short, category: short, spec: z.string().max(4000), note: short,
  source: short, service: z.boolean().optional(),
  confirmed: z.enum(['missing','formula']).optional(),
}).strict().refine(p => p.service ? p.cents === 0 : p.cents > 0)
export const company = z.object({
  name: label, tax: short, address: short, phone: short, bank: short, account: short,
}).strict()
const component = z.object({ id: label, qty: z.number().int().min(1).max(9999) }).strict()
export const catalogSchema = z.object({
  companies: z.array(company).max(50),
  products: z.array(product).max(20000),
  dock: z.array(component),
  date: short,
}).strict().refine(c => new Set(c.products.map(p => p.id)).size === c.products.length)
const person = z.object({ name: label, phone: short })
const client = person.extend({ contact: short })
export const presetsSchema = z.object({
  clients: z.array(client), agents: z.array(person),
  bundles: z.array(z.object({ name: label, items: z.array(component) })),
})
export type Catalog = z.infer<typeof catalogSchema>
export type Presets = z.infer<typeof presetsSchema>
export type Product = z.infer<typeof product>
export type Line = Product & { qty: number }
export type Company = z.infer<typeof company>
export const emptyCompany: Company = { name:'', tax:'', address:'', phone:'', bank:'', account:'' }
export const emptyCatalog: Catalog = { companies:[], products:[], dock:[], date:'' }
export const emptyPresets: Presets = { clients:[], agents:[], bundles:[] }
export const normalize = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s/g, '')
export const price = (cents: number) => (cents/100).toLocaleString('zh-CN', { minimumFractionDigits:2, maximumFractionDigits:2 })
export const total = (lines: Line[]) => lines.reduce((sum,p) => sum + p.qty*p.cents, 0)

export function bundleLines(catalog: Catalog, items: {id:string, qty:number}[]) {
  return items.map(item => {
    const product = catalog.products.find(p => p.id === item.id)
    return { item, line: product && { ...product, qty:item.qty } }
  })
}

export function mergeLines(lines: Line[], additions: Line[]) {
  const byId = new Map(lines.map(l => [l.id,l]))
  for (const line of additions) {
    const current = byId.get(line.id)
    byId.set(line.id, current ? { ...current, qty: current.qty + line.qty } : line)
  }
  return [...byId.values()]
}

// Locked rows keep their slots while unlocked rows move around them.
export function moveLine(lines:Line[], id:string, target:string, locked:Set<string>) {
  const free=lines.filter(p=>!locked.has(p.id))
  const from=free.findIndex(p=>p.id===id)
  const to=free.findIndex(p=>p.id===target)
  if(from<0 || to<0 || from===to) return lines
  free.splice(to,0,...free.splice(from,1))
  let i=0
  return lines.map(p=>locked.has(p.id)?p:free[i++])
}
