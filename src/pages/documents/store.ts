import type { Photo } from './photos'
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

export async function fetchPhotos(models:string[]) {
  const found:Photo[]=[]
  // Bound the encoded PostgREST URL even for long, non-ASCII SKU names.
  for(let first=0;first<models.length;) {
    const chunk=[models[first++]]
    while(first<models.length && chunk.length<24 && encodeURIComponent([...chunk,models[first]].join(',')).length<4500)
      chunk.push(models[first++])
    const {data,error}=await supabase.from('document_images').select('model,image,width,height,source').in('model',chunk)
    if(error)throw new Error('读取产品图片失败')
    found.push(...data as Photo[])
  }
  return found
}

export async function savePhoto(photo:Photo) {
  const {error}=await supabase.from('document_images').upsert(photo)
  if(error)throw new Error('产品图未保存，请检查管理员权限后重试')
}
