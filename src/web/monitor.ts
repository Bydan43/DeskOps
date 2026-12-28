import {toolKind,type Context,type Employee,type Snapshot,type Status} from '../shared.ts'
import type {Preferences} from './preferences.ts'
import {longCall} from './time.ts'
import {message,t} from './i18n/index.ts'

export function matchesFilter(p:Employee,filter?:Status) {
  return !filter||p.status===filter&&(!!p.parent||filter==='wait')
}

export function toolLabel(name:string,detail=false) {
  if(name==='tool.unknown')return t('tool.unknown')
  const kind=toolKind(name)
  if(!kind)return name
  const label=t(`tool.${kind}`)
  return detail?`${label} (${name})`:label
}

export function level(context:Context|null|undefined,p:Preferences) {
  if(!context)return ''
  const percent=100*context.used/context.limit
  if(percent>=p.high||context.trigger!=null&&context.trigger>0&&context.used>=context.trigger)return 'high'
  return percent>=p.moderate?'moderate':''
}

export type Notice={
  kind:'lost'|'errors'|'permissions'|'questions'|'long'
  person?:Employee; text:string; at?:number; observed?:boolean
}
export function attention(s:Snapshot,now:number,p:Preferences) {
  const items:Notice[]=[]
  if(s.connection==='offline'||s.connection==='syncing') {
    if(p.lost&&(s.updated||s.connection==='offline'))items.push({kind:'lost',text:t('alert.stale')+' · '+t(`connection.${s.connection}`)})
    return items
  }
  for(const person of s.people) {
    if(p.errors&&person.status==='error')items.push({kind:'errors',person,at:person.end,text:message(person.reason||'result.failed')})
    if(person.status==='wait')for(const request of person.requests??[]){
      const kind=request.permission?'permissions':'questions'
      if(p[kind])items.push({kind,person,at:request.at,observed:request.observed,text:message(request.name)})
    }
    const call=p.long&&longCall(person,now,p.slow)
    if(call)items.push({kind:'long',person,text:`${t('alert.long')}: ${toolLabel(call.name)}`,at:call.began})
  }
  const rank={lost:0,errors:1,permissions:2,questions:2,long:3}
  return items.sort((a,b)=>rank[a.kind]-rank[b.kind]||(a.at??Infinity)-(b.at??Infinity))
}

export function waitTime(person:Employee,now:number,p:Preferences) {
  if(person.status!=='wait')return
  const first=person.requests?.[0]
  if(!first)return
  const minutes=(now-first.at)/60000
  if(minutes<p.wait)return
  return {at:first.at,observed:first.observed,level:minutes>=p.urgent?'urgent':minutes>=p.warn?'warn':'normal'}
}
