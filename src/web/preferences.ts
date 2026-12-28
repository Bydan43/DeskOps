import {lightingModes, type Lighting} from './time.ts'
import type {Choice} from './i18n/language.ts'

export const defaults={
  fps:30,lighting:'auto' as Lighting,zoom:1,compact:false,links:false,
  moderate:70,high:85,slow:5,wait:1,warn:5,urgent:15,
  sound:false,errors:true,permissions:true,questions:true,lost:true,long:true,
  coffee:30,sofa:2,leave:15,leadRest:true,animations:true,eva:true,
  autoOpen:true,demoStart:false,language:'auto' as Choice
}
export type Preferences=typeof defaults
export function preferences(value:unknown):Preferences {
  const p={...defaults}
  if(!value||typeof value!=='object')return p
  for(const key of Object.keys(p) as (keyof Preferences)[]){
    const v=(value as Record<string,unknown>)[key]
    if(key==='language'&&(v==='ru'||v==='en'))p.language=v
    if(typeof p[key]==='boolean'&&typeof v==='boolean')Object.assign(p,{[key]:v})
    if(key==='lighting'&&typeof v==='string'&&Object.hasOwn(lightingModes,v))p.lighting=v as Lighting
    if(key==='fps'&&v===15)p.fps=15
    if(key==='zoom'&&typeof v==='number'&&v>=1&&v<=3&&Number.isInteger(4*v))p.zoom=v
    if(typeof p[key]==='number'&&key!=='fps'&&key!=='zoom'&&typeof v==='number'&&Number.isSafeInteger(v)&&v>0&&v<=1440)Object.assign(p,{[key]:v})
  }
  if(p.moderate>=p.high||p.high>100){p.moderate=70;p.high=85}
  if(p.wait>=p.warn||p.warn>=p.urgent){p.wait=1;p.warn=5;p.urgent=15}
  if(p.coffee>=60*p.sofa||p.sofa>=p.leave){p.coffee=30;p.sofa=2;p.leave=15}
  return p
}
