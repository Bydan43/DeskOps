import type { FileDiffInfo, OpenCodeEvent, SessionContextUsageInfo, SessionInfo, SessionMessagesResponse } from '@opencode/client'
import { branch, BranchEvents, contextInfo, fileInfo, normalize, staff } from '../src/model/opencode.ts'
import { Office } from '../src/model/office.ts'
import type { Snapshot } from '../src/shared.ts'
import {defaults,preferences,type Preferences} from '../src/web/preferences.ts'
import {messages,resolveLanguage,type Language} from '../src/web/i18n/language.ts'

const plugin = require('@opencode/plugin')
const ui = require('@opencode/ui')
const local = {server:'local'}
const html = (lang:Language)=>`<!doctype html><html lang="${lang}"><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:">
<title>DeskOps</title><body style="background:#171b2b;color:#ffefc9"><div id="root">${messages[lang]['host.loading']}</div></body></html>`

// Only bundled assets go into the WebView. Snapshots arrive separately as data.
async function load(embeds:EmbedsService,id:string,settings:Preferences,locale:string) {
  const {app,css} = require('./scene.js') as {app:string;css:string}
  const images = require('./images.js')
  const data = JSON.stringify({app,css,images:{...images,settings,locale}})
  for(let i=0;i<data.length;i+=65536) {
    await embeds.EvalAsync(id,`window.bundle=${i?'window.bundle+':''}${JSON.stringify(data.slice(i,i+65536))};void 0`)
  }
  await embeds.EvalAsync(id,`(()=>{
    const {app,css,images}=JSON.parse(window.bundle); delete window.bundle
    window.deskops=images
    const style=document.createElement("style"); style.textContent=css; document.head.append(style)
    const script=document.createElement("script"); script.type="module"; script.textContent=app; document.body.append(script)
  })()`)
}

