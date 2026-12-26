import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'

const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL??'chrome'})
try {
  const page=await browser.newPage({locale:'en-US'})
  const tab=await page.context().newCDPSession(page)
  const app=await browser.newBrowserCDPSession()
  await tab.send('Performance.enable')
  const gpu=(await app.send('SystemInfo.getInfo')).gpu
  console.log(browser.version(),gpu.auxAttributes.glRenderer)
  async function metrics() {
    const {metrics}=await tab.send('Performance.getMetrics')
    return Object.fromEntries(metrics.map(m=>[m.name,m.value]))
  }
  // Count Pixi buffer clears independently of the requestAnimationFrame rate.
  await page.addInitScript(()=>{
    window.samples=[]
    for(const ctor of [WebGLRenderingContext,WebGL2RenderingContext]) {
      const clear=ctor.prototype.clear
      ctor.prototype.clear=function(...args) {
        if(this.canvas.isConnected)window.samples.push(performance.now())
        return clear.apply(this,args)
      }
    }
  })
  for(const [width,height] of [[1366,768],[1920,1080]]) {
    await page.setViewportSize({width,height})
    await page.goto(`http://127.0.0.1:${process.env.DESKOPS_PORT??5180}/?demo=full`)
    await page.waitForSelector('main[data-frames] .agent span')
    for(const fps of [30,15]) {
      await page.getByLabel('Settings').click()
      await page.getByRole('button',{name:'Display'}).click()
      await page.getByLabel('Frame rate').selectOption(String(fps))
      await page.keyboard.press('Escape')
      await page.evaluate(()=>{window.samples=[]})
      const before=await metrics()
      await page.waitForTimeout(6000)
      const after=await metrics()
      const times=await page.evaluate(()=>window.samples)
      const intervals=times.slice(1).map((x,i)=>x-times[i]).sort((a,b)=>a-b)
      assert.ok(intervals.length>0,'Frame counting requires WebGL')
      const rate=1000*intervals.length/(times.at(-1)-times[0])
      const cpu=(after.ProcessTime-before.ProcessTime)/(after.Timestamp-before.Timestamp)
      console.log(`${width}x${height} ${fps}: ${rate.toFixed(1)} FPS, p95 ${intervals[Math.floor(.95*intervals.length)].toFixed(1)} ms, CPU ${(100*cpu).toFixed(1)}% of one core, JS ${(after.JSHeapUsedSize/1048576).toFixed(1)} MiB`)
    }
    const hide=hidden=>page.evaluate(value=>{
      Object.defineProperty(document,'hidden',{value,configurable:true})
      document.dispatchEvent(new Event('visibilitychange'))
      window.samples=[]
    },hidden)
    await hide(true)
    await page.waitForTimeout(1100)
    assert.equal(await page.evaluate(()=>window.samples.length),0)
    await hide(false)
    await page.waitForFunction(()=>window.samples.length>=3)
    console.log('visibilitychange: pause and resume OK')
  }
} finally {
  await browser.close()
}
