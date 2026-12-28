import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer, type Server, type ServerResponse } from 'node:http'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import type { AddressInfo } from 'node:net'
import type { Snapshot } from '../src/shared.ts'
import { BranchEvents, generalRole, safeName } from '../src/model/opencode.ts'
import { Office } from '../src/model/office.ts'
import { OpenCode } from '@opencode/client'
import { Service } from '@opencode/client/service'
import { setup } from '../src/server/tui.ts'

test('Agent and tool names are filtered and limited to 128 characters',()=>{
  const name='Инженер_'.repeat(16)
  assert.equal(safeName(name),name)
  assert.equal(safeName('task-list.ts'),'task-list.ts')
  for(const invalid of [name+'a','secret_'+name.slice(10),'C:\\private','token-123','sk-test','api_key.json',
    'id_ecdsa.pub','cert.p12','client.key.bak','prod.env','.env','.pgpass','.htpasswd','.netrc','<b>test</b>'])
    assert.equal(safeName(invalid),'')
})

test('General roles use a fixed vocabulary and explicit tags take priority over keywords',()=>{
  for(const [title,role] of [
    ['  [QA] Backend API','QA'],['[devops] Security review','DevOps'],['[unknown]','General'],
    ['Разработка интерфейса','Frontend'],['Проверка API','Backend'],['Написание тестов','QA'],
    ['Проверка безопасности','Security'],['Настройка CI/CD','DevOps'],['Анализ архитектуры','Architect'],
    ['Подготовка документации','Docs'],['Ревью изменений','Review'],['Run UI tests','QA'],
    ['Rapid changes','General'],['Проверка изменений','General'],['','General']
  ])assert.equal(generalRole(title),role,title)
})

test('A general session keeps its first known role across snapshots until its profile changes',()=>{
  const office=new Office()
  const root={id:'root',role:'build'}
  const child={id:'child',parent:'root',profile:'general',role:'General'}
  for(const [role,label] of [['General','General #1'],['QA','QA #1'],['Docs','QA #1']]) {
    office.restore([root,{...child,role}])
    assert.equal(office.view()[1].label,label)
  }
  office.restore([root,{...child,profile:undefined,role:'explore'}])
  assert.equal(office.view()[1].label,'explore')
})

async function listen(server:Server) {
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  return (server.address() as AddressInfo).port
}

test('Snapshot buffer handles 16 teammates × 64 calls, overflow, duplicates and out-of-order results',()=>{
  const office=new Office(),events=new BranchEvents()
  const staff=Array.from({length:16},(_,i)=>({id:`staff${i}`,parent:'root',role:'General',busy:true}))
  const rows=[{id:'root',role:'Build',busy:true},...staff]
  events.begin()
  for(let i=0;i<64;i++)for(const {id:session} of staff){
    assert.ok(events.buffer({id:`${session}:${i}`,session,kind:'call',key:String(i),at:i+1,name:'read'}))
  }
  assert.equal(events.buffer({id:'overflow',kind:'start',session:'staff0',at:65}),false)
  events.restore(office,rows)
  assert.ok(office.view().slice(1).every(p=>p.extra===63&&p.status==='work'&&p.history.length===50))
  for(let i=0;i<64;i++)for(const {id:session} of staff){
    const change={id:`finish:${session}:${i}`,session,kind:i%2?'done' as const:'fail' as const,key:String((i*7)%64),at:100+i}
    assert.ok(office.change(change))
    assert.equal(office.change(change),false)
  }
  assert.ok(office.view().slice(1).every(p=>!p.active&&p.extra===0&&p.status==='work'))
  events.begin()
  assert.ok(events.buffer({id:'next',session:'staff0',kind:'ask',key:'q',at:200}))
  events.restore(office,rows)
  assert.equal(office.view()[1].status,'wait')
})

test('A continuous snapshot preserves live phases and their order only within the same run',()=>{
  const office=new Office(),events=new BranchEvents()
  const row={id:'root',role:'Build',busy:true,start:10}
  const phase=()=>office.view()[0].phase
  const writing={id:'write',session:row.id,kind:'phase',phase:'writing',key:'a',at:20,seq:4} as const
  events.restore(office,[{...row}])
  office.change(writing)
  events.begin()
  events.buffer({...writing,id:'late',phase:'thinking',seq:3})
  events.restore(office,[{...row}])
  assert.equal(phase(),'writing')
  office.change({...writing,id:'wrong',kind:'phaseEnd',key:'b',seq:5})
  assert.equal(phase(),'writing')
  office.change({...writing,id:'done',kind:'phaseEnd',seq:6})
  events.restore(office,[{...row}])
  office.change({...writing,id:'old'})
  assert.equal(phase(),undefined)
  office.change({...writing,id:'again',seq:7})
  office.disconnect(21)
  events.restore(office,[{...row}])
  assert.equal(phase(),undefined)
  office.change({...writing,id:'after-gap',at:22,seq:1})
  assert.equal(phase(),'writing')
  events.restore(office,[{...row,start:23}])
  assert.equal(phase(),undefined)
  events.restore(office,[{...row,start:undefined}])
  office.change({...writing,id:'unconfirmed'})
  events.restore(office,[{...row,start:undefined}])
  assert.equal(phase(),undefined)
})

