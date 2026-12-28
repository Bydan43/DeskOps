import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {useTranslation} from 'react-i18next'
import {t,clock as formatClock,locale,message,setLanguage} from './i18n/index.ts'
import {resolveLanguage} from './i18n/language.ts'
import { createRoot } from 'react-dom/client'
import '@fontsource/ibm-plex-mono/latin-600.css'
import '@fontsource/ibm-plex-mono/cyrillic-600.css'
import './style.css'
import 'pixi.js/unsafe-eval'
import { apiUrl, desktop, notify, portrait, type DesktopFeed } from './desktop.ts'
import { counts, results, scenarios, states, type Employee, type Entry, type Project, type Root, type Scenario, type Snapshot, type Status } from '../shared.ts'
import { createStage, type Display } from './stage.ts'
import { elapsed, FileList, Meter, operation, Overview, pad, Relations, role, SettingsContext, StateTimeline, Tabs, Tools, Usage } from './analytics.tsx'
import { useContexts } from './details.ts'
import { longCall, officeTime } from './time.ts'
import { Settings, savedSettings, saveSettings, useSound } from './settings.tsx'
import { attention, matchesFilter, toolLabel } from './monitor.ts'
import logo from '../../media/design/logo.svg?inline'
import type {Preferences} from './preferences.ts'

const icons = {
  links:'M8 1h8v7h-3v3h8v5h3v7h-8v-7h3v-3H5v3h3v7H0v-7h3v-5h8V8H8z',
  bell:'M10 1h4v2h3v2h2v9h2v2h2v3H1v-3h2v-2h2V5h2V3h3zm-1 20h6v2H9z',
  report:'M2 11h5v10H2zm8-8h5v18h-5zm8 4h5v14h-5z',
  work:'M5 2h3v2h3v2h3v2h3v2h3v4h-3v2h-3v2h-3v2H8v2H5z',
  rest:'M3 6h14v2h5v9h-5v4H3zm14 5v3h2v-3zM5 1h2v3H5zm5 0h2v3h-2zM6 9v9h2V9z',
  people:'M5 3h7v7H5zm10 1h5v6h-5zM4 12h9v2h2v7H2v-7h2zm12 0h4v2h2v7h-5v-8h-1z',
  down:'M3 7h4v3h3v3h4v-3h3V7h4v4h-3v3h-3v3H9v-3H6v-3H3z',
  timer:'M9 1h6v3h-2v2h4v2h2V6h3v3h-2v2h1v7h-2v2h-2v2H7v-2H5v-2H3v-8h2V8h2V6h4V4H9zm-1 8v2H6v6h2v2h8v-2h2v-6h-2V9zm3 1h2v4h3v2h-5z',
  settings:'M10 1h4v3l3 1 2-2 3 3-2 2 1 2h3v4h-3l-1 2 2 2-3 3-2-2-3 1v3h-4v-3l-3-1-2 2-3-3 2-2-1-2H0v-4h3l1-2-2-2 3-3 2 2 3-1zM8 9v6h8V9z',
  arrow:'M5 5h14v14h-3v-9L5 21l-2-2L14 8H5z'
}
function Icon({name}:{name:keyof typeof icons}) {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path fillRule="evenodd" d={icons[name]}/></svg>
}
const hostLocale=()=>desktop?.locale??navigator.language
function task(p:Employee) {
  if(p.status==='wait'&&p.requests?.length)return [...new Set(p.requests.map(q=>message(q.name)))].join(' · ')
  if(p.reason||p.task)return message(p.reason||p.task!)
  if(p.result)return t(results[p.result])
  if(p.status!=='work')return statusName(p.status)
  return p.tool?toolLabel(p.tool):t(`status.${p.phase??'processing'}`)
}
const hints={
  work:'hint.work',
  wait:'hint.wait',
  rest:'hint.rest',
  error:'hint.error',unknown:'hint.unknown'
} as const
const statusName=(s:Status)=>t(s==='wait'?'status.waitOne':states[s])
function duration(p:Employee,clock:number) {
  return p.status==='rest'?elapsed(p.end,clock):operation(p,clock)
}
function SlowCall({person,now,minutes,brief=false}:{person:Employee;now:number;minutes:number;brief?:boolean}) {
  const call=longCall(person,now,minutes)
  if(!call)return null
  const label=toolLabel(call.name)
  return <small className="slow">{t('alert.long')}{brief&&task(person)===label?'':`: ${label}`} · {elapsed(call.began,now)}</small>
}
function PanelHint() {
  const [target,set]=useState<HTMLElement>()
  useEffect(()=>{
    let timer:number
    const hide=()=>{clearTimeout(timer);set(undefined)}
    const show=(event:Event)=>{
      hide()
      const el=(event.target as Element).closest<HTMLElement>('[data-hint]')
      if(el?.closest('header,footer'))timer=window.setTimeout(()=>set(el),event.type==='focusin'?0:220)
    }
    const events={pointerover:show,focusin:show,pointerout:hide,focusout:hide,pointerdown:hide,keydown:hide}
    for(const [name,fn] of Object.entries(events))document.addEventListener(name,fn)
    return ()=>{clearTimeout(timer);for(const [name,fn] of Object.entries(events))document.removeEventListener(name,fn)}
  },[])
  if(!target?.isConnected)return null
  const r=target.getBoundingClientRect()
  const left=`clamp(6px,${r.left+r.width/2}px - 10em,100vw - 20em - 6px)`
  return <aside className="panel-hint" role="tooltip" style={{left,...(target.closest('header')?
    {top:r.bottom+8}:{bottom:window.innerHeight-r.top+8})}}>{target.dataset.hint}</aside>
}
function Metrics({people,demo}:{people:Employee[];demo:boolean}) {
  const tokens=people.length&&people.every(p=>p.tokens!=null)?people.reduce((n,p)=>n+p.tokens!,0):undefined
  const cost=people.length&&people.every(p=>p.cost!=null)?people.reduce((n,p)=>n+p.cost!,0):undefined
  const usd=cost==null?'—':(cost>0&&cost<.000001?'< ':'')+'$'+(cost?Math.max(.000001,cost):0).toLocaleString(locale(),{minimumFractionDigits:2,maximumFractionDigits:6})
  return <>
    <div className="metrics">
      <div>{t('stats.tokens')}<strong>{tokens?.toLocaleString(locale())??'—'}</strong></div>
      <div>{t('stats.cost')} · {demo?t('stats.demo'):'OpenCode'}<strong>{usd}</strong></div>
    </div>
    {!demo&&<small>{t(people.length===1?'stats.estimate':'stats.estimates')}</small>}
  </>
}

