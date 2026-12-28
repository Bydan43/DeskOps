import type { FileDiffInfo, OpenCodeEvent, SessionContextUsageWindow, SessionInfo, SessionMessagesResponse } from '@opencode/client'
import type { Context, Files } from '../shared.ts'
import type { Change, Office, Staff } from './office.ts'

const sensitiveName = /token|secret|password|api[_-]?key|(?:^|[ ._-])(?:sk-|key-)/i
const sensitiveFile = /credential|private|id_(?:rsa|dsa|ecdsa|ed25519)|^\.env|\.(?:env|pgpass|htpasswd|netrc|npmrc|pypirc|pem|key|pfx|p12|jks|keystore)(?:$|[ ._-])/i
export const safeName = (s?: string) => s && /^[\p{L}\d _.-]{1,128}$/u.test(s) && !sensitiveName.test(s) && !sensitiveFile.test(s) ? s : ''
const toolName = (s: string) => safeName(s) || 'tool.unknown'
const request = 'event.permission'
const question = 'event.form'

// Only fixed labels may leave the adapter, never a title or a captured substring.
const roles: [string, RegExp][] = [
  ['Security', /^(security|vulnerabilit\w*|безопасност.*|уязвимост.*)$/],
  ['Review', /^(review|reviewer|ревью)$/],
  ['Architect', /^(architect|architecture|архитектур.*|архитектор)$/],
  ['Writer', /^(writer|писатель|редактор|отч[её]та?)$/],
  ['Research', /^(research|researcher|исследован.*)$/],
  ['Docs', /^(docs|documentation|документаци.*)$/],
  ['Recovery', /^(recovery|восстановлени.*)$/],
  ['QA', /^(qa|tests?|testing|tester|lint|typecheck|тест(ы|ов|ирование|ирования|ировщик)?|линт.*)$/],
  ['DevOps', /^(devops|cicd|deploy|deployment|kubernetes|terraform|депло.*|развёртывани.*)$/],
  ['Frontend', /^(frontend|ui|интерфейс.*|фронтенд.*)$/],
  ['Backend', /^(backend|api|б[эе]кенд.*)$/],
  ['Analyst', /^(analysis|analyst|анализ|аналити.*)$/],
  ['Search', /^(search|поиск.*)$/],
  ['Reader', /^(reader|reading|чтени.*)$/],
  ['Terminal', /^(terminal|shell|терминал.*|команд[уыа]?)$/],
]

export function generalRole(title='') {
  const text=title.slice(0,256).trimStart().toLowerCase()
  const tag=/^\[([a-z]+)\]/.exec(text)?.[1]
  const explicit=roles.find(([role])=>role.toLowerCase()===tag)
  if(explicit)return explicit[0]
  const words=text.replace(/^\[[^\]]*\]/,'').replaceAll('ci/cd','cicd').split(/[^\p{L}\d]+/u)
  return roles.find(([,pattern])=>words.some(word=>pattern.test(word)))?.[0]??'General'
}

export function contextInfo(w:SessionContextUsageWindow):Context|null {
  if(!w||!Number.isSafeInteger(w.measured)||w.measured<0||!Number.isSafeInteger(w.limit)||w.limit<=0)return null
  return {used:w.measured,limit:w.limit,trigger:Number.isSafeInteger(w.compactionTrigger)?w.compactionTrigger:undefined}
}

export function fileInfo(diff:FileDiffInfo[]):Files {
  const items:Files['items']=[]
  for(const {file,status} of diff) {
    const name=safeName(file.split(/[\\/]/).pop())
    if(!name||/^\.+$|[a-z0-9_-]{32}/i.test(name))continue
    if(status==='added'||status==='modified'||status==='deleted')items.push({name,status})
    if(items.length===100)break
  }
  return {items,omitted:diff.length-items.length}
}

export function branch(all: SessionInfo[], root: string) {
  const first = all.find(x => x.id === root && !x.parentID)
  if (!first) throw Error('root')
  const tree = new Map([[root, first]])
  const ordered = all.slice().sort((a,b) => a.time.created - b.time.created || a.id.localeCompare(b.id))
  for (const parent of tree.keys()) {
    for (const child of ordered) if (child.parentID === parent && child.projectID === first.projectID) tree.set(child.id, child)
  }
  return [first,...ordered.filter(s=>s.id!==root && tree.has(s.id))]
}

// session.created may arrive after the session list was read.
// Keep changes out of the model and UI until the parent is confirmed.
export class BranchEvents {
  known = new Set<string>()
  private announced = new Set<string>()
  private pending: Change[] = []
  begin() {
    this.announced.clear()
  }
  created(id:string) {
    this.known.add(id)
    this.announced.add(id)
  }
  buffer(change:Change) {
    if(this.pending.length>=1024)return false
    this.pending.push(change)
    return true
  }
  restore(model:Office, snapshot:Staff[]) {
    model.restore(snapshot)
    this.known=new Set([...model.workers.keys(),...this.announced])
    this.pending=this.pending.filter(e=>{
      if(!model.workers.has(e.session))return this.announced.has(e.session)
      model.change(e)
      return false
    })
  }
}

