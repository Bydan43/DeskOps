import { leadName, results, type Employee, type Entry, type RequestInfo, type StateChange, type Status, type Result } from '../shared.ts'

export type Staff = Pick<Employee, 'id' | 'parent' | 'role' | 'start' | 'end' | 'result' | 'tokens' | 'cost' | 'task' | 'command' | 'reason' |
  'input' | 'output' | 'model' | 'provider' | 'context' | 'files' | 'recentUsage'> & {
  busy?: boolean
  calls?: [string, string][]
  pending?: [string, string][]
  recent?: (Entry & {key:string})[]
}
export type Change = { id: string; session: string; at: number; seq?: number; aggregate?: string } & (
  | { kind: 'start' }
  | { kind: 'retry'; key?:string }
  | { kind: 'usage'; input:number; output:number; cost:number }
  | { kind: 'end'; result: Result; reason?: string }
  | { kind: 'call' | 'prepare' | 'done' | 'fail' | 'ask' | 'answer'; key: string; name?: string }
)

class Worker {
  number: number
  info: Staff
  boundary?: { seq: number; aggregate?: string }
  calls = new Map<string, string>()
  names = new Map<string, string>()
  pending = new Map<string, RequestInfo>()
  changes:StateChange[]=[]
  history: (Entry & {key?:string})[] = []
  constructor(info: Staff, number: number, at:number) {
    this.info = info
    this.number = number
    this.restore(info,at)
  }
  log(at: number, text: string, key?: string, step?: Entry['step'], began?:number) {
    if (key) {
      // Events and snapshots can report different timestamps for the same call.
      const i = this.history.findIndex(e => e.key === key)
      if (i >= 0) {
        const old = this.history[i]
        if (old.step !== 'running' && step === 'running') return false
        if (text === 'tool.unknown') text = old.text
        began ??= old.began
        this.history.splice(i, 1)
      }
    } else if (this.history.some(e => !e.key && e.at === at && e.text === text)) return
    this.history.unshift({ at, began, text, key, step })
    this.history.sort((a,b) => b.at - a.at)
    this.history.length = Math.min(50, this.history.length)
    return true
  }
  status():Status {
    const {result,busy}=this.info
    return result==='failed'?'error':this.pending.size?'wait':busy?'work':busy===false?'rest':'unknown'
  }
  record(at:number,status=this.status()) {
    const last=this.changes.at(-1)
    if(last?.status===status)return
    at=Math.max(at,last?.at??at)
    if(last?.at===at)this.changes.pop()
    this.changes.push({at,status})
    while(this.changes.length>512||this.changes[1]?.at<=at-7200000)this.changes.shift()
  }
  restore(info: Staff,at:number) {
    if (info.start !== this.info.start || !info.busy) {
      this.boundary = undefined
      this.names.clear()
    }
    this.info = info
    this.calls = new Map(info.busy ? info.calls : [])
    this.pending = new Map((info.pending??[]).map(([key,name])=>[key,this.pending.get(key)??
      {name,at,observed:true,permission:key.startsWith('p')}]))
    const since=!this.changes.length&&(this.status()==='error'||this.status()==='rest')?info.end:undefined
    this.record(Math.min(since??at,at))
    for(const entry of info.recent??[])this.log(entry.at,entry.text,entry.key,entry.step,entry.began)
    if (info.start) this.log(info.start, 'event.start')
    if (info.result && info.end) this.log(info.end, results[info.result])
  }
  apply(e: Change) {
    const s = this.info
    if(e.kind==='usage') {
      s.input=e.input;s.output=e.output;s.tokens=e.input+e.output;s.cost=e.cost
      return
    }
    const older = e.at < (s.start ?? 0) || (s.end!==undefined && e.at<=s.end && e.kind!=='end') ||
      (this.boundary && e.seq !== undefined && this.boundary.aggregate === e.aggregate && e.seq < this.boundary.seq)
    if (older && e.kind !== 'answer') {
      if (e.kind === 'end') this.log(e.at, results[e.result])
      return
    }
    switch (e.kind) {
      case 'start':
        if (s.busy && s.start === e.at) break
        this.calls.clear()
        this.names.clear()
        this.pending.clear()
        this.boundary = { seq: e.seq ?? 0, aggregate: e.aggregate }
        Object.assign(s, { busy: true, start: e.at, end: undefined, reason: undefined, result: undefined })
        this.log(e.at, 'event.start')
        break
      case 'end':
        if (s.end!==undefined && e.at<s.end) break
        this.calls.clear()
        this.pending.clear()
        this.names.clear()
        Object.assign(s, { busy: false, result: e.result, end: e.at, reason: e.reason })
        this.log(e.at, results[e.result])
        break
      case 'retry': this.log(e.at, 'event.retry',e.key); break
      case 'prepare':
        if (e.name) this.names.set(e.key, e.name)
        break
      case 'call': {
        if (!s.busy || this.calls.has(e.key)) break
        const name = e.name ?? this.names.get(e.key) ?? 'tool.unknown'
        if (this.log(e.at, name, e.key, 'running',e.at)) this.calls.set(e.key, name)
        break
      }
      case 'done':
      case 'fail': {
        const name = this.calls.get(e.key) ?? this.names.get(e.key) ?? 'tool.unknown'
        this.names.delete(e.key)
        this.calls.delete(e.key)
        this.log(e.at, name, e.key, e.kind === 'done' ? 'completed' : 'error')
        break
      }
      case 'ask':
        if(!this.pending.has(e.key)||this.pending.get(e.key)!.observed) {
          const name=e.name??'event.ask'
          this.pending.set(e.key,{name,at:e.at,observed:false,permission:e.key.startsWith('p')})
          this.log(e.at,name)
        }
        break
      case 'answer':
        if (this.pending.delete(e.key)) this.log(e.at, 'event.answer')
    }
  }
  view(duplicate: boolean): Employee {
    const { id, parent, role, start, end, result, task, command, tokens, cost, reason } = this.info
    const {input,output,provider,model,context,files}=this.info
    const key=[...this.calls.keys()].at(-1)
    const tool = key && this.calls.get(key)
    const toolStart = key ? this.history.find(h=>h.key===key)?.began : undefined
    const status=this.status()
    const requests=[...this.pending.values()].sort((a,b)=>a.at-b.at)
    const label = !parent ? leadName(role.length>13?role.slice(0,12)+'…':role) : !role ? `#${this.number}` : role.length>13 ?
      `${role.slice(0,8)}… #${this.number}` : duplicate ? `${role} #${this.number}` : role
    return {
      id, parent, role, start, end, result, task, command, tokens, cost, label, number: this.number,
      status, tool, toolStart, input, output, provider, model, context, files, recentUsage:this.info.recentUsage,
      active: !!this.calls.size, extra: Math.max(0, this.calls.size - 1),
      reason: status === 'error' ? reason ?? 'event.error' :
        [...new Set(requests.map(r=>r.name))].join(' · ') || reason,
      requests,changes:this.changes.slice(),
      history: this.history.map(({at,began,text,key,step})=>({
        at,began,text,step:step==='running' && !this.calls.has(key!) ? 'unknown' : step
      }))
    }
  }
}

// One instance per source, project and selected root.
export class Office {
  workers = new Map<string, Worker>()
  seen = new Set<string>()
  restore(snapshot: Staff[],at=Date.now()) {
    const next = new Map<string, Worker>()
    const taken = new Set(snapshot.map(s=>this.workers.get(s.id)?.number))
    let free = 1
    for (const s of snapshot) {
      const current = this.workers.get(s.id)
      current?.restore(s,at)
      while (taken.has(free)) free++
      next.set(s.id, current ?? new Worker(s, s.parent ? free++ : 0,at))
    }
    this.workers = next
  }
  change(e: Change) {
    const worker = this.workers.get(e.session)
    if (!worker || this.seen.has(e.id)) return false
    this.seen.add(e.id)
    if (this.seen.size > 2048) this.seen.delete(this.seen.values().next().value!)
    worker.apply(e)
    worker.record(e.at)
    return true
  }
  disconnect(lastUpdate:number) {
    for(const worker of this.workers.values())worker.record(lastUpdate,'unknown')
  }
  view() {
    const workers = [...this.workers.values()]
    return workers.map(w => w.view(workers.some(other => w !== other && other.info.parent && w.info.role === other.info.role)))
  }
}
