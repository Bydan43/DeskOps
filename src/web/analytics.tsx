import { useDetail } from './details.ts'
import { portrait } from './desktop.ts'
import { leadName,states, type Context, type Employee } from '../shared.ts'
import {useContext,useState,createContext} from 'react'
import {defaults} from './preferences.ts'
import {level} from './monitor.ts'
import {elapsed,pad} from './time.ts'
import {clock,locale,t} from './i18n/index.ts'
import type {Key} from './i18n/language.ts'
export {elapsed,pad}
export const SettingsContext=createContext(defaults)

export const role=(p:Employee)=>p.number?`${p.role.length>16?p.role.slice(0,13)+'…':p.role||t('agent')} #${pad(p.number)}`:leadName(p.role)
const number=(n?:number)=>n?.toLocaleString(locale())??'—'
export const operation=(p:Employee,now:number)=>p.active?elapsed(p.toolStart,now):elapsed(p.start,p.end??now)

export function Tabs({names,tab,change}:{names:Key[];tab:string;change:(s:string)=>void}) {
  return <div className="tabs" role="group" aria-label={t('stats.sections')}>
    {names.map(name=><button key={name} aria-pressed={tab===name} onClick={()=>change(name)}>{t(name)}</button>)}
  </div>
}

export function Meter({value,full=false}:{value?:Context|null;full?:boolean}) {
  const percent=value?Math.round(value.used*100/value.limit):0
  const warning=level(value,useContext(SettingsContext))
  const hint=value?t('stats.meter',{used:number(value.used),limit:number(value.limit)})+
    (value.trigger?' · '+t('stats.trigger',{limit:number(value.trigger)}):''):t('stats.missing')
  return <span className={'context '+warning} data-hint={hint} title={full?hint:undefined}>
    <span>{t('stats.context')} {value?percent+'%':value===undefined?'…':'—'}</span>
    <span className="track"><span style={{width:Math.min(100,percent)+'%'}}/></span>
    {full&&value&&<span>{number(value.used)} / {number(value.limit)}</span>}
  </span>
}

const minute=60000
export function StateTimeline({people,now,select}:{people:Employee[];now:number;select?:(id:string)=>void}) {
  const [minutes,set]=useState(select?15:30)
  const range=minutes*minute,start=now-range
  const ticks=<div className="ticks">{[0,.5,1].map(n=><small key={n}>{clock(start+n*range,false)}</small>)}</div>
  const labels={work:t('stats.work'),wait:t('stats.wait'),error:t('status.error'),rest:t('status.rest'),unknown:t('stats.none')}
  return <div className="activity">
    <div className="range"><b>{t('stats.states')}</b>{[15,30,60,120].map(m=>
      <button key={m} aria-pressed={minutes===m} onClick={()=>set(m)}>{m<60?t('stats.minutes',{n:m}):t('stats.hours',{n:m/60})}</button>)}</div>
    <div className={'tracks'+(select?' team':'')}>
      {select&&<span/>}
      {ticks}
      {people.map(p=>{
        const changes=p.changes??[]
        const totals={work:0,rest:0,wait:0,error:0,unknown:range}
        const strips=changes.map(({at,status},i)=>{
          const a=Math.max(start,at),b=Math.min(now,changes[i+1]?.at??now)
          if(a>=b||status==='unknown')return null
          totals[status]+=b-a;totals.unknown-=b-a
          const hint=`${labels[status]} · ${clock(a)} – ${clock(b)} · ${elapsed(a,b)}`
          return <span className={status} key={at} title={hint} aria-label={hint}
            style={{left:`${100*(a-start)/range}%`,width:`${100*(b-a)/range}%`}}/>
        })
        return <div key={p.id} className="lane">
          {select&&<button className="truncate" onClick={()=>select(p.id)} title={role(p)}>{role(p)}</button>}
          <div className="strip" title={t('stats.none')}>{strips}</div>
          {!select&&<div className="totals-time">{Object.entries(totals).map(([s,d])=>d>0&&
            <small key={s} className={s}><i/>{labels[s as keyof typeof labels]} {elapsed(0,d)}</small>)}</div>}
        </div>
      })}
    </div>
    {select&&<div className="totals-time">{Object.entries(labels).map(([s,label])=><small key={s} className={s}><i/>{label}</small>)}</div>}
    <small>{t('stats.hatch')}</small>
    {select&&<>
      <Calls people={people.filter(p=>p.parent)} start={start} minutes={minutes}/>
      {ticks}
      <p>{t('stats.red')}</p>
      <small>{t('stats.note')}</small>
    </>}
  </div>
}

export function Overview({p,now,context}:{p:Employee;now:number;context?:Context|null}) {
  const calls=p.history.filter(h=>h.step)
  return <>
    <div className="model">{p.model??'—'} <small>{p.provider??'—'}</small></div>
    <Meter value={context} full/>
    <dl className="facts">
      <div><dt>{t('stats.input')}</dt><dd>{number(p.input)}</dd></div>
      <div><dt>{t('stats.output')}</dt><dd>{number(p.output)}</dd></div>
      <div><dt>{t('stats.last')}</dt><dd>{elapsed(p.start,p.end??now)}</dd></div>
      <div><dt>{t('stats.idle')}</dt><dd>{p.status==='rest'?elapsed(p.end,now):'—'}</dd></div>
    </dl>
    <small>{t('stats.counts',{calls:calls.length,errors:calls.filter(h=>h.step==='error').length,retries:p.history.filter(h=>!h.step&&h.text==='event.retry').length})}</small>
    <StateTimeline people={[p]} now={now}/>
  </>
}