test('HTTP and SSE cover subscriptions, pagination, nesting, redaction, reconnect and root changes',{timeout:14000},async t=>{
  const secret='SECRET_TEST_729X'
  const root='ses_root',child='ses_child',nested='ses_nested',other='ses_other'
  const row=(id:string,parentID?:string)=>({id,parentID,projectID:'p',agent:id===nested?'Explore':'general',title:`[QA] ${secret}`,
    model:{id:'test-model-2',providerID:'example'},cost:0,tokens:{input:1,output:2},time:{created:10,updated:20,busy:15}})
  let stream:ServerResponse|undefined
  const extra:ReturnType<typeof row>[]=[]
  let onPage:(()=>void)|undefined
  let large=false
  let childMessage:object|undefined
  let subscriptions=0,closed=0,pages=0
  const requested:string[]=[]
  const emit=(type:string,data:object,id:string)=>stream!.write(`data: ${JSON.stringify({type,data,id,created:100})}\n\n`)
  const mock=createServer((req,res)=>{
    const url=new URL(req.url!,'http://127.0.0.1')
    const path=url.pathname
    requested.push(`${req.method} ${path}`)
    if(path==='/api/event'){
      stream=res
      subscriptions++
      res.on('close',()=>closed++)
      res.writeHead(200,{'Content-Type':'text/event-stream'})
      emit('server.connected',{stream:'mock'},'evt_ready')
      return
    }
    res.setHeader('content-type','application/json')
    if(path==='/api/info')return res.end(JSON.stringify({version:'2.6.7',pid:42,urls:[`http://127.0.0.1:${mockPort}`]}))
    if(path.endsWith('/context/usage'))return res.end(JSON.stringify({data:{window:{measured:200,limit:500,model:secret},prompt:secret}}))
    if(path.endsWith('/diff'))return res.end(JSON.stringify({data:[
      {file:`C:\\${secret}\\code.ts`,status:'modified',patch:secret},
      {file:'dir/.env.local',status:'added'},{file:secret,status:'deleted'},
      {file:'client.PFX',status:'deleted'},{file:'dir/id_ecdsa',status:'added'},
      {file:'<b>test</b>',status:'modified'},{file:'config/api-key.json',status:'modified'}
    ]}))
    if(path==='/api/session/'+root)return res.end(JSON.stringify({data:row(root)}))
    if(path==='/api/session/'+other)return res.end(JSON.stringify({data:row(other)}))
    if(path==='/api/session/'+child)return res.end(JSON.stringify({data:row(child,root)}))
    if(path==='/api/session'){
      if(url.searchParams.has('cursor')){
        pages++
        const data=[row(child,root),row(nested,child),...extra]
        onPage?.()
        return res.end(JSON.stringify({data,cursor:{}}))
      }
      return res.end(JSON.stringify({data:[row(root),row(other)],cursor:{next:'two'}}))
    }
    if(path==='/api/session/active')return res.end(JSON.stringify({data:{[root]:{type:'running'},[child]:{type:'running'}}}))
    if(path===`/api/session/${child}/message`&&childMessage)
      return res.end(JSON.stringify({data:[childMessage],cursor:{}}))
    if(path.endsWith('/message'))return res.end(JSON.stringify({data:large||path===`/api/session/${root}/message`?
      [{type:'assistant',id:'msg',content:(large?Array<string>(50).fill('x'.repeat(120)):['grep','grep','execute','webfetch','project.paint','powershell','bash']).map((name,i)=>({
        type:'tool',id:'private_call_'+i,name,time:{created:16,ran:17,completed:18},
        state:{status:i===3?'error':'completed',input:{command:secret}}
      }))}]:[],cursor:{}}))
    if(path.endsWith('/form')||path.endsWith('/permission'))return res.end('{"data":[]}')
    res.writeHead(404).end()
  })
  const mockPort=await listen(mock)
  const temp=createServer()
  const port=await listen(temp)
  await new Promise<void>(resolve=>temp.close(()=>resolve()))
  const proc=spawn(process.execPath,['src/server/index.ts','--production'],{env:{...process.env,
    OPENCODE_SESSION_ID:child,OPENCODE_URL:`http://127.0.0.1:${mockPort}`,OPENCODE_AUTHORIZATION:`Basic ${secret}`,DESKOPS_PORT:String(port)}})
  let output=''
  proc.stdout.on('data',chunk=>output+=chunk)
  proc.stderr.on('data',chunk=>output+=chunk)
  const ctrl=new AbortController()
  t.after(()=>{
    ctrl.abort()
    proc.kill()
    mock.closeAllConnections()
    mock.close()
    assert.ok(!output.includes(secret))
  })
  await once(proc.stdout,'data')
  const base=`http://127.0.0.1:${port}/api`
  assert.equal((await fetch(base+'/projects',{headers:{origin:'https://example.org'}})).status,403)
  assert.equal((await fetch(base+'/office?demo=day',{method:'POST'})).status,403)
  assert.deepEqual(await (await fetch(base+'/start')).json(),{current:true})
  async function subscribe(url=`${base}/office?current=1`) {
    const response=await fetch(url,{signal:ctrl.signal})
    const reader=response.body!.pipeThrough(new TextDecoderStream()).getReader()
    let pending=''
    async function read():Promise<Snapshot&{target?:string}> {
      while(!pending.includes('\n\n')){
        const {done,value}=await reader.read()
        assert.ok(!done)
        pending+=value
      }
      const end=pending.indexOf('\n\n')
      const data=pending.slice(0,end)
      pending=pending.slice(end+2)
      assert.ok(!data.includes(secret))
      return JSON.parse(data.slice(6))
    }
    return {read,close:()=>reader.cancel()}
  }
  const feed=await subscribe()
  assert.equal((await feed.read()).connection,'syncing')
  const first=await feed.read()
  assert.equal(first.connection,'connected',requested.join(', '))
  assert.ok(requested.indexOf('GET /api/event')<requested.indexOf('GET /api/session'))
  assert.ok(!requested.some(r=>r.includes(other)||!r.startsWith('GET ')))
  assert.equal(pages,1)
  assert.deepEqual(first.people.map(p=>p.id),[root,child,nested])
  assert.deepEqual(first.people.map(p=>p.role),['general','QA','Explore'])
  assert.equal(first.people[1].profile,'general')
  assert.equal(first.people[2].parent,child)
  assert.equal(first.people[2].status,'unknown')
  assert.equal(first.people[0].cost,0)
  assert.equal(first.people[0].model,'test-model-2')
  assert.equal(first.people[0].provider,'example')
  assert.equal((await fetch(`${base}/files?id=${other}`)).status,403)
  assert.deepEqual(await (await fetch(`${base}/files?id=${child}`)).json(),
    {items:[{name:'code.ts',status:'modified'}],omitted:6})
  assert.deepEqual(await (await fetch(`${base}/context?id=${child}`)).json(),{used:200,limit:500})
  emit('session.usage.updated',{sessionID:child,tokens:{input:120,output:24},cost:.02},'usage')
  const usage=(await feed.read()).people[1]
  assert.deepEqual([usage.input,usage.output,usage.tokens,usage.cost],[120,24,144,.02])
  assert.equal(first.people[0].tool,undefined)
  assert.doesNotMatch(JSON.stringify(first),/private_call_/)
  const steps=first.people[0].history.filter(e=>e.step)
  assert.deepEqual(steps.map(e=>e.text).sort(),['bash','execute','grep','grep','powershell','project.paint','webfetch'])
  assert.equal(steps.find(e=>e.text==='webfetch')?.step,'error')
  const tool={sessionID:child,id:'call',assistantMessageID:'msg'}
  const part={sessionID:child,assistantMessageID:secret,ordinal:1}
  emit('session.reasoning.started',part,'thinking')
  assert.equal((await feed.read()).people[1].phase,'thinking')
  emit('session.reasoning.ended',{...part,text:secret},'thought')
  emit('session.text.started',{...part,ordinal:2},'writing')
  assert.equal((await feed.read()).people[1].phase,'writing')
  emit('session.status',{sessionID:root},'root_status')
  assert.equal((await feed.read()).people[1].phase,'writing')
  emit('session.text.ended',{...part,ordinal:2,text:secret},'wrote')
  assert.equal((await feed.read()).people[1].phase,undefined)
  emit('session.retry.scheduled',{...part,attempt:1,error:secret},'retry')
  assert.equal((await feed.read()).people[1].phase,'retry')
  emit('session.step.started',part,'next_step')
  assert.equal((await feed.read()).people[1].phase,undefined)
  emit('session.tool.input.started',{...tool,name:'shell'},'evt_name')
  for(let i=0;i<2;i++)emit('session.tool.called',{...tool,input:{command:secret}},'evt_call')
  const active=await feed.read()
  assert.equal(active.people[1].tool,'shell')
  assert.equal(active.people[1].extra,0)
  emit('session.tool.success',tool,'evt_done')
  const done=(await feed.read()).people[1]
  assert.equal(done.tool,undefined)
  assert.deepEqual(done.history.filter(h=>h.step),[{at:100,began:100,text:'shell',step:'completed'}])
  emit('permission.asked',{sessionID:child,id:'req',message:secret},'evt_ask')
  assert.equal((await feed.read()).people[1].status,'wait')
  const assistant={type:'assistant',id:secret,time:{created:101}}
  childMessage={...assistant,content:[{type:'reasoning',time:{created:102},text:secret}]}
  stream!.end()
  const offline=await feed.read()
  assert.equal(offline.connection,'offline')
  assert.equal(offline.people[1].status,'wait')
  assert.equal((await feed.read()).connection,'syncing')
  const next=await feed.read()
  assert.equal(next.connection,'connected')
  assert.equal(next.people[1].status,'work')
  assert.equal(next.people[1].phase,'thinking')
  assert.equal(next.gap,true)
  assert.deepEqual(next.people.map(p=>p.label),first.people.map(p=>p.label))
  childMessage={...assistant,content:[],retry:{attempt:2,error:secret}}
  emit('session.status',{sessionID:child},'retry_snapshot')
  assert.equal((await feed.read()).people[1].phase,'retry')
  childMessage={...assistant,content:[{type:'text',text:secret}]}
  emit('session.status',{sessionID:child},'text_snapshot')
  assert.equal((await feed.read()).people[1].phase,undefined)
  childMessage=undefined
  extra.push(row('ses_third',nested),row('ses_foreign',other))
  emit('session.created',{sessionID:'ses_third',projectID:'p',parentID:nested},'evt_third')
  const three=await feed.read()
  assert.deepEqual(three.people.map(p=>p.id),[root,child,nested,'ses_third'])
  assert.equal(three.people[3].parent,nested)
  const added={sessionID:'ses_third'}
  emit('session.execution.started',added,'start_third')
  assert.equal((await feed.read()).people[3].status,'work')
  emit('session.tool.called',{...added,id:'short',assistantMessageID:'msg2'},'tool_third')
  assert.equal((await feed.read()).people[3].active,true)
  emit('session.execution.succeeded',added,'finish_third')
  const finished=(await feed.read()).people[3]
  assert.deepEqual([finished.status,finished.result,finished.active,finished.number],['rest','succeeded',false,3])
  extra.push(row('ses_fourth',root))
  // The second session and its first call arrive before the next tree snapshot.
  onPage=()=>{
    onPage=undefined
    extra.push(row('ses_fifth','ses_fourth'))
    const tool={sessionID:'ses_fifth',assistantMessageID:'first',id:'file'}
    emit('session.created',{sessionID:tool.sessionID,projectID:'p',parentID:'ses_fourth'},'evt_fifth')
    emit('session.execution.started',{sessionID:tool.sessionID},'start_fifth')
    emit('session.tool.input.started',{...tool,name:'read'},'prepare_fifth')
    emit('session.tool.called',{...tool,input:{path:secret}},'call_fifth')
    emit('session.tool.success',tool,'done_fifth')
    emit('session.tool.success',tool,'done_fifth')
    emit('permission.asked',{sessionID:tool.sessionID,id:'early'},'ask_fifth')
  }
  emit('session.created',{sessionID:'ses_fourth',projectID:'p',parentID:root},'evt_fourth')
  let five=await feed.read()
  if(five.people.length===5)five=await feed.read()
  assert.equal(five.people.length,6)
  const fifth=five.people.find(p=>p.id==='ses_fifth')!
  assert.equal(fifth.status,'wait')
  assert.deepEqual(fifth.history.filter(h=>h.step),[{at:100,began:100,text:'read',step:'completed'}])
  assert.equal(five.people.find(p=>p.id==='ses_third')?.number,3)
  extra.splice(1)
  emit('session.deleted',{sessionID:'ses_fourth'},'evt_removed')
  assert.deepEqual((await feed.read()).people.map(p=>p.id),three.people.map(p=>p.id))
  large=true
  for(let i=0;i<10;i++)extra.push(row(`ses_large${i}`,root))
  emit('session.created',{sessionID:'ses_large0',projectID:'p',parentID:root},'large')
  const big=await feed.read()
  assert.ok(Buffer.byteLength(JSON.stringify(big))>65536)
  emit('permission.asked',{sessionID:child,id:'large'},'large_ask')
  assert.equal((await feed.read()).people.find(p=>p.id===child)?.status,'wait')
  assert.equal(subscriptions,2)
  large=false
  extra.length=0
  await feed.close()
  const second=await subscribe(`${base}/office?project=p&root=${other}`)
  await second.read()
  assert.deepEqual((await second.read()).people.map(p=>p.id),[other])
  assert.equal(subscriptions,3)
  assert.equal(closed,2)
  await second.close()

  await t.test('TUI command, occupied port, local branch isolation and follow mode',async t=>{
    const baseUrl=`http://127.0.0.1:${mockPort}`
    t.mock.method(Service,'discover',async()=>({url:baseUrl}))
    const launched:string[]=[],toasts:string[]=[]
    let run!:()=>Promise<void>,sessionID=''
    const ctx:Parameters<typeof setup>[0]={
      client:OpenCode.make({baseUrl}),options:{port,autoOpen:false},
      keymap:{layer(factory){
        const [command]=factory().commands
        assert.equal(command.slash.name,'deskops')
        run=command.run
      }},
      ui:{router:{current:()=>sessionID?{type:'session',sessionID}:{type:'home'}},
        toast:{show:msg=>toasts.push(msg.variant)}}
    }
    const stop=setup(ctx,url=>launched.push(url))
    t.after(stop)
    await run()
    assert.deepEqual(toasts,['info'])
    sessionID=child
    await run()
    assert.match(launched[0],/^http:\/\/127\.0\.0\.1:\d+\/\?run=[\w-]+$/)
    const url=new URL(launched[0])
    const api=url.origin+'/api'
    const endpoint=(path:string,launch=url)=>api+path+(path.includes('?')?'&':'?')+launch.searchParams
    assert.notEqual(api,base)
    assert.deepEqual(await (await fetch(endpoint('/start'))).json(),{current:true,cli:true})
    for(const path of ['/office?demo=day','/office?project=p&root='+other,'/projects','/roots?project=p'])
      assert.equal((await fetch(endpoint(path))).status,403)
    const streamUrl=endpoint('/office?current=1')
    const cli=await subscribe(streamUrl)
    await cli.read()
    const first=await cli.read()
    assert.equal(first.people[0].id,root)
    assert.equal(first.target,child)
    sessionID=nested
    await run()
    assert.equal((await cli.read()).target,nested)
    assert.equal(launched.length,1)
    sessionID=other
    assert.deepEqual((await cli.read()).people,[])
    assert.deepEqual((await cli.read()).people.map(p=>p.id),[other])
    assert.equal((await fetch(endpoint(`/files?id=${child}`))).status,403)
    sessionID=''
    assert.deepEqual((await cli.read()).people,[])
    sessionID=root
    await run()
    await cli.read()
    assert.equal((await cli.read()).people[0].id,root)
    await cli.close()
    await t.waitFor(async()=>assert.equal((await fetch(endpoint(`/files?id=${root}`))).status,403))
    await run()
    assert.deepEqual(launched,[url.href,url.href])
    stop()
    ctx.options={port:Number(url.port),autoPort:false,autoOpen:false}
    t.after(setup(ctx,url=>launched.push(url)))
    await run()
    const next=new URL(launched[2])
    assert.equal(next.origin,url.origin)
    assert.notEqual(next.search,url.search)
    const reopened=await subscribe(endpoint('/office?current=1',next))
    await reopened.read()
    assert.equal((await reopened.read()).people[0].id,root)
    assert.equal((await fetch(streamUrl)).status,204)
    assert.equal((await fetch(api+'/office?current=1')).status,204)
    for(const path of ['/start',`/files?id=${root}`,`/context?id=${root}`]){
      assert.equal((await fetch(endpoint(path))).status,403)
      assert.equal((await fetch(endpoint(path,next))).status,200)
    }
    await reopened.close()
    ctx.options={port,autoPort:false,autoOpen:false}
    t.after(setup(ctx,url=>launched.push(url)))
    await run()
    assert.equal(toasts.at(-1),'error')
    assert.equal(launched.length,3)
  })
})
