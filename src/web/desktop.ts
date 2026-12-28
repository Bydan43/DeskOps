import type { Snapshot } from '../shared.ts'

export type DesktopFeed = {
  snapshot: Snapshot
  tabs: {id:string;busy:boolean}[]
  target: string
  pin: string
}
type Manifest = {
  atlas:string;tile:number
  people:{anchor:number[];scale:number}
  eva:{anchor:number[];scale:number}
  frames:Record<string,[number,number,number,number]>
}
declare global {
  interface Window {
    deskops?: {manifest:Manifest;atlas:string;portraits:string[];settings?:unknown;locale?:string}
    opencode?: {postMessage(message:object):void}
  }
}
export const desktop=window.deskops
const run=new URLSearchParams(location.search).get('run')
export function apiUrl(path:string) {
  return run===null?path:path+(path.includes('?')?'&':'?')+'run='+encodeURIComponent(run)
}
export const skin=(n:number)=>n===0?0:1+(n-1)%16
export const portrait=(n:number)=>desktop?.portraits[skin(n)]??`/office/portrait-${skin(n)}.png`
export function notify(action:'ready'|'list'|'open'|'pin',id?:string) {
  if(desktop)window.opencode?.postMessage({action,id})
}
export async function manifest():Promise<Manifest> {
  return desktop?.manifest??(await fetch('/office/manifest.json')).json()
}