function observe(server:ServerService, target:string, send:(snapshot:Snapshot)=>void) {
  const model=new Office()
  const encode=(id:string)=>server.EncodeUri(id)
  let root='',project='',updated=0,gap=false,closed=false,running=false,dirty=false,online=false
  let timer:TaskHandle|undefined, flush:TaskHandle|undefined
  const events=new BranchEvents()
  events.known.add(target)
  async function get<T>(path:string):Promise<T> {
    if(closed)throw Error()
    const r=await server.RequestAsync<T>('GET','/api/session'+path,undefined,{...local,timeout:10})
    if(closed||!r.ok||!r.json)throw Error()
    return r.json
  }
  async function read<T>(path:string) {return (await get<{data:T}>(path)).data}
  function publish(connection:Snapshot['connection']) {
    if(closed)return
    online=connection==='connected'
    if(online)updated=Date.now()
    send({connection,updated,people:model.view(),gap})
  }
  function schedule(seconds:number) {
    if(running){dirty=true;return}
    timer?.cancel()
    timer=task.delay(seconds,sync)
  }
  async function sync() {
    if(closed)return
    if(running){dirty=true;return}
    running=true
    dirty=false
    events.begin()
    let delay=45
    try {
      if(!root) {
        let s=await read<SessionInfo>('/'+encode(target))
        const visited=new Set([s.id])
        while(s.parentID){
          if(visited.has(s.parentID))throw Error()
          visited.add(s.parentID)
          s=await read<SessionInfo>('/'+encode(s.parentID))
        }
        project=s.projectID;root=s.id
      }
      const all:SessionInfo[]=[]
      const seen=new Set<string>()
      let cursor:string|undefined
      do {
        const query=cursor?'cursor='+encode(cursor):`project=${encode(project)}&limit=50&order=desc`
        const page=await get<{data:SessionInfo[];cursor:{next?:string}}>('?'+query)
        all.push(...page.data.filter(s=>s.projectID===project))
        cursor=page.cursor?.next
        if(cursor&&seen.has(cursor))throw Error()
        if(cursor)seen.add(cursor)
      } while(cursor)
      const rows=branch(all,root)
      for(const row of rows)events.known.add(row.id)
      const active=await read<object>('/active')
      const snapshot=await staff(rows,active,id=>{
        const path='/'+encode(id)
        return Promise.all([read<{id:string}[]>(path+'/form'),read<{id:string}[]>(path+'/permission'),
          get<SessionMessagesResponse>(path+'/message?order=desc&type=assistant&limit=8')])
      })
      if(closed)return
      events.restore(model,snapshot)
      publish('connected')
    } catch {
      if(online)model.disconnect(updated)
      gap=true;delay=4
      publish('offline')
    } finally {
      running=false
      if(!closed)schedule(dirty ? .2 : delay)
    }
  }
  let serial=0
  function event({type,data,serverId}:ServerEvent) {
    if(closed||serverId!=='local')return
    if(type==='server.connected'){schedule(.1);return}
    if(!data||(!running&&!online))return
    if(type==='session.created'&&(!project||data.projectID===project)&&data.parentID&&(running||events.known.has(data.parentID))) {
      events.created(data.sessionID)
      schedule(.15)
      return
    }
    if(!events.known.has(data.sessionID??data.form?.sessionID))return
    if(['session.deleted','session.status','session.agent.selected','session.model.selected'].includes(type)||type.startsWith('session.execution.'))schedule(.25)
    // GUI events lack server IDs and timestamps. Confirm run boundaries with a snapshot.
    if(type.startsWith('session.execution.'))return
    const e=normalize({type,data,created:Date.now(),id:String(++serial)} as OpenCodeEvent)
    if(!e)return
    if(running||!model.workers.has(e.session)) {
      if(!events.buffer(e)){dirty=true;gap=true}
    } else if(model.change(e)&&!flush)flush=task.delay(.032,()=>{
      flush=undefined
      if(!running&&online)publish('connected')
    })
  }
  const listeners=['session.tool.input.started','session.tool.called','session.tool.success','session.tool.failed',
    'session.text.started','session.text.ended','session.reasoning.started','session.reasoning.ended',
    'session.step.started','session.step.ended','session.step.failed',
    'session.execution.','session.retry.scheduled','session.created','session.deleted',
    'session.status','session.agent.selected','session.model.selected','session.usage.updated','permission.','form.','server.connected'].map(prefix=>server.OnEvent(prefix,local).Connect(event))
  publish('syncing')
  task.spawn(sync)
  return ()=>{
    closed=true;timer?.cancel();flush?.cancel()
    for(const l of listeners)l.Disconnect()
  }
}

