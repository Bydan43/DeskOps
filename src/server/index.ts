import { createServer } from 'node:http'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { resolve, extname } from 'node:path'
import { scenarios, type Scenario, type Snapshot } from '../shared.ts'
import { connect, observe, projects, sessions } from './opencode.ts'
import { demo } from './demo.ts'
import { contextInfo, fileInfo } from '../model/opencode.ts'

if (existsSync('.env')) process.loadEnvFile('.env')
const port = Number(process.env.DESKOPS_PORT ?? 5180)
const host = `127.0.0.1:${port}`
const watching=new Set<Set<string>>()
const current = process.env.OPENCODE_URL && (process.env.OPENCODE_SESSION_ID || process.env.DESKOPS_ROOT)
const mime: Record<string,string> = {
  '.html':'text/html; charset=utf-8', '.js':'text/javascript', '.css':'text/css',
  '.json':'application/json', '.png':'image/png', '.woff2':'font/woff2', '.woff':'font/woff'
}
const server = createServer(async (req,res) => {
  const headers = req.headers
  if (req.method !== 'GET' || headers.host !== host || headers.origin && headers.origin !== `http://${host}` ||
    headers['sec-fetch-site'] === 'cross-site') return res.writeHead(403).end()
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('X-Frame-Options','DENY')
  const ctrl = new AbortController()
  res.on('close', () => ctrl.abort())
  try {
    const { pathname, searchParams } = new URL(req.url!, `http://${host}`)
    if (!pathname.startsWith('/api/')) {
      if (vite) return vite.middlewares(req,res)
      const file = pathname === '/' ? '/index.html' : pathname
      if (!/^\/(?:index\.html|(?:assets|office)\/[\w./-]+)$/.test(file) || file.includes('..') || !mime[extname(file)])
        return res.writeHead(404).end()
      const bytes = await readFile(`dist${file}`)
      return res.writeHead(200, { 'Content-Type': mime[extname(file)] }).end(bytes)
    }
    res.setHeader('Cache-Control','no-store')
    const project = searchParams.get('project') ?? ''
    const root = searchParams.get('root') ?? ''
    const scenario = searchParams.get('demo') ?? ''
    const signal = AbortSignal.any([ctrl.signal, AbortSignal.timeout(10000)])
    const json = (data: unknown) => res.writeHead(200, { 'Content-Type':'application/json' }).end(JSON.stringify(data))
    if (pathname === '/api/start') return json({current:!!current})
    if(pathname==='/api/context'||pathname==='/api/files'){
      const sessionID=searchParams.get('id')??''
      if(![...watching].some(ids=>ids.has(sessionID)))return res.writeHead(403).end()
      const c=await connect(signal)
      return json(pathname==='/api/context'
        ? contextInfo((await c.experimental.session.contextUsage({sessionID,includeText:false,topItems:1},{signal})).window)
        : fileInfo(await c.session.diff({sessionID,context:0},{signal})))
    }
    if (pathname === '/api/projects') return json(await projects(await connect(signal), signal))
    if (pathname === '/api/roots') {
      const client = await connect(signal)
      if (!(await projects(client, signal)).some(p=>p.id === project)) return res.writeHead(400).end()
      return json((await sessions(client, project, signal, true)).map(s=>({ id:s.id, updated:s.time.updated })))
    }
    const automatic = searchParams.get('current') === '1' && !!current && !scenario && !project && !root
    if (pathname !== '/api/office' || !(automatic || Object.hasOwn(scenarios, scenario) ||
      /^[\w.-]{1,120}$/.test(project) && /^ses_[\w-]{1,120}$/.test(root) && !scenario)) return res.writeHead(400).end()
    res.writeHead(200, { 'Content-Type':'text/event-stream' })
    res.flushHeaders()
    const ids=new Set<string>()
    if(!scenario)watching.add(ids)
    res.on('close',()=>watching.delete(ids))
    let pending:Snapshot|undefined
    const send = (data: Snapshot) => {
      if(res.destroyed)return
      // A false return from write() still queues the snapshot. Keep only the latest update until drain.
      if(res.writableNeedDrain){pending=data;return}
      if(!scenario){
        ids.clear()
        if(data.connection==='connected')for(const p of data.people)ids.add(p.id)
      }
      res.write(`data: ${JSON.stringify(data)}\n\n`)
    }
    res.on('drain',()=>{
      const next=pending
      pending=undefined
      if(next)send(next)
    })
    const keepAlive = setInterval(() => {
      if(!res.writableNeedDrain)res.write(': keepalive\n\n')
    }, 15000)
    res.on('close', () => clearInterval(keepAlive))
    if (!scenario) return await observe(project,automatic ? current! : root,ctrl.signal,send)
    const day = demo(scenario as Scenario, Date.now())
    send(day(0))
    if (scenario === 'offline') for (const ms of [5300,6800]) {
      const timer = setTimeout(()=>send(day(ms)),ms)
      res.on('close',()=>clearTimeout(timer))
    }
  } catch {
    if (!res.headersSent) res.writeHead(503)
    res.end()
  }
})
const vite = process.argv.includes('--production') ? undefined : await (await import('vite')).createServer({
  root:'src/web', envFile:false, server: {
    middlewareMode:true, cors:false, hmr:{ server },
    fs:{ allow:[resolve('src/web'),resolve('src/shared.ts'),resolve('media/design/logo.svg'),resolve('node_modules')] }
  }
})
server.listen(port,'127.0.0.1',()=>console.log(`DeskOps · http://${host}`))
