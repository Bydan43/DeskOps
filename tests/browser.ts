import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { demo } from '../src/server/demo.ts'

const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL??'chrome'})
const url=`http://127.0.0.1:${process.env.DESKOPS_PORT??5180}`
const errors:string[]=[]
await mkdir('test-results',{recursive:true})
try {
  const page=await browser.newPage({locale:'ru-RU'})
  page.setDefaultTimeout(9000)
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  page.on('pageerror',e=>errors.push(e.message))
  const click=(name:string)=>page.getByRole('button',{name,exact:true}).click()
  async function lighting(mode:string) {
    await click('Настройки')
    await click('Отображение')
    await page.getByLabel('Освещение').selectOption(mode)
    await page.keyboard.press('Escape')
    await page.mouse.move(2,100)
  }
  async function checkLabels() {
    const area=await page.locator('main').boundingBox()
    assert.ok(area)
    assert.equal(await page.locator('.agent>i').count(),0)
    const tags=await page.locator('.agent span').evaluateAll(elements=>elements.map(e=>{
      const arrow=getComputedStyle(e,'::before')
      const badge=getComputedStyle(e,'::after')
      const rect=e.getBoundingClientRect(),button=e.parentElement!
      const {x,y}=button.getBoundingClientRect(),u=parseFloat(button.style.getPropertyValue('--u'))
      const marked=badge.content!=='none'
      return {pointer:arrow.display!=='none'&&parseFloat(arrow.borderTopWidth)>0,
        font:parseFloat(getComputedStyle(e).fontSize),left:rect.left,bottom:rect.bottom,
        top:rect.top+(marked?parseFloat(badge.top)-2:0),right:rect.right+(marked?2-parseFloat(badge.right):0),
        face:{left:x-.65*u,top:y-2.6*u,right:x+.65*u,bottom:y-1.42*u}}
    }))
    for(const [i,t] of tags.entries()) {
      assert.ok(t.pointer&&t.font>=11)
      assert.ok(t.left>=area.x&&t.right<=area.x+area.width&&t.top>=area.y&&t.bottom<=area.y+area.height)
      for(const other of tags.slice(i+1))assert.ok(other.left>=t.right||other.right<=t.left||other.bottom<=t.top||other.top>=t.bottom)
      for(const {face} of tags)assert.ok(face.left>=t.right||face.right<=t.left||face.bottom<=t.top||face.top>=t.bottom,
        `Label #${i} covers a face at width ${area.width}`)
    }
  }
  for(const [width,height] of [[800,600],[1366,768],[1920,1080]]) {
    await page.setViewportSize({width,height})
    await page.goto(url+'/?demo=day',{waitUntil:'domcontentloaded'})
    if(width===800)await lighting('day')
    const ready=async (name:string)=>{
      await page.waitForSelector('main[data-frames] .agent span')
      await page.evaluate(()=>document.fonts.ready)
      await page.mouse.move(2,100)
      assert.equal(await page.locator('.agent').count(),17)
      assert.equal(await page.locator('header').evaluate(el=>el.scrollWidth>el.clientWidth),false)
      await checkLabels()
      await page.screenshot({path:`test-results/${name}-${width}.png`})
    }
    await ready('day')
    await page.locator('header h1 img').evaluate(el=>(el as HTMLImageElement).decode())
    assert.equal(await page.locator('head link[rel="icon"]').getAttribute('href'),await page.locator('header h1 img').getAttribute('src'))
    if(width===800) {
      await page.locator('.source').click()
      await click('Все отдыхают')
      await page.getByText('Отдых 16').waitFor()
      await ready('rest')
      console.log(width,'×',height,'Labels and roster OK')
      continue
    }
    for(const [status,symbol] of [['wait','?'],['error','!']]){
      assert.equal(await page.locator(`.agent.${status} span`).first().evaluate(e=>getComputedStyle(e,'::after').content),`"${symbol}"`)
    }
    assert.equal(await page.locator('header time').count(),0)
    await page.locator('footer time').hover()
    await page.getByRole('tooltip').filter({hasText:'Длительность текущей операции'}).waitFor()
    const hintSize=Math.min(18,Math.max(13,width/100))*.8
    assert.ok(Math.abs(await page.locator('.panel-hint').evaluate(el=>parseFloat(getComputedStyle(el).fontSize))-hintSize)<.01)
    await page.getByRole('button',{name:'Связи на карте'}).hover()
    await page.getByRole('tooltip').filter({hasText:'делегировал'}).waitFor()
    await page.locator('.agent[data-id="Review"] span').click()
    await click('Связи на карте')
    await page.locator('.links>path.parent[d]').waitFor()
    await page.locator('.links>path.child[d]').waitFor()
    assert.equal(await page.locator('.keyline span').innerText(),'Постановщик')
    await page.mouse.move(10,8)
    if(width===1366)await page.screenshot({path:'test-results/links.png'})
    await page.keyboard.press('Escape')
    await page.locator('.links>path').first().waitFor({state:'detached'})
    await click('Требуют внимания 3')
    assert.equal(await page.locator('.alert').count(),3)
    assert.ok(await page.locator('.alert').evaluateAll(items=>items.every(row=>
      row.querySelector('b')!.getBoundingClientRect().right<row.querySelector('time')!.getBoundingClientRect().left)))
    if(width===1366)await page.screenshot({path:'test-results/alerts.png'})
    await click('Настроить уведомления →')
    assert.equal(await page.getByLabel('Звуковой сигнал').isChecked(),false)
    await page.keyboard.press('Escape')
    await click('Требуют внимания 3')
    await page.locator('.alert.permissions').click()
    await page.getByText('Демо · QA #10').waitFor()
    await page.keyboard.press('Escape')
    await page.locator('.agent[data-id="DevOps"] span').click()
    assert.match(await page.locator('.telemetry').innerText(),/Atlas/)
    await page.locator('.agent[data-id="Lead"] span').hover()
    await page.getByRole('tooltip').filter({hasText:'Контекст 15%'}).waitFor()
    assert.ok(Math.abs(await page.locator('.peek').evaluate(el=>parseFloat(getComputedStyle(el).fontSize))-hintSize)<.01)
    await page.locator('.identity').click()
    await page.getByText('Входящие').waitFor()
    await page.locator('.history .strip .work').first().waitFor()
    await click('Файлы')
    assert.match(await page.locator('.history').innerText(),/deployment.yaml/)
    await click('Связи')
    await page.getByRole('heading',{name:'Постановщик'}).waitFor()
    assert.equal(await page.locator('.tree button').count(),1)
    await page.keyboard.press('Escape')
    await click('Статистика офиса')
    await click('Активность')
    assert.equal(await page.locator('.team .lane').count(),17)
    for(const [button,minutes,period] of [['30 мин',30,'последние 30 минут'],['1 ч',60,'последний час'],['2 ч',120,'последние 2 часа'],['15 мин',15,'последние 15 минут']] as const){
      await click(button)
      assert.equal(await page.locator('.activity h3').innerText(),`Вызовы по минутам · ${period}`)
      assert.equal(await page.locator('.timeline>div').count(),minutes)
      const ticks=await page.locator('.ticks').allInnerTexts()
      assert.deepEqual(ticks,[ticks[0],ticks[0]])
      assert.ok(await page.locator('.timeline').evaluate(el=>el.scrollWidth<=el.clientWidth))
      if(minutes===120){
        if(width===1366)await page.screenshot({path:'test-results/activity.png'})
        await page.locator('.timeline').scrollIntoViewIfNeeded()
        await page.screenshot({path:`test-results/calls-${width}.png`})
      }
    }
    await click('Токены')
    assert.equal(await page.locator('button.usage').count(),16)
    await click('Инструменты')
    await page.locator('.bars').waitFor()
    await click('Журнал')
    await page.locator('.log').first().waitFor()
    await click('Структура')
    assert.equal(await page.locator('.tree button').count(),17)
    await page.locator('.tree ul ul button').first().click()
    await page.getByText('Демо · Security #12').waitFor()
    await page.keyboard.press('Escape')
    await page.locator('.agent[data-id="DevOps"] span').click()
    await page.locator('nav').getByRole('button',{name:'Сотрудники 16'}).click()
    await page.getByRole('heading',{name:'Сотрудники · 16'}).waitFor()
    assert.equal(await page.locator('.member').count(),16)
    assert.equal(await page.locator('.roster .context').count(),16)
    assert.ok(await page.locator('.roster .context.high').count()>0)
    assert.equal(await page.locator('.member',{hasText:'Lead'}).count(),0)
    await page.keyboard.press('Escape')
    assert.match(await page.locator('footer').innerText(),/kubectl get pods/)
    assert.doesNotMatch(await page.locator('header').innerText(),/Этаж/)
    await click('Ждут ответа 2')
    assert.equal(await page.locator('.agent:not(.muted)').count(),2)
    await page.locator('.agent[data-id="Frontend"] span[data-wait]').click()
    assert.equal(await page.locator('footer .primary').count(),0)
    await page.locator('.task').click()
    await page.getByText('Демо · Frontend #01').waitFor()
    assert.match(await page.locator('.status').innerText(),/Ждёт ответа/)
    await click('Действия')
    assert.equal(await page.locator('.log .completed').count(),1)
    const center=await page.locator('.log span:first-of-type').first().evaluate(el=>el.getBoundingClientRect().left+el.clientWidth/2)
    assert.ok(Math.abs(center-width/2)<2)
    await click('Обзор')
    await click('Постановщик: Lead · Build →')
    await click('← Вернуться к сотруднику')
    await page.keyboard.press('Escape')
    await click('Ждут ответа 2')
    await page.keyboard.press('ArrowRight')
    assert.match(await page.locator('footer').innerText(),/Backend/)
    await page.keyboard.press('+')
    await click('Настройки')
    await click('Мониторинг')
    if(width===1366)await page.screenshot({path:'test-results/settings.png'})
    await page.getByLabel('Долгий вызов, мин').fill('7')
    await page.keyboard.press('Enter')
    await click('Уведомления')
    assert.equal(await page.getByLabel('Звуковой сигнал').isChecked(),false)
    await click('Поведение')
    assert.equal(await page.getByLabel('Уход из офиса, мин').inputValue(),'15')
    await click('Отображение')
    await click('Весь офис')
    await page.keyboard.press('Escape')
    await page.getByText('Mobile',{exact:true}).click()
    assert.equal(await page.locator('footer .tool').count(),0)
    assert.equal(await page.locator('footer .task').innerText(),'Отдых · Завершено')
    await page.locator('footer time[data-hint^="Длительность отдыха"]').waitFor()
    await lighting('night')
    await page.locator('main[data-light=night]').waitFor()
    await checkLabels()
    assert.equal(await page.locator('.agent.wait').count(),2)
    assert.equal(await page.locator('.agent.error').count(),1)
    await page.screenshot({path:`test-results/night-${width}.png`})
    await lighting('day')
    await page.locator('.source').click()
    await click('Все заняты')
    await page.getByText('В работе 16').waitFor()
    await ready('full')
    await click('Настройки')
    await click('Мониторинг')
    assert.equal(await page.getByLabel('Долгий вызов, мин').inputValue(),'7')
    await click('Восстановить по умолчанию')
    await page.keyboard.press('Escape')
    await lighting('day')
    await page.locator('.source').click()
    await click('Все отдыхают')
    await page.getByText('Отдых 16').waitFor()
    await ready('rest')
    assert.equal(await page.locator('.agent.rest').count(),17)
    const lead=await page.locator('.agent[data-id="Lead"] span').boundingBox()
    assert.ok(lead&&lead.y>height/2&&lead.x>width/2)
    await page.locator('.source').click()
    await click('Сбой связи')
    await page.locator('main strong').filter({hasText:'Нет связи'}).waitFor()
    await page.locator('main strong').waitFor({state:'detached'})
    assert.equal(await page.locator('.agent').count(),17)
    console.log(width,'×',height,'OK')
  }
  await page.goto(url+'/?demo=day',{waitUntil:'domcontentloaded'})
  await page.waitForSelector('main[data-frames] .agent span')
  const canvas=await page.locator('main canvas').elementHandle()
  await page.locator('.agent[data-id="DevOps"] span').click()
  await page.keyboard.press('+')
  const agent=page.locator('.agent.selected')
  const scale=()=>agent.evaluate(el=>el.style.getPropertyValue('--u'))
  await click('Настройки')
  const zoom=await scale()
  await page.getByLabel('Язык интерфейса').selectOption('en')
  await page.getByText('Match browser (Русский)').waitFor({state:'attached'})
  await page.keyboard.press('Escape')
  assert.ok(await canvas.evaluate(el=>el.isConnected))
  assert.equal(await agent.getAttribute('data-id'),'DevOps')
  assert.equal(await scale(),zoom)
  assert.match(await page.locator('footer').innerText(),/kubectl get pods/)
  assert.equal(await page.locator('.task').innerText(),'Checking the cluster')
  await page.keyboard.press('0')
  await page.reload({waitUntil:'domcontentloaded'})
  await page.waitForSelector('html[lang=en] main[data-frames] .agent span')
  for(const [width,height] of [[800,600],[1366,768],[1920,1080]]){
    await page.setViewportSize({width,height})
    await page.evaluate(()=>document.fonts.ready)
    await page.waitForFunction(()=>Number(document.querySelector('main')?.dataset.frames)>=30)
    await page.mouse.move(2,100)
    await page.screenshot({path:`test-results/en-${width}.png`})
    await checkLabels()
    assert.ok(await page.locator('header,footer,nav').evaluateAll(nodes=>nodes.every(el=>el.scrollWidth<=el.clientWidth+1)))
    assert.doesNotMatch(await page.locator('body').innerText(),/[а-яё]|{{|demo\./i)
    await click('Needs attention 3')
    await page.getByText('Permission needed to run tests').waitFor()
    assert.ok(await page.locator('.alert').evaluateAll(nodes=>nodes.every(el=>el.scrollWidth<=el.clientWidth+1)))
    await page.keyboard.press('Escape')
  }
  await click('Office statistics')
  await click('Activity')
  await click('2 h')
  await page.getByText('Calls per minute · last 2 hours').waitFor()
  const changeLocale=(tag:string)=>page.evaluate(value=>{
    Object.defineProperty(navigator,'language',{configurable:true,value})
    dispatchEvent(new Event('languagechange'))
  },tag)
  await changeLocale('fr-FR')
  await page.keyboard.press('Escape')
  await click('Settings')
  await page.getByLabel('Interface language').selectOption('auto')
  await page.getByText('Match browser (English)').waitFor({state:'attached'})
  await page.keyboard.press('Escape')
  await click('Office statistics')
  await click('Activity')
  await click('2 h')
  await changeLocale('ru-RU')
  await page.getByText('Вызовы по минутам · последние 2 часа').waitFor()
  assert.equal(await page.locator('.timeline>div').count(),120)
  await page.keyboard.press('Escape')
  console.log('RU ↔ EN: selection, zoom, persistence, browser locale and history OK')
  const data=demo('day',Date.now())(0)
  data.connection='syncing'
  data.people[1].status='unknown'
  const member=data.people[7]
  member.id='ses_0123456789abcdefghijklmnop'
  member.role='АдминистраторИнфраструктуры'.repeat(4)
  member.task='Проверить конфигурацию '+ 'сверхдлинноеНазваниеКомпонента'.repeat(8)
  member.tool='очень_длинное_имя_инструмента_'.repeat(4)
  member.command=undefined
  member.extra=12
  await page.route('**/api/start',r=>r.fulfill({json:{current:true}}))
  await page.route('**/api/context?id=*',r=>{
    const id=new URL(r.request().url()).searchParams.get('id')
    const person=data.people.find(p=>p.id===id)
    assert.ok(person?.context,`Missing context fixture: ${id}`)
    return r.fulfill({json:person.context})
  })
  await page.addInitScript(snapshot=>{
    if(location.hash==='#slow'){
      snapshot.connection='connected'
      const call=snapshot.people[9].history.find(h=>h.step==='running')!
      call.began=Date.now()-300000
      snapshot.people[9].history.push({text:'Read',step:'error',began:Date.now()-90*60000,at:Date.now()-1000})
    }
    if(['#lift','#crowd','#idle','#away'].includes(location.hash)){
      snapshot.connection='connected'
      if(location.hash!=='#crowd')snapshot.people=snapshot.people.slice(0,14)
      for(const p of snapshot.people.slice(1)){
        p.status=location.hash==='#crowd'||location.hash==='#lift'&&p.number>8?'work':'rest'
        if(location.hash==='#away')p.end=snapshot.updated-900000
        p.label='general #'+p.number
      }
    }
    Object.defineProperty(window,'EventSource',{value:class {
      onmessage?:(e:MessageEvent)=>void
      constructor(){queueMicrotask(()=>this.onmessage?.(new MessageEvent('message',{data:JSON.stringify(snapshot)})))}
      close(){}
    }})
  },data)
  await page.goto(url+'/?test=slow#slow',{waitUntil:'domcontentloaded'})
  await page.locator('.source[aria-description="Подключено"]').hover()
  assert.equal(await page.locator('.source').innerText(),'OpenCode')
  await page.getByRole('tooltip').filter({hasText:'Подключено'}).waitFor()
  const slow=page.locator('.agent[data-id="CI/CD"] span[data-slow]')
  await slow.hover()
  await page.locator('.peek .slow').filter({hasText:'Долгий вызов: Выполнение команды ·'}).waitFor()
  assert.doesNotMatch(await page.locator('.peek').innerText(),/bash/i)
  await slow.click()
  await page.locator('.identity').click()
  assert.match(await page.locator('dialog').innerText(),/Долгий вызов: Выполнение команды ·/)
  await page.keyboard.press('Escape')
  await click('Статистика офиса')
  await click('Активность')
  const pastError=page.locator('.timeline>div[title$="ошибок 1"]')
  assert.equal(await pastError.count(),0)
  await click('2 ч')
  assert.equal(await pastError.count(),1)
  await click('1 ч')
  assert.equal(await pastError.count(),0)
  await page.keyboard.press('Escape')
  await lighting('auto')
  await page.clock.setFixedTime(new Date(2026,11,25,20,59))
  await page.locator('main[data-light=evening]').waitFor()
  await page.clock.setFixedTime(new Date(2026,11,25,21,0))
  await page.locator('main[data-light=night]').waitFor()
  await lighting('morning')
  await page.locator('main[data-light=morning]').waitFor()
  await page.clock.setFixedTime(new Date())
  await lighting('auto')
  for(const [width,height] of [[608,628],[1366,768],[1920,1080]]){
    await page.setViewportSize({width,height})
    await page.goto(url+`/?test=${width}#lift`,{waitUntil:'domcontentloaded'})
    await page.waitForSelector('main[data-frames] .agent span')
    await page.evaluate(()=>document.fonts.ready)
    assert.equal(await page.locator('.agent.work').count(),6)
    await checkLabels()
    await page.goto(url+`/?test=crowd-${width}#crowd`,{waitUntil:'domcontentloaded'})
    await page.waitForSelector('main[data-frames] .agent span')
    assert.equal(await page.locator('.agent.work').count(),17)
    await checkLabels()
    await page.waitForFunction(()=>Number(document.querySelector('main')?.dataset.frames)>=45)
    await checkLabels()
  }
  await page.goto(url+'/?test=idle#idle',{waitUntil:'domcontentloaded'})
  await page.waitForSelector('main[data-frames] .agent span')
  assert.equal(await page.locator('.agent.rest').count(),13)
  // Capture both upper racks without the chart or nearby desks.
  const area=await page.locator('main canvas').boundingBox()
  assert.ok(area)
  const tile=Math.min(area.width/59,area.height/30)
  const clip={x:Math.round(area.x+(area.width-59*tile)/2+1.5*tile),
    y:Math.round(area.y+(area.height-30*tile)/2+20.25*tile),width:72,height:46}
  const before=await page.screenshot({clip})
  await page.waitForTimeout(380)
  assert.ok(!before.equals(await page.screenshot({clip})),'Rack lights must blink even when everyone is idle')
  await page.goto(url+'/?test=away#away',{waitUntil:'domcontentloaded'})
  await page.waitForSelector('main[data-frames] .agent span')
  assert.equal(await page.locator('.agent').count(),1)
  await page.locator('nav').getByText('Вне офиса: 13').waitFor()
  await click('Сотрудники 13')
  assert.equal(await page.locator('.member',{hasText:'Вне офиса'}).count(),13)
  await page.locator('.member').first().click()
  assert.match(await page.locator('.history .status').innerText(),/Вне офиса/)
  await page.keyboard.press('Escape')
  assert.match(await page.locator('.task').innerText(),/Вне офиса/)
  await page.goto(url,{waitUntil:'domcontentloaded'})
  await page.waitForSelector('main[data-frames] .agent span')
  assert.equal(await page.locator('[data-slow]').count(),0)
  for(let i=0;i<7;i++)await page.keyboard.press('ArrowRight')
  await page.locator('.identity').getByText(member.role,{exact:true}).waitFor()
  await page.evaluate(()=>document.fonts.ready)
  for(const width of [1920,1366,1001,800,760,681,640,600,520,480,479,390,320]) {
    await page.setViewportSize({width,height:768})
    if(width>=480)assert.ok(await page.locator('footer').evaluate(f=>{
      const {top,height}=f.getBoundingClientRect()
      return [...f.querySelectorAll('button,time')].every(e=>{
        const r=e.getBoundingClientRect()
        return !r.width||Math.abs(r.top+r.height/2-top-height/2)<3
      })
    }),`The footer must fit on one line at ${width}px`)
    for(const field of ['.task','.tool']) {
      await page.locator(field).hover()
      const faults=await page.evaluate(()=>{
        const failures:string[]=[]
        for(const el of document.querySelectorAll('header,footer,nav,header button,footer button,.tool b')) {
          if(el.scrollWidth>el.clientWidth+1||el.scrollHeight>el.clientHeight+1)failures.push(el.className||el.tagName)
        }
        for(const panel of document.querySelectorAll('header,footer')) {
          const cells=[...panel.querySelectorAll('button,time,.divider,h1')].map(e=>e.getBoundingClientRect()).filter(r=>r.width)
          for(const [i,a] of cells.entries()) for(const b of cells.slice(i+1))
            if(a.bottom>b.top&&a.top<b.bottom&&a.left<=b.right&&a.right>=b.left)failures.push('Elements touch or overlap')
        }
        return failures
      })
      assert.deepEqual(faults,[],`${width}px ${field}: ${faults.join(', ')}`)
    }
    assert.match(await page.locator('footer').innerText(),/#07/)
    assert.match(await page.locator('.tool').innerText(),/\+12/)
  }
  assert.equal(await page.locator('footer .primary').count(),0)
  assert.ok(!(await page.locator('footer').innerText()).includes(member.id))
  await page.locator('.identity').click()
  const card=await page.locator('.history').innerText()
  for(const text of [member.id,member.role,member.task,member.tool])assert.ok(card.includes(text))
  assert.equal(await page.locator('dialog').evaluate(el=>el.scrollWidth>el.clientWidth),false)
  assert.deepEqual(errors,[])
} finally {
  if(errors.length)console.error(errors)
  await browser.close()
}