module.exports=plugin.defineWindow(ctx=>{
  const {Sessions,Windows,Tabs,Embeds,Server,Store,I18n}=ctx.services
  const settings=Store.Value('preferences',defaults)
  const language=()=>resolveLanguage(preferences(settings.Get()).language,I18n.Locale().tag)
  const pinned=Store.Value('pin','')
  const changed=ctx.CreateSignal()
  const connections:Connection[]=[]
  let embed='',generation=0,loading=false,error='',pin='',target=''
  let stop:(()=>void)|undefined
  let snapshot:Snapshot={connection:'syncing',updated:0,people:[]}
  const tabs=()=>Sessions.Open().filter(s=>s.serverId==='local').map(s=>({id:s.id,busy:s.busy}))
  function post() {
    if(embed)Embeds.PostMessage(embed,{snapshot,tabs:tabs(),pin,target})
  }
  async function detail(action:'context'|'files',id:string,ticket:number) {
    const key=Server.EncodeUri(id)
    let value=null
    try {
      if(action==='context'){
        const r=await Server.RequestAsync<{data:SessionContextUsageInfo}>('GET',
          `/api/experimental/session/${key}/context/usage?topItems=1&includeText=false`,undefined,{...local,timeout:8})
        if(r.ok&&r.json)value=contextInfo(r.json.data.window)
      }else{
        const r=await Server.RequestAsync<{data:FileDiffInfo[]}>('GET',`/api/session/${key}/diff?context=0`,undefined,{...local,timeout:8})
        if(r.ok&&r.json)value=fileInfo(r.json.data)
      }
    }catch{ /* This server may not provide optional details. */ }
    if(embed&&snapshot.people.some(p=>p.id===id))Embeds.PostMessage(embed,{ticket,value})
  }
  function route() {
    const current=Sessions.Routed()
    const next=pin||(current?.serverId==='local'?current.id:'')
    if(target===next||snapshot.people.some(p=>p.id===next)){target=next;post();return}
    stop?.();target=next
    snapshot={connection:'syncing',updated:0,people:[]}
    if(!target){post();return}
    stop=observe(Server,target,s=>{snapshot=s;post()})
  }
  function close(){
    generation++
    stop?.();stop=undefined
    for(const c of connections.splice(0))c.Disconnect()
    // Rune 2.6.7 can still be drawing the closing window on the next frame.
    if(embed)task.delay(.2,id=>Embeds.Close(id),embed)
    embed=target=pin=error=''
    snapshot={connection:'syncing',updated:0,people:[]}
    loading=false
  }
  function fail(){
    error=messages[language()]['host.error']
    changed.Fire()
  }
  function ready(id:string) {
    if(id!==embed||loading)return
    const {status}=Embeds.State(id)
    if(status==='error'||status==='unavailable')return fail()
    if(status!=='ready')return
    loading=true
    task.spawn(async()=>{try{await load(Embeds,id,preferences(settings.Get()),I18n.Locale().tag)}catch{if(id===embed)fail()}})
  }
  function open(){
    if(Windows.IsOpen('office'))return Windows.Focus('office')
    Windows.Open('office')
    if(!Embeds.Available())return fail()
    pin=tabs().find(t=>t.id===pinned.Get())?.id??''
    const ticket=++generation
    connections.push(I18n.Changed.Connect(locale=>{
      if(embed)Embeds.PostMessage(embed,{locale:locale.tag})
    }),Embeds.Changed.Connect(ready),Embeds.Message.Connect((id,m)=>{
      if(id!==embed||!m)return
      if(m.action==='ready')Embeds.PostMessage(id,{locale:I18n.Locale().tag})
      if(m.action==='ready'||m.action==='list')route()
      if(m.action==='pin'&&(m.id===''||tabs().some(t=>t.id===m.id))) {pin=m.id;pinned.Set(pin);route()}
      if(m.action==='preferences')settings.Set(preferences(m.value))
      if(m.action==='open'&&snapshot.people.some(p=>p.id===m.id))Tabs.Open({...local,sessionId:m.id})
      if((m.action==='context'||m.action==='files')&&Number.isSafeInteger(m.ticket)&&snapshot.connection==='connected'
        &&snapshot.people.some(p=>p.id===m.id))task.spawn(()=>detail(m.action,m.id,m.ticket))
    }),Sessions.RoutedChanged.Connect(()=>{if(embed)route()}))
    task.spawn(async()=>{
      try {
        const id=await Embeds.CreateAsync({html:html(language()),title:'DeskOps',width:1366,height:768})
        if(ticket!==generation)return Embeds.Close(id)
        embed=id;changed.Fire();ready(id)
      } catch {if(ticket===generation)fail()}
    })
  }
  ctx.AddWindow({id:'office',title:'DeskOps',width:1366,height:768,minWidth:720,minHeight:480,onClose:close,
    render:()=>{
      changed.Version()
      return error||!embed?ui.text(error||messages[language()]['host.loading']):ui.embed({embed,w:'full',h:'full'})
    }})
  ctx.AddCommand({id:'open',title:messages[language()]['host.open'],run:open})
  ctx.AddTitlebarItem({id:'open',alwaysInTitlebar:true,show:()=>({label:'DeskOps',icon:'deskops:office'}),run:open})
  if(preferences(settings.Get()).autoOpen)open()
})