const steps={running:'status.work',completed:'step.completed',error:'step.error',unknown:'step.unknown'} as const
function Journal({people,gap,select,now}:{people:Employee[];gap?:boolean;select?:(id:string)=>void;now:number}) {
  const rows:(Entry & {person:Employee;count:number})[]=[]
  const entries=people.flatMap(person=>person.history.map(h=>({...h,person}))).sort((a,b)=>b.at-a.at).slice(0,50)
  for(const entry of entries) {
    const prev=rows.at(-1)
    if(entry.step&&prev?.person===entry.person&&prev.text===entry.text&&prev.step===entry.step&&
       Math.floor(prev.at/1000)===Math.floor(entry.at/1000))prev.count++
    else rows.push({...entry,count:1})
  }
  return <>
    <h3>{select?t('log.office'):t('log.recent')}</h3>
    {gap&&<p>{t('log.gap')}</p>}
    {!rows.length?<small>{t('log.empty')}</small>:<div className="journal" tabIndex={0} aria-label={t('log.title')}>
      {rows.map(({at,began,text,step,person,count},i)=>{
        const end=step==='running'?now:at
        const content=<><time>{formatClock(at)}</time>
          <span>{select&&<small>{role(person)}</small>}{step?toolLabel(text,true):message(text)}{count>1?` ×${count}`:''}</span>
          <span className={step}>{step&&t(steps[step])}{count===1&&began!=null&&step!=='unknown'&&
            <small>{end>=began&&end-began<1000?t('log.ms',{ms:end-began}):elapsed(began,end)}</small>}</span></>
        return select?<button className="log" key={i} onClick={()=>select(person.id)}>{content}</button>:
          <div className="log" key={i}>{content}</div>
      })}
    </div>}
  </>
}

