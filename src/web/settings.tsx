import {useEffect,useRef,useState} from 'react'
import {Tabs} from './analytics.tsx'
import {desktop,notify} from './desktop.ts'
import {defaults,preferences,type Preferences} from './preferences.ts'
import {lightingModes,type Lighting} from './time.ts'
import type {Notice} from './monitor.ts'
import {messages,resolveLanguage,type Choice} from './i18n/language.ts'
import {t} from './i18n/index.ts'

export function savedSettings() {
  if(desktop)return preferences(desktop.settings)
  try {
    const saved=localStorage.getItem('deskops')
    return preferences(saved?JSON.parse(saved):{fps:Number(localStorage.getItem('fps')),lighting:localStorage.getItem('lighting')})
  } catch{return defaults}
}
export function saveSettings(value:Preferences) {
  if(desktop) {
    desktop.settings=value
    window.opencode?.postMessage({action:'preferences',value})
  } else localStorage.setItem('deskops',JSON.stringify(value))
}

function tone(audio:AudioContext) {
  const osc=audio.createOscillator(),gain=audio.createGain()
  osc.frequency.value=660
  gain.gain.value=.04
  gain.gain.exponentialRampToValueAtTime(.0001,audio.currentTime+.19)
  osc.connect(gain).connect(audio.destination)
  osc.start();osc.stop(audio.currentTime+.2)
}

export function useSound(enabled:boolean,items:Notice[]) {
  const audio=useRef<AudioContext|null>(null)
  const previous=useRef(new Set<string>())
  function unlock() {
    if(!window.AudioContext)return
    audio.current??=new AudioContext()
    if(audio.current.state==='suspended')void audio.current.resume()
  }
  useEffect(()=>{
    if(!enabled)return
    window.addEventListener('pointerdown',unlock,{once:true})
    window.addEventListener('keydown',unlock,{once:true})
    return ()=>{
      window.removeEventListener('pointerdown',unlock)
      window.removeEventListener('keydown',unlock)
      void audio.current?.close();audio.current=null
    }
  },[enabled])
  useEffect(()=>{
    const keys=items.map(i=>`${i.kind}:${i.person?.id}:${i.at}`)
    if(enabled&&audio.current?.state==='running'&&keys.some(k=>!previous.current.has(k)))tone(audio.current)
    previous.current=new Set(keys)
  },[items,enabled])
  return ()=>{unlock();if(audio.current)tone(audio.current)}
}

