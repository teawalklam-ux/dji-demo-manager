import { supabase } from '@/lib/supabase'
import { customerService } from '@/services/customer.service'
import { catalogSchema, emptyCatalog, emptyPresets, presetsSchema, type Catalog, type Presets } from './catalog'

export async function loadWorkspace(id:string) {
  const [shared,personal,customers] = await Promise.all([
    supabase.from('document_catalog').select('catalog,revision').single(),
    supabase.from('document_presets').select('presets').eq('user_id',id).maybeSingle(),
    customerService.getMine().catch(()=>[]),
  ])
  if(shared.error || personal.error) throw new Error('无法读取单据资料，请检查数据库迁移和访问权限')
  const catalog=shared.data.revision ? catalogSchema.parse(shared.data.catalog) : emptyCatalog
  const presets=personal.data ? presetsSchema.parse(personal.data.presets) : emptyPresets
  const clients=customers.map(c=>({name:c.customer_name,contact:c.customer_contact || '',phone:''}))
  return { catalog, revision:shared.data.revision as number, presets, clients }
}
export type Workspace = Awaited<ReturnType<typeof loadWorkspace>>

export async function updateCatalog(catalog:Catalog, revision:number) {
  const {error}=await supabase.from('document_catalog')
    .update({catalog:catalogSchema.parse(catalog),revision:revision+1})
    .eq('revision',revision).select('revision').single()
  if(error) throw new Error('未保存。请检查权限或刷新后重新核对最新资料')
}

export async function updatePresets(id:string, presets:Presets) {
  const {error}=await supabase.from('document_presets').upsert({user_id:id,presets:presetsSchema.parse(presets)})
  if(error) throw new Error('常用信息保存失败')
}

export async function verifyRevision(revision:number) {
  const {data,error}=await supabase.from('document_catalog').select('revision').single()
  if(error || data.revision!==revision) throw new Error('权限或产品资料已变更，请刷新后重新核对')
}
