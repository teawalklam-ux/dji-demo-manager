import { useEffect, useState } from 'react'
import { Save } from 'lucide-react'
import { Button } from '@/components/ui/button'

export function SaveContacts({disabled,save}:{disabled:boolean,save:()=>Promise<boolean>}) {
  const [phase,setPhase]=useState<'idle'|'saving'|'done'>('idle')
  useEffect(()=>{
    if(phase!=='done')return
    const timer=window.setTimeout(()=>setPhase('idle'),1800)
    return ()=>window.clearTimeout(timer)
  },[phase])

  async function submit() {
    if(disabled||phase!=='idle')return
    setPhase('saving')
    const start=performance.now()
    if(!await save())return setPhase('idle')
    // Keep fast saves legible without delaying the request or blocking other controls.
    const remaining=1600-(performance.now()-start)
    if(remaining>0&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches)
      await new Promise(resolve=>window.setTimeout(resolve,remaining))
    setPhase('done')
  }

  return <div className="flex min-w-0 justify-center">
    <Button type="button" className="document-save-contacts" data-phase={phase}
      disabled={disabled||phase!=='idle'} onClick={submit} aria-busy={phase==='saving'}
      aria-label="保存客户与经办人">
      <span aria-hidden="true" className="inline-flex items-center gap-2"><Save/>保存客户与经办人</span>
      {phase==='saving' && <span aria-hidden="true" className="document-save-ring"/>}
      {phase==='done' && <svg aria-hidden="true" className="absolute size-6" viewBox="0 0 24 24" fill="none">
        <path d="m5 12 4.5 4.5L19 7" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" pathLength="1"/>
      </svg>}
    </Button>
    <span className="sr-only" role="status">{phase==='saving'?'正在保存客户与经办人':phase==='done'?'已保存到我的常用资料':''}</span>
  </div>
}