type Props={
  cli:boolean
  value:Preferences; change:(value:Preferences)=>void; source:()=>void; report:()=>void
  initialTab:string; pinned:boolean; sound:()=>void; resetView:()=>void; locale:string
}
export function Settings({cli,initialTab,value:p,change,source,report,pinned,sound,resetView,locale}:Props) {
  const [tab,setTab]=useState(initialTab)
  const [error,setError]=useState('')
  function update(patch:Partial<Preferences>) {
    setError('')
    change({...p,...patch})
  }
  const flag=(key:keyof Preferences,title:string)=><label>{title}
    <input type="checkbox" checked={!!p[key]} onChange={e=>{
      update({[key]:e.target.checked})
      if(key==='sound'&&e.target.checked)sound()
    }}/>
  </label>
  const number=(key:keyof Preferences,title:string,min=1,max=1440)=><label>{title}
    <input key={String(p[key])} type="number" min={min} max={max} defaultValue={Number(p[key])}
      onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}
      onBlur={e=>{
        const n=e.currentTarget.valueAsNumber
        if(!Number.isInteger(n)||n<min||n>max) {
          e.currentTarget.value=String(p[key])
          setError(t('settings.invalid',{title,min,max}))
        }else update({[key]:n})
      }}/>
  </label>
  return <>
    <h2>{t('settings.title')}</h2>
    <Tabs names={['tab.general','tab.display','tab.monitor','tab.alerts','tab.behavior']} tab={tab} change={name=>{setTab(name);setError('')}}/>
    {tab==='tab.general'&&<>
      <label>{t('settings.language')}
        <select value={p.language} onChange={e=>update({language:e.target.value as Choice})}>
          <option value="auto">{t(desktop?'settings.host':'settings.browser')} ({messages[resolveLanguage('auto',locale)]['language.name']})</option>
          {Object.entries(messages).map(([code,labels])=><option key={code} value={code}>{labels['language.name']}</option>)}
        </select>
      </label>
      {desktop&&flag('autoOpen',t('settings.autoOpen'))}
      {desktop?<label>{t('settings.follow')}
        <input type="checkbox" checked={!pinned} onChange={()=>pinned?notify('pin',''):source()}/>
      </label>:!cli&&flag('demoStart',t('settings.demo'))}
      {!cli&&<button className="row" onClick={source}>{desktop?t('settings.tabs'):t('settings.sources')} →</button>}
      <button className="row" onClick={report}>{t('settings.report')}</button>
      <small>{t(desktop?'settings.pin':cli?'cli.source':'settings.link')}</small>
    </>}
    {tab==='tab.display'&&<>
      <label>{t('settings.fps')}<select value={p.fps} onChange={e=>update({fps:+e.target.value})}>
        <option value="30">30 FPS</option><option value="15">15 FPS</option></select></label>
      <label>{t('settings.lighting')}<select value={p.lighting} onChange={e=>update({lighting:e.target.value as Lighting})}>
        {Object.entries(lightingModes).map(([id,name])=><option key={id} value={id}>{t(name)}</option>)}</select></label>
      <small>{t('settings.hours')}</small>
      {flag('compact',t('settings.compact'))}
      {flag('links',t('settings.links'))}
      <div className="controls">
        <button aria-label={t('settings.out')} onClick={()=>update({zoom:Math.max(1,p.zoom-.25)})}>−</button>
        <button onClick={()=>{update({zoom:1});resetView()}}>{t('settings.fit')}</button>
        <button aria-label={t('settings.in')} onClick={()=>update({zoom:Math.min(3,p.zoom+.25)})}>+</button>
        <span>{p.zoom*100}%</span>
      </div>
      <small>{t('settings.keys')}</small>
    </>}
    {tab==='tab.monitor'&&<>
      {number('moderate',t('settings.moderate'),1,p.high-1)}
      {number('high',t('settings.high'),p.moderate+1,100)}
      <small>{t('settings.trigger')}</small>
      {number('slow',t('settings.slow'))}
      {number('wait',t('settings.wait'),1,p.warn-1)}
      {number('warn',t('settings.warn'),p.wait+1,p.urgent-1)}
      {number('urgent',t('settings.urgent'),p.warn+1)}
    </>}
    {tab==='tab.alerts'&&<>
      {flag('sound',t('settings.sound'))}
      <small>{t('settings.soundHint')}</small>
      {flag('errors',t('settings.errors'))}{flag('permissions',t('settings.permissions'))}
      {flag('questions',t('settings.questions'))}{flag('long',t('settings.long'))}{flag('lost',t('settings.lost'))}
    </>}
    {tab==='tab.behavior'&&<>
      {number('coffee',t('settings.coffee'),1,Math.min(1440,p.sofa*60-1))}
      {number('sofa',t('settings.sofa'),Math.floor(p.coffee/60)+1,p.leave-1)}
      {number('leave',t('settings.leave'),p.sofa+1)}
      {flag('leadRest',t('settings.lead'))}{flag('animations',t('settings.animations'))}{flag('eva',t('settings.eva'))}
      <small>{t('settings.breaks')}</small>
    </>}
    {error&&<p role="alert">{error}</p>}
    <button className="reset" onClick={()=>{change(defaults);resetView();setError('');if(desktop)notify('pin','')}}>{t('settings.reset')}</button>
  </>
}
