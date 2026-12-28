import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

// Mock Desktop services but load HTML, scripts, styles and the atlas from the distribution.
const errors=[],requests=[],opened=[],signals=new Map()
const file = path => readFileSync(`dist/deskops/${path}`,'utf8')
const {version,description} = JSON.parse(file('package.json'))
assert.match(version,/^\d+\.\d+\.\d+$/)
assert.ok(file('gui/plugin.toml').includes(`version = "${version}"`))
for(const name of ['README.md','README.ru.md']) {
  const text=readFileSync(name,'utf8')
  assert.ok(text.includes(`**v${version}**`),`${name}: update the build version`)
  if(text.includes('media/badges/version.svg')) {
    assert.ok(readFileSync('media/badges/version.svg','utf8').includes(`>v${version}</text>`))
  } else {
    const badges=[...text.matchAll(/src="https:\/\/img\.shields\.io\/([^?"]+)/g)].map(m=>m[1])
    assert.equal(badges.length,5)
    assert.deepEqual(badges.slice(0,2),['npm/v/opencode-deskops','npm/dm/opencode-deskops'])
    const repo=badges[2].match(/^github\/actions\/workflow\/status\/([^/]+\/[^/]+)\/ci\.yml$/)?.[1]
    assert.ok(repo)
    assert.deepEqual(badges.slice(3),[`github/v/release/${repo}`,`github/license/${repo}`])
  }
}
assert.match(description,/OpenCode/)
assert.doesNotMatch(description,/\p{Script=Cyrillic}/u)
assert.ok(file('gui/plugin.toml').includes(`description = "${description}"`))
for(const name of ['LICENSE','NOTICE'])assert.equal(file(name),readFileSync(name,'utf8'))
assert.match(file('OFL.txt'),/SIL OPEN FONT LICENSE/i)
for(const name of ['pixi.js','react','react-dom','@opencode/client'])assert.ok(file('THIRD-PARTY.md').includes(`## ${name} - `))
const {default:tui}=await import('../dist/deskops/tui.mjs')
assert.equal(tui.id,'deskops')
assert.equal(typeof tui.setup,'function')
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL??'chrome'})
const page=await browser.newPage({viewport:{width:1366,height:768}})
page.setDefaultTimeout(7500)
page.on('pageerror',e=>errors.push(e.message))
page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
page.on('request',req=>{if(/^https?:/.test(req.url()))requests.push(req.url())})
function signal(name) {
  if(!signals.has(name)) {
    const listeners=new Set()
    signals.set(name,{listeners,Connect(f){listeners.add(f);return {Disconnect:()=>listeners.delete(f)}},
      fire(...args){for(const f of listeners)f(...args)}})
  }
  return signals.get(name)
}
const task={
  spawn(fn){Promise.resolve(fn()).catch(e=>errors.push(e.message))},
  delay(seconds,fn,...args){const t=setTimeout(()=>task.spawn(()=>fn(...args)),seconds*1000);return {cancel:()=>clearTimeout(t)}}
}
const row=(id,parentID)=>({id,parentID,projectID:'p',agent:'Explore',title:'PRIVATE_PROMPT',tokens:{input:10,output:2},cost:.02,time:{created:10,busy:15}})
const rows=[row('ses_a'),row('ses_sub','ses_a'),row('ses_b')]
rows[1].agent='general'
rows[1].title='Написание тестов PRIVATE_PROMPT'
rows[2].projectID='second'
const tabs=rows.map(({id})=>({id,serverId:'local',busy:true})).concat({id:'ses_remote',serverId:'remote',busy:false})
let routed=tabs[1],button,office,closed=false,offline=false,reads=0,contextReads=0
let onMessage
const active={ses_a:{},ses_sub:{}}
const Server={
  OnEvent:signal,EncodeUri:encodeURIComponent,
  async RequestAsync(method,path,body,options) {
    assert.equal(method,'GET');assert.equal(options.server,'local')
    reads++
    if(offline)return {ok:false}
    const url=new URL(path,'http://local')
    const id=url.pathname.split('/')[3]
    let data
    if(url.pathname.endsWith('/context/usage')){
      if(url.pathname.endsWith('/ses_sub/context/usage'))contextReads++
      data={window:{measured:21,limit:50},prompt:'PRIVATE_PROMPT'}
    }else if(url.pathname.endsWith('/diff'))data=[{file:'PRIVATE_PROMPT/main.ts',status:'added',patch:'PRIVATE_PROMPT'},
      {file:'client.pfx',status:'added'},{file:'api_key.json',status:'modified'}]
    else if(!id)data=rows.filter(s=>s.projectID===url.searchParams.get('project'))
    else if(id==='active')data={...active}
    else if(url.pathname.endsWith('/message')){
      onMessage?.()
      data=[{id:'m',type:'assistant',content:['read','grep','grep','grep'].map((name,i)=>({
        type:'tool',name,id:String(i),time:{created:15,completed:20+i},state:{status:'completed',output:'PRIVATE_PROMPT'}}))}]
    }
    else if(url.pathname.endsWith('/permission')||url.pathname.endsWith('/form'))data=[]
    else data=rows.find(s=>s.id===id)
    return {ok:true,json:{data,cursor:{}}}
  }
}
const storage=new Map()
let tag='ru-RU',windows=0,focused=0
function language(next) {
  tag=next
  signal('locale').fire({tag})
}
const ctx={
  services:{
    I18n:{Locale:()=>({tag}),Changed:signal('locale')},
    Store:{Value:(key,value)=>({Get:()=>storage.get(key)??value,Set:v=>storage.set(key,v)})},
    Sessions:{Routed:()=>routed,Open:()=>tabs,RoutedChanged:signal('route')},Server,
    Windows:{Open(){windows++},IsOpen:()=>windows>0&&!closed,Focus(){focused++}},Tabs:{Open:opts=>opened.push(opts.sessionId)},
    Embeds:{Available:()=>true,Changed:signal('changed'),Message:signal('message'),
      async CreateAsync({html}){await page.goto('data:text/html;charset=utf-8,'+encodeURIComponent(html));return 'office'},
      Close(id){closed=id},State:()=>({status:'ready'}),EvalAsync:(_,js)=>page.evaluate(js),
      PostMessage(_,payload) {
        assert.doesNotMatch(JSON.stringify(payload),/PRIVATE_PROMPT|ses_remote|client\.pfx|api_key\.json/)
        task.spawn(()=>page.evaluate(data=>window.dispatchEvent(new CustomEvent('opencode:message',{detail:data})),payload))
        return true
      }}
  },
  CreateSignal:()=>({Fire(){},Version(){}}),AddCommand(){},AddWindow:w=>office=w,AddTitlebarItem:b=>button=b
}
function load(file) {
  if(file==='@opencode/plugin')return {defineWindow:fn=>fn}
  if(file==='@opencode/ui')return {}
  assert.ok(['init.js','./images.js','./scene.js'].includes(file)||/^\.\/atlas\d+\.js$/.test(file))
  const module={exports:{}}
  const source=readFileSync(`dist/deskops/gui/${file}`,'utf8')
  assert.ok(Buffer.byteLength(source)<2*1024*1024,file)
  runInNewContext(source,{module,require:load,task})
  return module.exports
}
try {
  await page.exposeFunction('sendToHost',msg=>signal('message').fire('office',msg))
  await page.addInitScript(()=>{window.opencode={postMessage:window.sendToHost}})
  load('init.js')(ctx)
  assert.equal(button.show().label,'DeskOps')
  assert.equal(button.show().icon,'deskops:office')
  assert.equal(readFileSync('dist/deskops/gui/icons/office.svg','utf8'),readFileSync('media/design/logo.svg','utf8'))
  assert.equal(windows,1)
  button.run()
  assert.equal(focused,1)
  await page.waitForSelector('main[data-frames] .agent span')
  assert.equal(await page.locator('.agent[data-id="ses_sub"] span').textContent(),'QA #1')
  await page.locator('h1 img').evaluate(el=>el.decode())
  const click=name=>page.getByRole('button',{name,exact:true}).click()
  await click('Настройки')
  const auto=page.getByLabel('Открывать офис при запуске Desktop')
  assert.ok(await auto.isChecked())
  await auto.uncheck()
  const canvas=await page.locator('main canvas').first().elementHandle()
  language('en-US')
  await page.getByText('Match OpenCode (English)').waitFor({state:'attached'})
  await page.getByLabel('Interface language').selectOption('ru')
  await page.getByLabel('Язык интерфейса').waitFor()
  assert.equal(storage.get('preferences').language,'ru')
  assert.equal(storage.get('preferences').autoOpen,false)
  language('ru')
  language('fr-FR')
  await page.getByText('Как в OpenCode (English)').waitFor({state:'attached'})
  await page.getByLabel('Язык интерфейса').selectOption('auto')
  await page.getByLabel('Interface language').waitFor()
  language('ru-RU')
  await click('Отображение')
  assert.ok(await canvas.evaluate(el=>el.isConnected))
  assert.equal(await page.locator('.agent.selected').getAttribute('data-id'),'ses_sub')
  await page.getByLabel('Частота отрисовки').selectOption('15')
  await page.keyboard.press('Escape')
  assert.equal(storage.get('preferences').fps,15)
  await page.setViewportSize({width:680,height:600})
  assert.ok(await page.locator('footer').evaluate(el=>el.offsetHeight<50&&el.scrollWidth===el.clientWidth))
  assert.ok(await page.locator('footer .telemetry').isVisible())
  await click('Открыть сессию')
  await page.setViewportSize({width:1366,height:768})
  assert.deepEqual(opened,['ses_sub'])
  signal('message').fire('office',{action:'open',id:'ses_b'})
  assert.equal(opened.length,1)
  rows[0].agent='plan'
  // Execution ends after /active was read but before the snapshot is published.
  onMessage=()=>{
    onMessage=undefined
    delete active.ses_a
    rows[0].time.idle=25
    rows[0].outcome='succeeded'
    signal('session.execution.').fire({type:'session.execution.succeeded',serverId:'local',data:{sessionID:'ses_a'}})
  }
  signal('session.agent.selected').fire({type:'session.agent.selected',serverId:'local',data:{sessionID:'ses_a'}})
  await page.locator('.agent[data-id="ses_a"] span',{hasText:'Lead · Plan'}).waitFor()
  await page.locator('.agent.rest[data-id="ses_a"]').waitFor({state:'attached',timeout:3000})
  active.ses_a={}
  rows[0].time.busy=30
  signal('session.status').fire({type:'session.status',serverId:'local',data:{sessionID:'ses_a'}})
  await page.locator('.agent.work[data-id="ses_a"]').waitFor({state:'attached'})
  assert.equal(await page.locator('.agent').count(),2)
  const toolEvent=(action,name)=>{
    const type=`session.tool.${action}`
    const data={sessionID:'ses_sub',assistantMessageID:'next',id:name}
    if(action==='input.started')data.name=name
    signal(type).fire({type,serverId:'local',data})
  }
  const activity=text=>page.locator('footer .task',{hasText:text}).waitFor()
  const phase=type=>signal(type).fire({type,serverId:'local',data:{
    sessionID:'ses_sub',assistantMessageID:'next',ordinal:1,attempt:1
  }})
  await activity('Обрабатывает задачу')
  phase('session.reasoning.started')
  await activity('Обдумывает ответ')
  phase('session.reasoning.ended')
  phase('session.text.started')
  await activity('Пишет ответ')
  phase('session.text.ended')
  await activity('Обрабатывает задачу')
  phase('session.retry.scheduled')
  await activity('Ожидает повторной попытки')
  phase('session.step.started')
  await activity('Обрабатывает задачу')
  for(const [name,label] of [['read','Чтение файла'],['grep','Поиск'],['shell','Выполнение команды'],['patch','Изменение файла']]) {
    toolEvent('input.started',name)
    toolEvent('called',name)
    await activity(label)
    if(name!=='read')toolEvent('success',name)
  }
  await activity('Чтение файла')
  toolEvent('success','read')
  await activity('Обрабатывает задачу')
  assert.equal(await page.locator('footer .tool').count(),0)
  const form={sessionID:'ses_a',id:'lead-question'}
  signal('form.').fire({type:'form.created',serverId:'local',data:{form}})
  await click('Ждёт ответа Lead')
  await page.locator('.agent.wait:not(.muted)[data-id="ses_a"] span').waitFor()
  assert.equal(await page.locator('.agent:not(.muted)').count(),1)
  await page.keyboard.press('ArrowRight')
  await page.locator('.agent.selected[data-id="ses_a"] span').waitFor()
  signal('permission.').fire({type:'permission.asked',serverId:'local',data:{sessionID:'ses_sub',id:'q',prompt:'PRIVATE_PROMPT'}})
  await page.getByRole('button',{name:'Ждут ответа 1 + Lead',exact:true}).waitFor()
  assert.equal(await page.locator('.agent.wait:not(.muted)').count(),2)
  await page.keyboard.press('ArrowRight')
  await page.locator('.agent.selected[data-id="ses_sub"] span').waitFor()
  signal('form.').fire({type:'form.replied',serverId:'local',data:form})
  await click('Ждут ответа 1')
  await page.locator('.identity').click()
  await page.locator('.history .context',{hasText:'42%'}).waitFor()
  assert.match(await page.locator('.history h2').innerText(),/QA #01/)
  assert.match(await page.locator('.history small').first().innerText(),/general/)
  assert.equal(contextReads,1,'Role and status changes must not duplicate context requests')
  await click('Файлы')
  await page.locator('.file',{hasText:'main.ts'}).waitFor()
  await click('Действия')
  await page.getByText('Поиск (grep) ×3').waitFor()
  assert.equal(await page.locator('footer .tool').count(),0)
  await page.keyboard.press('Escape')
  await click('Сотрудники 1')
  await click('Статистика и журнал →')
  await page.locator('.metrics strong',{hasText:'12'}).waitFor()
  await page.locator('.metrics strong',{hasText:'$0,02'}).waitFor()
  await page.keyboard.press('Escape')
  const before=reads
  await page.locator('.source').click()
  await click('В работе · ses_a')
  routed=tabs[2];signal('route').fire(routed)
  await page.getByText('Закреплено',{exact:false}).waitFor()
  assert.equal(reads,before)
  await page.getByText('Ждут ответа 1').waitFor()
  offline=true
  signal('server.connected').fire({type:'server.connected',serverId:'local'})
  await page.locator('.source i.lost').waitFor()
  signal('permission.').fire({type:'permission.replied',serverId:'local',data:{sessionID:'ses_sub',requestID:'q'}})
  await page.waitForTimeout(100)
  assert.equal(await page.locator('.source').getAttribute('aria-description'),'Нет связи')
  offline=false
  signal('server.connected').fire({type:'server.connected',serverId:'local'})
  await page.locator('.source[aria-description="Подключено"]').waitFor()
  assert.equal(await page.locator('.source').innerText(),'Закреплено')
  await page.locator('.source').click()
  await click('Следовать за активной вкладкой')
  await page.getByRole('button',{name:'Сотрудники 0'}).waitFor()
  for(let i=0;i<20;i++) {
    routed=tabs[i%2?2:0];signal('route').fire(routed)
    await page.getByRole('button',{name:'Сотрудники '+(i%2?0:1)}).waitFor()
    assert.deepEqual(await page.locator('.agent').evaluateAll(nodes=>nodes.map(el=>el.dataset.id).sort()),
      i%2?['ses_b']:['ses_a','ses_sub'])
  }
  signal('permission.').fire({type:'permission.asked',serverId:'local',data:{sessionID:'ses_sub',id:'previous'}})
  await click('Сотрудники 0')
  assert.equal(await page.locator('.member').count(),0)
  await page.keyboard.press('Escape')
  rows.push({...row('ses_new','ses_b'),projectID:'second'})
  signal('session.created').fire({type:'session.created',serverId:'local',data:{projectID:'second',sessionID:'ses_new',parentID:'ses_b'}})
  signal('permission.').fire({type:'permission.asked',serverId:'local',data:{sessionID:'ses_new',id:'early'}})
  await page.getByText('Ждут ответа 1').waitFor()
  await page.locator('.agent.wait[data-id="ses_new"] span').waitFor()
  await click('Сотрудники 1')
  assert.equal(await page.locator('.member').count(),1)
  await page.keyboard.press('Escape')
  routed=tabs[3];signal('route').fire(routed)
  await page.getByText(/Откройте локальную сессию/).waitFor()
  assert.equal(await page.locator('.agent').count(),0)
  assert.deepEqual(requests,[])
  assert.deepEqual(errors,[])
  office.onClose()
  assert.equal(closed,false)
  for(const s of signals.values())assert.equal(s.listeners.size,0)
  await new Promise(resolve=>setTimeout(resolve,250))
  assert.equal(closed,'office')
  console.log('DeskOps: tabs, pinning, requests, statistics, navigation, 20 branch switches and network isolation OK')
} finally {
  if(!closed)office?.onClose()
  if(errors.length)console.error(errors)
  await browser.close()
}
load('init.js')(ctx)
assert.equal(windows,1)
ctx.services.Embeds.Available=()=>false
button.run()
assert.equal(windows,2)
office.onClose()
for(const s of signals.values())assert.equal(s.listeners.size,0)
