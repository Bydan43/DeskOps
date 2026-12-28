import { useEffect, useRef, useState } from 'react'
import type { Context, Employee, Files } from '../shared.ts'
import { apiUrl, desktop } from './desktop.ts'

let serial=0
type Details={context:Context;files:Files}
function read<K extends keyof Details>(action:K,id:string,signal:AbortSignal,done:(value:Details[K]|null)=>void) {
  const ticket=++serial
  if(desktop) {
    window.addEventListener('opencode:message',e=>{
      const msg=(e as CustomEvent).detail
      if(msg.ticket===ticket)done(msg.value)
    },{signal})
    window.opencode?.postMessage({action,id,ticket})
  }else{
    fetch(apiUrl(`/api/${action}?id=${encodeURIComponent(id)}`),{signal})
      .then(r=>r.ok?r.json():null).then(done).catch(()=>done(null))
  }
}

export function useDetail<K extends keyof Details>(action:K, person:Employee|undefined, live:boolean) {
  const [result,set]=useState<{id:string;value:Details[K]|null}>()
  const id=person?.id
  const revision=action==='context'?person?.tokens:undefined
  useEffect(()=>{
    if(!live||!id)return
    const ctrl=new AbortController()
    function done(value:Details[K]|null){
      if(!ctrl.signal.aborted)set({id:id!,value})
      ctrl.abort()
    }
    const timeout=setTimeout(()=>done(null),11000)
    const delay=setTimeout(()=>read(action,id,ctrl.signal,done),action==='context'?350:0)
    return ()=>{clearTimeout(delay);clearTimeout(timeout);ctrl.abort()}
  },[id,revision,live,action])
  return person?.[action]??(result&&result.id===id?result.value:live?undefined:null)
}

// Fetch context in pairs for the roster. Otherwise refresh only the selected and hovered sessions.
export function useContexts(people:Employee[],live:boolean,current?:Employee,hovered?:Employee,all=false) {
  const cache=useRef(new Map<string,{tokens?:number;model?:string;at:number;value:Context|null}>())
  const [values,set]=useState(new Map<string,Context|null>())
  const ids=[...new Set([current?.id,hovered?.id,...(all?people.map(p=>p.id):[])].filter((id):id is string=>!!id))]
  const scope=JSON.stringify([people[0]?.id,...ids])
  const delay=hovered?320:100
  const [revision,refresh]=useState(0)
  // A snapshot with unchanged IDs must not cancel requests or reset the timer.
  const recent=useRef({people,ids})
  useEffect(()=>{recent.current={people,ids}})
  useEffect(()=>{
    if(!live||!recent.current.ids.length)return
    const timer=setInterval(()=>{
      const {people,ids}=recent.current
      if(!document.hidden&&people.some(p=>{
        const saved=cache.current.get(p.id)
        return ids.includes(p.id)&&saved&&(saved.tokens!==p.tokens||saved.model!==p.model)
      }))refresh(n=>n+1)
    },15000)
    return ()=>clearInterval(timer)
  },[scope,live])
  useEffect(()=>{
    const {people,ids}=recent.current
    const known=new Set(people.map(p=>p.id))
    for(const id of cache.current.keys())if(!known.has(id))cache.current.delete(id)
    if(!live) {
      cache.current.clear()
      set(new Map(people.filter(p=>p.context).map(p=>[p.id,p.context!])))
      return
    }
    const pending=new Set<AbortController>()
    const queue=ids.slice()
    let active=true
    function next() {
      while(active&&queue.length) {
        const id=queue.shift()!
        const person=recent.current.people.find(p=>p.id===id)
        if(!person)continue
        const saved=cache.current.get(id)
        if(saved&&saved.tokens===person.tokens&&saved.model===person.model&&Date.now()-saved.at<30000)continue
        const ctrl=new AbortController()
        pending.add(ctrl)
        const timer=setTimeout(()=>done(null),11000)
        ctrl.signal.addEventListener('abort',()=>clearTimeout(timer),{once:true})
        function done(value:Context|null){
          if(!active||!pending.delete(ctrl))return
          ctrl.abort()
          cache.current.set(id,{tokens:person?.tokens,model:person?.model,at:Date.now(),value})
          set(new Map([...cache.current].map(([key,v])=>[key,v.value])))
          next()
        }
        read('context',id,ctrl.signal,done)
        return
      }
    }
    const start=setTimeout(()=>{next();next()},delay)
    return ()=>{active=false;clearTimeout(start);for(const ctrl of pending)ctrl.abort()}
  },[live,scope,revision,delay])
  return values
}
