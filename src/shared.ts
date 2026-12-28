export const states = { work:'status.work',wait:'status.wait',error:'status.error',rest:'status.rest',unknown:'status.unknown' } as const
export const scenarios = { day:'scenario.day',full:'scenario.full',rest:'scenario.rest',offline:'scenario.offline' } as const
export type Scenario = keyof typeof scenarios
export type Status = keyof typeof states
export type Phase = 'thinking' | 'writing' | 'retry'
const tools = {
  shell:'command',bash:'command',powershell:'command',
  read:'read',write:'write',edit:'write',patch:'write',apply_patch:'write',
  grep:'search',glob:'search',search:'search',list:'search',
  webfetch:'web',websearch:'web',subagent:'delegate'
} as const
export function toolKind(name:string) {
  const key=name.toLowerCase()
  if(Object.hasOwn(tools,key))return tools[key as keyof typeof tools]
}
export type Result = 'succeeded' | 'interrupted' | 'failed'
export const results = { succeeded:'result.succeeded',interrupted:'result.interrupted',failed:'result.failed' } as const
export type Entry = { at: number; began?: number; text: string; step?: 'running' | 'completed' | 'error' | 'unknown' }
export type Context = { used:number; limit:number; trigger?:number }
export type RequestInfo = { name:string; at:number; observed:boolean; permission:boolean }
export type StateChange = { at:number; status:Status }
export function leadName(role:string) {
  if(!role||role.toLowerCase()==='lead')return 'Lead'
  return `Lead · ${role==='build'||role==='plan'?role[0].toUpperCase()+role.slice(1):role}`
}
export type Files = { items:{name:string;status:'added'|'modified'|'deleted'}[]; omitted:number }
export interface Employee {
  id: string
  parent?: string
  role: string
  profile?: string
  label: string
  number: number
  status: Status
  phase?: Phase
  task?: string
  tool?: string
  toolStart?: number
  command?: string
  extra: number
  active: boolean
  reason?: string
  start?: number
  end?: number
  result?: Result
  tokens?: number
  input?: number
  output?: number
  model?: string
  provider?: string
  recentUsage?: {model:string;tokens:number}[]
  context?: Context
  files?: Files
  cost?: number
  history: Entry[]
  requests?: RequestInfo[]
  changes?: StateChange[]
}
export interface Snapshot {
  people: Employee[]
  connection: 'demo' | 'connected' | 'offline' | 'syncing'
  updated: number
  gap?: boolean
}
export type Project = { id: string; name: string }
export type Root = { id: string; updated: number }
export function counts(people: Employee[]) {
  const count = { work: 0, wait: 0, error: 0, rest: 0, unknown: 0 }
  for (const p of people) if (p.parent) count[p.status]++
  return count
}
