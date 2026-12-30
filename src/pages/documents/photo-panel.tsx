import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { preparePhoto, type Photo } from './photos'

export function PhotoPanel({model,photo,save,disabled}:{model:string,photo?:Photo,save?:(p:Photo)=>Promise<boolean>,disabled:boolean}) {
  const [pending,setPending]=useState<Photo>()
  const [reading,setReading]=useState(false)
  const preview=pending??photo
  async function select(file:File) {
    setReading(true)
    try { setPending(await preparePhoto(model,file)) }
    catch(e){ toast.error(e instanceof Error && e.name==='Error'?e.message:'无法读取图片，请检查文件') }
    finally {setReading(false)}
  }
  return <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-card p-3">
    {preview && <img src={preview.image} className="h-20 w-24 rounded bg-white object-contain" alt="产品主图"/>}
    <div className="min-w-0 flex-1 space-y-1">
      <p className="font-semibold">{pending?'待保存的产品图':photo?'产品主图':'暂无产品图'} · {model}</p>
      <p className="text-muted-foreground">详细报价单使用此图，同型号 SKU 共用。{pending?'保存后将更新共享图片库。':''}</p>
      {save && (pending?<div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={disabled} onClick={async()=>{if(await save(pending))setPending(undefined)}}>{photo?'确认替换主图':'保存主图'}</Button>
        <Button size="sm" variant="ghost" disabled={disabled} onClick={()=>setPending(undefined)}>取消</Button>
      </div>:<label className="inline-flex cursor-pointer rounded-md border px-3 py-2 font-medium hover:bg-muted focus-within:ring-2">
        {reading?'读取中…':photo?'更换白底图':'上传白底图'}
        <input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" disabled={reading||disabled}
          onChange={e=>{const file=e.target.files?.[0];if(file)void select(file);e.target.value=''}}/>
      </label>)}
    </div>
  </div>
}
