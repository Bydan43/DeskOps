import type { Employee } from '../shared.ts'

export const pad=(n:number)=>String(n).padStart(2,'0')
export function elapsed(start:number|undefined,end:number) {
  if(start==null||end<start)return '—'
  const sec=Math.floor((end-start)/1000)
  return `${sec>=3600?pad(Math.floor(sec/3600))+':':''}${pad(Math.floor(sec/60)%60)}:${pad(sec%60)}`
}

export const lightingModes={auto:'light.auto',morning:'light.morning',day:'light.day',evening:'light.evening',night:'light.night'} as const
export type Lighting=keyof typeof lightingModes
export type Light=Exclude<Lighting,'auto'>

export function officeTime(now:Date,mode:Lighting) {
  const hour=now.getHours()
  const light:Light=mode!=='auto'?mode:hour<6||hour>=21?'night':hour<10?'morning':hour<18?'day':'evening'
  return {minute:hour*60+now.getMinutes(),light}
}

// Each active call keeps its own start time even when tools run in parallel.
export const longCallMinutes=5
export function longCall(p:Employee,now:number,minutes=longCallMinutes) {
  if(p.status!=='work'||!p.active)return
  let longest
  for(const entry of p.history) {
    if(entry.step!=='running'||entry.began==null||now-entry.began<minutes*60000)continue
    if(!longest||entry.began<longest.began)longest={name:entry.text,began:entry.began}
  }
  return longest
}