const changes={added:'files.added',modified:'files.modified',deleted:'files.deleted'} as const
export function FileList({p,live}:{p:Employee;live:boolean}) {
  const files=useDetail('files',p,live)
  return <>
    <small>{t('files.info')}</small>
    {files===undefined?<p>{t('files.loading')}</p>:files===null?<p>{t('files.error')}</p>:<>
      {!files.items.length&&!files.omitted&&<p>{t('files.empty')}</p>}
      {files.items.map(({name,status},i)=><div className="file" key={i}>{name}<span className={status}>{t(changes[status])}</span></div>)}
      {!!files.omitted&&<p>{t('files.hidden')} {files.omitted}</p>}
    </>}
  </>
}

type Group={people:Employee[];select:(id:string)=>void}
export function Relations({people,select,current}:{current?:Employee}&Group) {
  const children=(p:Employee)=>people.filter(c=>c.parent===p.id)
  function node(p:Employee,tree:boolean) {
    const list=tree?children(p):[]
    return <li key={p.id}><button className="row member" onClick={()=>select(p.id)}>
      <img src={portrait(p.number)} alt=""/>{role(p)}<span>{t(p.status==='wait'?'status.waitOne':states[p.status])}</span><i className={p.status}/>
    </button>{!!list.length&&<ul>{list.map(c=>node(c,true))}</ul>}</li>
  }
  if(!current)return <ul className="tree">{people.filter(p=>!p.parent).map(p=>node(p,true))}</ul>
  const parent=people.find(p=>p.id===current.parent)
  return <>
    <h3>{t('relations.parent')}</h3>
    {parent?<ul className="tree">{node(parent,false)}</ul>:<small>{t('relations.root')}</small>}
    <h3>{t('relations.children')} · {children(current).length}</h3>
    <ul className="tree">{children(current).map(p=>node(p,true))}</ul>
  </>
}

function Bars({data}:{data:Map<string,number>}) {
  const max=Math.max(1,...data.values())
  if(!data.size)return <p>{t('stats.none')}</p>
  return <div className="bars">{[...data].sort((a,b)=>b[1]-a[1]).map(([name,n])=>
    <div key={name}><span>{name}</span><span className="track"><span style={{width:n*100/max+'%'}}/></span>{number(n)}</div>)}</div>
}

export function Usage({people,select}:Group) {
  const models=new Map<string,number>()
  for(const p of people)for(const m of p.recentUsage??[])models.set(m.model,(models.get(m.model)??0)+m.tokens)
  return <>
    <h3>{t('stats.models')}</h3>
    <small>{t('stats.eight')}</small>
    <Bars data={models}/>
    <h3>{t('stats.agents')}</h3>
    <div className="usage"><span>{t('stats.member')}</span><span>{t('stats.in')}</span><span>{t('stats.out')}</span><span>{t('stats.total')}</span></div>
    {[...people].sort((a,b)=>(b.tokens??0)-(a.tokens??0)).map(p=>
      <button key={p.id} className="usage" onClick={()=>select(p.id)}><span>{role(p)}</span><span>{number(p.input)}</span>
        <span>{number(p.output)}</span><span>{number(p.tokens)}</span></button>)}
  </>
}

export function Tools({people}:{people:Employee[]}) {
  const data=new Map<string,number>()
  for(const p of people)for(const e of p.history)if(e.step){
    const name=e.text==='tool.unknown'?t('tool.unknown'):e.text
    data.set(name,(data.get(name)??0)+1)
  }
  return <><h3>{t('stats.calls')}</h3><Bars data={data}/><small>{t('stats.note')}</small></>
}

function Calls({people,start,minutes}:{people:Employee[];start:number;minutes:number}) {
  const slots=Array.from({length:minutes},()=>({calls:0,errors:0}))
  const end=start+minutes*minute
  for(const p of people)for(const e of p.history) {
    const at=e.began??e.at
    if(!e.step||at<start||at>end)continue
    const slot=slots[Math.min(minutes-1,Math.floor((at-start)/minute))]
    slot.calls++
    if(e.step==='error')slot.errors++
  }
  const peak=Math.max(1,...slots.map(s=>s.calls))
  const period=minutes===60?t('stats.hour'):minutes===120?t('stats.twoHours'):t('stats.recent',{n:minutes})
  return <>
    <h3>{t('stats.timeline')} · {period}</h3>
    <div className="timeline">{slots.map(({calls,errors},i)=>{
      const at=start+i*minute
      const hint=`${clock(at)} – ${clock(at+minute)} · ${t('stats.tooltip',{calls,errors})}`
      return <div key={i} title={hint} aria-label={hint}><span>{calls||''}</span>
        <div style={{height:80*calls/peak+'%'}}><div style={{height:(calls?100*errors/calls:0)+'%'}}/></div>
      </div>
    })}</div>
  </>
}