function Source({open}:{open:(query:string)=>void}) {
  const [projects,setProjects]=useState<Project[]>()
  const [project,setProject]=useState('')
  const [roots,setRoots]=useState<Root[]>()
  const [error,setError]=useState(false)
  useEffect(()=>{
    const ctrl=new AbortController()
    setError(false)
    fetch(project?'/api/roots?project='+encodeURIComponent(project):'/api/projects',{signal:ctrl.signal})
      .then(async r=>{if(!r.ok)throw Error();return r.json()})
      .then(data=>{
        if(ctrl.signal.aborted)return
        if(project)setRoots(data)
        else setProjects(data)
      })
      .catch(()=>{if(!ctrl.signal.aborted)setError(true)})
    return ()=>ctrl.abort()
  },[project])
  return <>
    <h2>{t('source.readOnly')}</h2>
    <label>{t('source.project')} <select value={project} onChange={e=>{setRoots(undefined);setProject(e.target.value)}}>
      <option value="">{t('source.choose')}</option>
      {projects?.map(p=><option key={p.id} value={p.id}>{p.name||t('source.project')} · {p.id.slice(0,8)}</option>)}
    </select></label>
    {error?<p role="alert">{t('source.fail')}</p>:
      !projects||project&&!roots?<p>{t('source.sync')}</p>:roots&&<>
        <p>{roots.length?t('source.root'):t('source.empty')}</p>
        {roots.map(s=><button className="row" key={s.id} onClick={()=>open(new URLSearchParams({project,root:s.id}).toString())}>
          {s.id} · {new Date(s.updated).toLocaleString(locale())}
        </button>)}
      </>}
  </>
}

