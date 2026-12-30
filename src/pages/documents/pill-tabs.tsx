import { useEffect, useRef, useState } from 'react'

export function PillTabs<K extends string>({labels,value,change,compact=false}:{
  labels:Record<K,string>,value:K,change:(key:K)=>void,compact?:boolean
}) {
  const track=useRef<HTMLDivElement>(null)
  const [hover,setHover]=useState<number>()
  const keys=Object.keys(labels) as K[]
  const active=keys.indexOf(value)
  useEffect(()=>{
    const el=track.current
    if(!el)return
    const center=(active+.5)*el.scrollWidth/keys.length
    el.scrollTo({left:center-el.clientWidth/2,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})
  },[active,keys.length])
  const glide='pointer-events-none absolute inset-y-0 left-0 rounded-full transition-[transform,opacity] duration-250 ease-out motion-reduce:transition-none'
  const style=(index:number)=>({width:100/keys.length+'%',transform:'translateX('+index*100+'%)'})
  return <div ref={track} className="overflow-x-auto rounded-full border bg-muted p-1 [scrollbar-width:none]">
    <div className={'relative grid auto-cols-fr grid-flow-col '+(compact?'min-w-[220px] text-xs':'min-w-[570px] text-sm')}
      onPointerLeave={()=>setHover(undefined)}>
      <span className={glide+' bg-primary/10'} style={{...style(hover??active),opacity:hover===undefined?0:1}}/>
      <span className={glide+' bg-card shadow-sm ring-1 ring-black/5'} style={style(active)}/>
      {keys.map((key,i)=><button type="button" key={key} aria-pressed={key===value}
        className={'relative rounded-full font-semibold whitespace-nowrap text-muted-foreground transition-colors hover:text-primary focus-visible:outline-primary aria-pressed:text-primary '+(compact?'h-9':'h-11')}
        onPointerEnter={e=>{if(e.pointerType==='mouse')setHover(i)}}
        onClick={()=>change(key)}
        onKeyDown={e=>{
          if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return
          e.preventDefault()
          const next=e.key==='Home'?0:e.key==='End'?keys.length-1:(i+(e.key==='ArrowLeft'?-1:1)+keys.length)%keys.length
          e.currentTarget.parentElement?.querySelectorAll('button')[next].focus({preventScroll:true})
          change(keys[next])
        }}>{labels[key]}</button>)}
    </div>
  </div>
}