export function normalize(e: OpenCodeEvent): Change | undefined {
  if (!('created' in e)) return
  const base = { id: e.id, at: e.created, seq: 'durable' in e ? e.durable?.seq : undefined,
    aggregate: 'durable' in e ? e.durable?.aggregateID : undefined }
  switch (e.type) {
    case 'session.usage.updated': return {...base,session:e.data.sessionID,kind:'usage',
      input:e.data.tokens.input,output:e.data.tokens.output,cost:e.data.cost}
    case 'session.execution.started': return { ...base, session: e.data.sessionID, kind: 'start' }
    case 'session.execution.succeeded': return { ...base, session: e.data.sessionID, kind: 'end', result: 'succeeded' }
    case 'session.execution.interrupted': return { ...base, session: e.data.sessionID, kind: 'end', result: 'interrupted',
      reason: e.data.reason === 'user' ? 'event.cancel' : 'event.interrupt' }
    case 'session.execution.failed': return { ...base, session: e.data.sessionID, kind: 'end', result: 'failed',
      reason: Number.isInteger(e.data.error?.status) ? `http:${e.data.error.status}` : 'event.failed' }
    case 'session.retry.scheduled': return { ...base, session: e.data.sessionID, kind: 'retry',
      key:`retry:${e.data.assistantMessageID}:${e.data.attempt}` }
    case 'session.step.started':
    case 'session.step.ended':
    case 'session.step.failed':
      return {...base,session:e.data.sessionID,kind:'phase'}
    case 'session.text.started':
    case 'session.text.ended':
    case 'session.reasoning.started':
    case 'session.reasoning.ended':
      return {...base,session:e.data.sessionID,key:JSON.stringify([e.data.assistantMessageID,e.data.ordinal]),
        kind:e.type.endsWith('.started')?'phase':'phaseEnd',phase:e.type.startsWith('session.text.')?'writing':'thinking'}
    case 'session.tool.input.started':
    case 'session.tool.called':
    case 'session.tool.success':
    case 'session.tool.failed':
      return { ...base, session: e.data.sessionID, key: JSON.stringify([e.data.assistantMessageID, e.data.id]),
        name: e.type === 'session.tool.input.started' ? toolName(e.data.name) : undefined,
        kind: e.type === 'session.tool.input.started' ? 'prepare' : e.type === 'session.tool.called' ? 'call' :
          e.type === 'session.tool.success' ? 'done' : 'fail' }
    case 'permission.asked': return { ...base, session: e.data.sessionID, key: 'p'+e.data.id, name: request, kind: 'ask' }
    case 'permission.replied': return { ...base, session: e.data.sessionID, key: 'p'+e.data.requestID, kind: 'answer' }
    case 'form.created': return { ...base, session: e.data.form.sessionID, key: 'f'+e.data.form.id, name: question, kind: 'ask' }
    case 'form.replied':
    case 'form.cancelled': return { ...base, session: e.data.sessionID, key: 'f'+e.data.id, kind: 'answer' }
  }
}

type Requests = {id:string}[]
export async function staff(rows:SessionInfo[], active:object,
  read:(id:string)=>Promise<[Requests,Requests,SessionMessagesResponse]>) {
  const result:Staff[]=[]
  for(let i=0;i<rows.length;i+=4) {
    const group=await Promise.all(rows.slice(i,i+4).map(async (s):Promise<Staff>=>{
      const busy=Object.prototype.hasOwnProperty.call(active,s.id)
      const [forms,permissions,messages]=await read(s.id)
      const pending:[string,string][]=[], calls:Staff['calls']=[]
      for(const f of forms)pending.push(['f'+f.id,question])
      for(const p of permissions)pending.push(['p'+p.id,request])
      const recent:Staff['recent']=[]
      const recentUsage:Staff['recentUsage']=[]
      let phase:Staff['phase']
      const latest=messages.data[0]
      if(busy&&latest?.type==='assistant'&&latest.time?.created>=(s.time.busy??0)) {
        const part=latest.content.at(-1)
        if(latest.retry)phase='retry'
        else if(!latest.time.completed&&part?.type==='reasoning'&&part.time&&!part.time.completed)phase='thinking'
      }
      for(const msg of messages.data.slice().reverse()) {
        if(msg.type!=='assistant')continue
        if(msg.tokens)recentUsage.push({model:safeName(msg.model?.id)||'—',tokens:msg.tokens.input+msg.tokens.output})
        if(msg.retry)recent.push({key:`retry:${msg.id}:${msg.retry.attempt}`,at:msg.time.completed??msg.time.created,text:'event.retry'})
        for(const part of msg.content) {
          if(part.type!=='tool'||part.state.status==='streaming')continue
          const name=toolName(part.name)
          const key=JSON.stringify([msg.id,part.id])
          const at=part.time.completed??part.time.ran??part.time.created
          recent.push({key,at,began:part.time.ran,text:name,step:part.state.status})
          if(busy&&part.state.status==='running'&&at>=(s.time.busy??0))calls.push([key,{name,began:at}])
        }
      }
      const partial=!busy&&(s.time.busy??0)>(s.time.idle??0)&&!s.outcome
      const model=s.model??messages.data.find(msg=>msg.type==='assistant')?.model
      const agent=safeName(s.agent)
      const profile=s.parentID&&agent.toLowerCase()==='general'?agent:undefined
      return {id:s.id,parent:s.parentID,profile,role:profile?generalRole(s.title):agent,busy:partial?undefined:busy,calls,pending,phase,
        start:s.time.busy,end:busy?undefined:s.time.idle,result:busy?undefined:s.outcome,
        model:safeName(model?.id)||undefined,provider:safeName(model?.providerID)||undefined,
        input:s.tokens.input,output:s.tokens.output,recentUsage,
        tokens:s.tokens.input+s.tokens.output,cost:s.cost,recent:recent.slice(-50)}
    }))
    result.push(...group)
  }
  return result
}