function OfficeView({query,change,automatic,cli}:{query:string;change:(query:string)=>void;automatic:boolean;cli:boolean}) {
  const scenario=new URLSearchParams(query).get('demo') as Scenario|null
  const [snapshot,setSnapshot]=useState<Snapshot>({connection:'syncing',updated:0,people:[]})
  const [selected,setSelected]=useState<string>()
  const [filter,setFilter]=useState<Status>()
  const [panel,setPanel]=useState<'settings'|'history'|'source'|'scenario'|'staff'|'report'|'alerts'>()
  const [tab,setTab]=useState('tab.overview')
  const [report,setReport]=useState('tab.summary')
  const [hover,setHover]=useState<{id:string;x:number;y:number}>()
  const [session,setSession]=useState<DesktopFeed>()
  const [back,setBack]=useState<string>()
  const [prefs,setPrefs]=useState(savedSettings)
  const [automaticTag,setTag]=useState(hostLocale)
  const {i18n}=useTranslation()
  useLayoutEffect(()=>setLanguage(resolveLanguage(prefs.language,automaticTag)),[prefs.language,automaticTag])
  const [settingsTab,setSettingsTab]=useState('tab.general')
  function openSettings(tab:string) {
    setSettingsTab(tab)
    setPanel('settings')
  }
  const [unsaved,setUnsaved]=useState(false)
  function configure(value:Preferences) {
    setPrefs(value)
    if(value.links)setFilter(undefined)
    try {saveSettings(value);setUnsaved(false)} catch{setUnsaved(true)}
  }
  const {fps,lighting}=prefs
  const [now,setNow]=useState(Date.now)
  const [away,setAway]=useState(new Set<string>())
  const {minute,light}=officeTime(new Date(now),lighting)
  const [broken,setBroken]=useState(false)
  const host=useRef<HTMLDivElement>(null)
  const stage=useRef<Awaited<ReturnType<typeof createStage>>>(undefined)
  const dialog=useRef<HTMLDialogElement>(null)
  const {people,connection,updated}=snapshot
  const connectionName=t(`connection.${connection}`)
  const freshness=updated?t('map.updated',{time:formatClock(updated)}):t('map.noSnapshot')
  const summary=counts(people)
  const leadWaiting=people.some(p=>!p.parent&&p.status==='wait')
  const staff=people.filter(p=>p.parent).sort((a,b)=>a.number-b.number)
  const current=people.find(p=>p.id===selected)??people[0]
  const parent=people.find(p=>p.id===current?.parent)
  const stale=connection==='offline'||connection==='syncing'
  const clock=stale?updated:now
  const live=connection==='connected'
  const hovered=!panel&&hover&&!away.has(hover.id)?people.find(p=>p.id===hover.id):undefined
  const contexts=useContexts(people,live,current,hovered,panel==='staff')
  const context=current&&contexts.get(current.id)
  const alerts=attention(snapshot,now,prefs)
  const sound=useSound(prefs.sound,alerts)
  const display:Display={snapshot,selected:current?.id,filter,fps,day:scenario==='day'||scenario==='offline',live:!scenario||scenario==='rest',now,minute,light,settings:prefs,contexts}
  const latest=useRef(display)
  latest.current=display
  function choose(id:string) { setSelected(id);setBack(undefined) }
  useEffect(()=>{
    const tick=()=>{if(!document.hidden)setNow(Date.now())}
    const timer=setInterval(tick,1000)
    document.addEventListener('visibilitychange',tick)
    let active=true
    let disconnect:()=>void
    let target:string|undefined
    function selectTarget(id:string){
      if(target===id)return
      target=id
      setSelected(id);setBack(undefined);setPanel(undefined);setFilter(undefined)
    }
    if(desktop) {
      const receive=(e:Event)=>{
        const data=(e as CustomEvent<DesktopFeed&{locale?:string}>).detail
        if(desktop&&typeof data.locale==='string'){
          desktop.locale=data.locale
          setTag(data.locale)
        }
        if(!data.snapshot)return
        selectTarget(data.target)
        setSession(data);setSnapshot(data.snapshot)
      }
      window.addEventListener('opencode:message',receive)
      notify('ready')
      disconnect=()=>window.removeEventListener('opencode:message',receive)
    } else {
      const languageChanged=()=>setTag(navigator.language)
      window.addEventListener('languagechange',languageChanged)
      const feed=new EventSource(apiUrl('/api/office?'+query))
      let interrupted=false
      feed.onmessage=e=>{
        if(!active)return
        const next:Snapshot&{target?:string}=JSON.parse(e.data)
        if(cli)selectTarget(next.target??'')
        if(interrupted&&!scenario)next.gap=true
        setSnapshot(s=>!cli&&!next.updated&&s.updated?{...s,connection:next.connection,gap:true}:next)
      }
      feed.onerror=()=>{
        interrupted=true
        if(active)setSnapshot(s=>({...s,connection:'offline',gap:true}))
      }
      disconnect=()=>{feed.close();window.removeEventListener('languagechange',languageChanged)}
    }
    createStage(host.current!,choose,setAway).then(s=>{
      if(!active)return s.destroy()
      stage.current=s;s.update(latest.current)
    }).catch(()=>setBroken(true))
    return ()=>{active=false;disconnect();clearInterval(timer);document.removeEventListener('visibilitychange',tick);stage.current?.destroy()}
  },[query,scenario,cli])
  useEffect(()=>stage.current?.update(latest.current),[snapshot,current?.id,filter,prefs,contexts,now,minute,light,i18n.language])
  useEffect(()=>{
    setHover(undefined)
    if(panel==='history')setTab('tab.overview')
    if(panel==='report')setReport('tab.summary')
    if(panel==='scenario')notify('list')
    if(panel)dialog.current?.showModal()
    else dialog.current?.close()
  },[panel])
  useEffect(()=>{if(dialog.current)dialog.current.scrollTop=0},[tab,report,current?.id])
  useEffect(()=>{
    function key(e:KeyboardEvent) {
      if(panel)return
      if(e.key==='Escape'){
        if(prefs.links){configure({...prefs,links:false});return}
        setFilter(undefined);stage.current?.magnify(0)
      }
      if(['ArrowRight','ArrowLeft'].includes(e.key)) {
        const list=people.filter(p=>matchesFilter(p,filter))
        const index=list.indexOf(current)
        if(list.length)choose(list[(index+(e.key==='ArrowRight'?1:-1)+list.length)%list.length].id)
      }
      if(e.key==='+'||e.key==='=')stage.current?.magnify(.5)
      if(e.key==='-')stage.current?.magnify(-.5)
      if(e.key==='0')stage.current?.magnify(0)
    }
    window.addEventListener('keydown',key)
    return ()=>window.removeEventListener('keydown',key)
  },[people,filter,current,panel,prefs])
  const inspect=()=>setPanel('history')
  const show=(id:string)=>{choose(id);setTab('tab.overview');setFilter(undefined);inspect()}
  function peek(target:EventTarget) {
    const button=(target as HTMLElement).closest<HTMLElement>('.agent')
    if(!button)return
    const rect=button.getBoundingClientRect()
    setHover({id:button.dataset.id!,x:rect.left,y:rect.top})
  }
  const name=current?.number?current.role||t('agent'):current?role(current):'Lead'
  const tool=current?.active&&current.tool?toolLabel(current.tool):undefined
  const rawTool=current?.tool==='tool.unknown'?tool:current?.tool
  const activity=current?.status==='rest'
    ? [away.has(current.id)?t('status.away'):t('status.rest'),current.result&&t(results[current.result])].filter(Boolean).join(' · ')
    : current&&task(current)
  return <SettingsContext.Provider value={prefs}>
    {!panel&&<PanelHint/>}
    <header>
      <h1 data-hint={t('hint.title')}><img alt="" src={logo}/>DeskOps</h1>
      <span className="divider"/>
      <button className="source" aria-description={connectionName} onClick={()=>setPanel('scenario')} data-hint={`${connectionName} · ${cli?'OpenCode CLI':t(desktop?'hint.switch':'hint.source')}`}>
        <i className={connection==='syncing'?'wait':stale?'lost':''}/>{cli?'OpenCode CLI':scenario?t('connection.demo'):session?.pin?t('source.pinned'):'OpenCode'}<Icon name="down"/>
      </button>
      <nav aria-label={t('header.statuses')}>
        <button className="staff" onClick={()=>setPanel('staff')} data-hint={t('hint.staff')} aria-label={`${t('header.staff')} ${updated?staff.length:'—'}`}>
          <Icon name="people"/><span>{t('header.staff')}</span> <strong>{updated?staff.length:'—'}</strong>
        </button>
        {(['work','wait','error','rest','unknown'] as const).map(s=>{
          if(s==='unknown'&&!summary.unknown)return null
          const withLead=s==='wait'&&leadWaiting
          const label=withLead&&!summary.wait?t('status.waitOne'):t(states[s])
          const value=withLead?(summary.wait?`${summary.wait} + Lead`:'Lead'):summary[s]
          return <button key={s} className={s} data-hint={`${t(hints[s])}.${s==='rest'&&away.size?` ${t('status.away')}: ${away.size}.`:''} ${t(filter===s?'hint.clear':'hint.select')}`} aria-label={`${label} ${value}`} onClick={()=>{
            if(prefs.links)configure({...prefs,links:false})
            setFilter(filter===s?undefined:s)
          }} aria-pressed={filter===s}>
            {s==='work'||s==='rest'?<Icon name={s}/>:<b aria-hidden="true">{s==='error'?'!':'?'}</b>}
            <span>{label}</span> <strong>{value}</strong>
            {s==='rest'&&away.size>0&&<small>{t('status.away')}: {away.size}</small>}
          </button>
        })}
      </nav>
      <span className="divider actions-divider"/>
      <button aria-label={t('header.links')} aria-pressed={prefs.links} data-hint={t('hint.links')}
        onClick={()=>configure({...prefs,links:!prefs.links})}><Icon name="links"/></button>
      <button className={'bell '+(alerts[0]?.kind??'')} aria-label={`${t('header.alerts')} ${alerts.length}`} data-hint={t('hint.alerts')}
        onClick={()=>setPanel('alerts')}><Icon name="bell"/>{alerts.length>0&&<b>{alerts.length}</b>}</button>
      <button aria-label={t('header.report')} data-hint={t('hint.report')} onClick={()=>setPanel('report')}><Icon name="report"/></button>
      <button aria-label={t('settings.title')} data-hint={t('hint.settings')} onClick={()=>openSettings('tab.general')}><Icon name="settings"/></button>
    </header>
    <main ref={host} aria-label={t('map.name')} data-light={light}
      onPointerOver={e=>{if(e.pointerType==='mouse')peek(e.target)}} onPointerOut={()=>setHover(undefined)}
      onFocus={e=>peek(e.target)} onBlur={()=>setHover(undefined)} onClick={()=>setHover(undefined)}>
      <svg className="links" aria-hidden="true"><defs>{['parent','child'].map(kind=>
        <marker key={kind} id={'arrow-'+kind} markerWidth="7" markerHeight="7" refX="6" refY="3" orient="auto">
          <path d="M0 0L6 3L0 6Z" fill={kind==='child'?'#38f7c5':'#74cdff'}/>
        </marker>)}</defs></svg>
      {prefs.links&&!stale&&current&&<div className="keyline">{away.has(current.id)?t('map.away'):
        <><span>{t('relations.parent')}</span> → {role(current)} → <b>{t('relations.children')}</b> · {t('map.visible')} {people.filter(p=>(p.id===current.parent||p.parent===current.id)&&!away.has(p.id)).length}</>}</div>}
      {hover&&hovered&&<aside role="tooltip" className={'peek '+hovered.status}
        style={{left:`clamp(8px, ${hover.x}px - 8.5em, 100vw - 17em - 8px)`,
          top:hover.y>window.innerHeight/2?undefined:hover.y+10,
          bottom:hover.y>window.innerHeight/2?window.innerHeight-hover.y+105:undefined}}>
        <div><i/>{role(hovered)}<time>{duration(hovered,clock)}</time></div>
        <small>{hovered.model??'—'}</small>
        <span>{hovered.status==='rest'?t('status.rest'):task(hovered)}</span>
        {hovered.status==='wait'&&hovered.requests?.[0]&&<small>{t('stats.wait')} {hovered.requests[0].observed?'≥ ':''}{elapsed(hovered.requests[0].at,clock)}</small>}
        {!stale&&<SlowCall person={hovered} now={now} minutes={prefs.slow} brief/>}
        <Meter value={contexts.get(hovered.id)}/>
      </aside>}
      {broken&&<strong>{t('map.load')}</strong>}
      {stale&&<strong>{cli&&!selected&&connection==='syncing'?t('cli.source'):session&&!session.target?t('map.local'):
        `${connectionName} · ${freshness}`}</strong>}
    </main>
    <footer>
      {current?<><button className="identity" onClick={inspect} data-hint={`${role(current)} · ${statusName(current.status)}. ${t('hint.employee')}`}>
        <img src={portrait(current.number)} alt=""/>
        <span className="truncate">{name}</span>
        {!!current.number&&<span className="number">#{pad(current.number)}</span>}
        <i className={current.status}/>
      </button>
      <span className="divider"/>
      <button className="telemetry" onClick={inspect} data-hint={t('hint.model',{model:current.model??'—',provider:current.provider??'—'})}>
        <span className="truncate">{current.model??'—'}</span><Meter value={context}/>
      </button>
      <span className="divider telemetry-divider"/>
      <button className="task" onClick={inspect} data-hint={t('hint.activity',{activity:activity??'—'})}><span>{activity}</span></button>
      {tool&&<>
        <span className="divider between"/>
        <button className="tool" onClick={inspect} data-hint={`${t('tool.unknown')}: ${tool}${current.command?' · '+current.command:''}${current.extra?' · '+t('hint.extra')+' '+current.extra:''}`}>
          <b>
            <span className="truncate">{current.command||!current.task?rawTool:tool}</span>
            {!current.command&&current.task&&<span className="compact truncate">{rawTool}</span>}
            {!!current.extra&&<span>+{current.extra}</span>}
          </b>
          {current.command&&<code className="truncate">{current.command}</code>}
        </button>
      </>}
      <span className="divider"/>
      <time tabIndex={0} data-hint={t(current.status==='rest'?'hint.idle':current.active?'hint.call':'hint.run')+(stale?' · '+t('hint.stale'):'')}>
        <Icon name={current.status==='rest'?'rest':'timer'}/>{duration(current,clock)}</time>
      {desktop&&!scenario&&<button className="primary" aria-label={t('open')} data-hint={t('hint.open')} onClick={()=>notify('open',current.id)}><span>{t('open')}</span><Icon name="arrow"/></button>}
      </>:!cli&&<button data-hint={t('hint.pick')} onClick={()=>setPanel('scenario')}>{t('source.pick')}</button>}
    </footer>
    <dialog ref={dialog} onCancel={()=>setPanel(undefined)} onClick={e=>{if(e.target===dialog.current)setPanel(undefined)}}>
      <section key={panel==='history'?current?.id:panel} className={panel}>
        <button className="close" aria-label={t('close')} onClick={()=>setPanel(undefined)}>×</button>
        {panel==='scenario'&&desktop&&<>
          <h2>{t('settings.tabs')}</h2>
          <button className="row" aria-pressed={!session?.pin} onClick={()=>{notify('pin','');setPanel(undefined)}}>{t('settings.follow')}</button>
          <p>{t('source.pin')}</p>
          {session?.tabs.map(item=><button className="row" key={item.id} aria-pressed={item.id===session.pin}
            onClick={()=>{notify('pin',item.id);setPanel(undefined)}}>{t(item.busy?'status.work':'status.open')} · {item.id}</button>)}
        </>}
        {panel==='scenario'&&cli&&<><h2>OpenCode CLI</h2><p>{t('cli.source')}</p></>}
        {panel==='scenario'&&!desktop&&!cli&&<>
          <h2>{t('source.title')}</h2>
          {automatic&&<button className="row" onClick={()=>change('current=1')}>{t('source.current')}</button>}
          <button className="row" onClick={()=>setPanel('source')}>{t('source.select')}</button>
          <h3>{t('source.demo')}</h3>
          {Object.entries(scenarios).map(([id,name])=><button key={id} className="row" onClick={()=>change('demo='+id)}>
            {t(name)}{scenario===id?' · '+t('source.again'):''}
          </button>)}
        </>}
        {panel==='alerts'&&<>
          <h2>{t('header.alerts')} · {alerts.length}</h2>
          <small>{stale?t('alert.gap'):t('alert.info')}</small>
          {!alerts.length&&<p>{stale?t('alert.noData'):t('alert.empty')}</p>}
          {alerts.map(({kind,person,text,at,observed},i)=><button key={i} className={'row alert '+kind}
            onClick={()=>person?show(person.id):setPanel('scenario')}>
            <b>{person?role(person):t('source.title')}</b><time>{observed&&'≥ '}{elapsed(at,clock)}</time>
            <span>{text}</span>
            {observed&&at!=null&&<small>{t('alert.since',{time:formatClock(at,false)})}</small>}
          </button>)}
          <button className="reset" onClick={()=>openSettings('tab.alerts')}>{t('alert.configure')}</button>
        </>}
        {panel==='staff'&&<>
          <h2>{t('header.staff')} · {updated?staff.length:'—'}</h2>
          {away.size>0&&<small>{t('status.away')}: {away.size}. {t('staff.return')}</small>}
          <button className="row" onClick={()=>setPanel('report')}>{t('settings.report')}</button>
          {stale&&<p>{connectionName} · {freshness}</p>}
          {updated>0&&!staff.length&&<p>{t('staff.empty')}</p>}
          {staff.map(p=><button className="row member roster" key={p.id} onClick={()=>{
            choose(p.id);setFilter(undefined);setPanel('history')
          }}>
            <img src={portrait(p.number)} alt=""/>
            {role(p)}
            <span>{away.has(p.id)?t('status.away'):p.result&&p.status==='rest'?t(results[p.result]):statusName(p.status)}</span>
            <Meter value={contexts.get(p.id)??(stale?null:contexts.get(p.id))}/><i className={p.status}/>
          </button>)}
          <p>{t('staff.excluded')}</p>
        </>}
        {panel==='source'&&<Source open={change}/>}
        {panel==='settings'&&<>
          <Settings cli={cli} initialTab={settingsTab} value={prefs} locale={automaticTag} change={configure} source={()=>setPanel('scenario')} report={()=>setPanel('report')}
            pinned={!!session?.pin} sound={sound} resetView={()=>stage.current?.magnify(0)}/>
          {unsaved&&<p role="alert">{t('settings.unsaved')}</p>}
        </>}
        {panel==='report'&&<>
          <h2>{t('header.report')}</h2>
          <small>{connectionName} · {stale?freshness:t('stats.excluded')}</small>
          <Tabs names={['tab.summary','tab.activity','tab.tokens','tab.tools','tab.tree','tab.log']} tab={report} change={setReport}/>
          {report==='tab.summary'&&<>
            <h3>{t('relations.children')} · {staff.length}</h3>
            <div className="totals">{(['work','wait','error','rest'] as const).map(s=>
              <button key={s} className={s} onClick={()=>{setFilter(s);setPanel(undefined)}}>
                <strong>{summary[s]}</strong>{t(states[s])}
              </button>)}</div>
            <p>{t('stats.runs',{done:staff.filter(p=>p.result==='succeeded').length,stopped:staff.filter(p=>p.result==='interrupted').length,errors:summary.error})}</p>
            <Metrics people={staff} demo={!!scenario}/>
          </>}
          {report==='tab.activity'&&<StateTimeline people={people} now={clock} select={show}/>}
          {report==='tab.tools'&&<Tools people={staff}/>}
          {report==='tab.tokens'&&<Usage people={staff} select={show}/>}
          {report==='tab.tree'&&<Relations people={people} select={show}/>}
          {report==='tab.log'&&<Journal people={people} now={clock} gap={snapshot.gap} select={show}/>}
        </>}
        {panel==='history'&&current&&<>
          <h2><img src={portrait(current.number)} alt=""/>{scenario?t('connection.demo')+' · ':''}{role(current)}</h2>
          <small>{connectionName} · {current.profile||current.role||'—'} · {current.id}</small>
          <div className="status" title={t(hints[current.status])}><i className={current.status}/>{statusName(current.status)}
            {away.has(current.id)&&' · '+t('status.away')}
            {current.result&&` · ${t(results[current.result])}`} · {elapsed(current.start,current.end??clock)}</div>
          <Tabs names={['tab.overview','tab.actions','tab.files','tab.links']} tab={tab} change={setTab}/>
          {tab==='tab.overview'&&<>
          {current.requests?.map((q,i)=><small key={i}>{message(q.name)} · {t(q.observed?'history.observed':'history.wait')} {elapsed(q.at,clock)}</small>)}
          {!stale&&longCall(current,now,prefs.slow)&&<>
            <SlowCall person={current} now={now} minutes={prefs.slow}/>
            <small>{t('history.slow',{n:prefs.slow})}</small>
          </>}
          {(current.reason||current.task||current.status==='work'&&!current.active)&&<p>{task(current)}</p>}
          {current.active&&current.tool&&<p>{t('tool.unknown')}: {toolLabel(current.tool,true)}{current.extra?` +${current.extra}`:''}{current.command&&` · ${current.command}`} · {operation(current,clock)}</p>}
          <Overview p={current} now={clock} context={context}/>
          <Metrics people={[current]} demo={!!scenario}/>
          {parent&&<button className="row" onClick={()=>{setBack(current.id);setSelected(parent.id)}}>{t('history.parent')} {role(parent)} →</button>}
          {back&&<button className="row" onClick={()=>choose(back)}>{t('history.back')}</button>}
          {desktop&&!scenario&&<button className="row" onClick={()=>notify('open',current.id)}>{t('history.open')}</button>}
          </>}
          {tab==='tab.actions'&&<>
            <Journal people={[current]} now={clock} gap={snapshot.gap}/>
            {!scenario&&<small>{t('history.hidden')}</small>}
          </>}
          {tab==='tab.files'&&<FileList p={current} live={live}/>}
          {tab==='tab.links'&&<Relations current={current} people={people} select={show}/>}
        </>}
      </section>
    </dialog>
  </SettingsContext.Provider>
}
function App({automatic,cli=false}:{automatic:boolean;cli?:boolean}) {
  const [source,set]=useState(()=>{
    if(cli)return {query:'current=1',id:0}
    const demo=new URLSearchParams(location.search).get('demo')
    const saved=desktop?null:sessionStorage.getItem('office')
    const query=demo&&Object.hasOwn(scenarios,demo)?'demo='+demo:!desktop&&savedSettings().demoStart?'demo=day':
      saved?.startsWith('project=')?saved:automatic?'current=1':'demo=day'
    return {query,id:0}
  })
  return <OfficeView key={source.id} query={source.query} automatic={automatic} cli={cli} change={query=>{
    if(query.startsWith('project='))sessionStorage.setItem('office',query)
    if(query==='current=1')sessionStorage.removeItem('office')
    if(location.search)window.history.replaceState(null,'',location.pathname)
    set({query,id:source.id+1})
  }}/>
}
setLanguage(resolveLanguage(savedSettings().language,hostLocale()))
const favicon=document.querySelector<HTMLLinkElement>('link[rel="icon"]')
if(favicon)favicon.href=logo
const root=createRoot(document.getElementById('root')!)
if(desktop)root.render(<App automatic/>)
else fetch(apiUrl('/api/start')).then(async response=>{
  if(!response.ok)throw Error()
  const {current,cli}=await response.json()
  root.render(<App automatic={current} cli={cli}/>)
}).catch(()=>root.render(<button onClick={()=>location.reload()}>{t('source.retry')}</button>))
