import { useEffect, useState } from 'react'
import type { Line } from './catalog'
import { photoKey, type Photo } from './photos'
import { fetchPhotos } from './store'

export function usePhotos(lines:Line[]) {
  const [cache,setCache]=useState(new Map<string,Photo|null>())
  const [failure,setFailure]=useState('')
  const requested=JSON.stringify([...new Set(lines.map(p=>photoKey(p.name)))].filter(key=>!cache.has(key)).sort())
  const pending=requested!=='[]'
  useEffect(()=>{
    if(!pending||failure===requested)return
    let active=true
    const keys:string[]=JSON.parse(requested)
    fetchPhotos(keys).then(rows=>{
      if(!active)return
      setCache(previous=>{
        const updated=new Map(previous)
        for(const key of keys)if(!updated.has(key))updated.set(key,null)
        for(const row of rows)if(!previous.has(row.model))updated.set(row.model,row)
        return updated
      })
    },()=>{if(active)setFailure(requested)})
    return ()=>{active=false}
  },[requested,pending,failure])
  return {
    photos:new Map([...cache].filter((entry):entry is [string,Photo]=>!!entry[1])),
    loading:pending && failure!==requested,failed:failure===requested,retry:()=>setFailure(''),
    update:(photo:Photo)=>setCache(prev=>new Map(prev).set(photo.model,photo)),
  }
}
