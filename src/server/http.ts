import { createServer, type RequestListener } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'
import { scenarios, type Scenario, type Snapshot } from '../shared.ts'
import { connect, observe, projects, sessions } from './opencode.ts'
import { demo } from './demo.ts'
import { contextInfo, fileInfo } from '../model/opencode.ts'

export type CliFeed = {run:string; target:string; launched:number; listeners:Set<()=>void>; connect:typeof connect}
const mime: Record<string,string> = {
  '.html':'text/html; charset=utf-8', '.js':'text/javascript', '.css':'text/css',
  '.json':'application/json', '.png':'image/png', '.woff2':'font/woff2', '.woff':'font/woff'
}
export function officeServer(dir:string,source?:string|CliFeed,assets?:RequestListener) {
 const cli=typeof source==='object'?source:undefined
 const watching=new Set<Set<string>>()
 const server=createServer(async (req,res) => {
   const address=server.address()
   if(!address||typeof address==='string')return res.writeHead(503).end()
   const host=`127.0.0.1:${address.port}`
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
      if (assets) return assets(req,res)
      const file = pathname === '/' ? '/index.html' : pathname
      if (!/^\/(?:index\.html|(?:assets|office)\/[\w./-]+)$/.test(file) || file.includes('..') || !mime[extname(file)])
        return res.writeHead(404).end()
      const bytes = await readFile(dir+file)
      return res.writeHead(200, { 'Content-Type': mime[extname(file)] }).end(bytes)
    }
    res.setHeader('Cache-Control','no-store')
    // HTTP 204 tells EventSource to stop reconnecting after the port changes hands.
    if (searchParams.get('run') !== (cli?.run ?? null))
      return res.writeHead(pathname==='/api/office'?204:403).end()
    const project = searchParams.get('project') ?? ''
    const root = searchParams.get('root') ?? ''
    const scenario = searchParams.get('demo') ?? ''
    const signal = AbortSignal.any([ctrl.signal, AbortSignal.timeout(10000)])
    const json = (data: unknown) => res.writeHead(200, { 'Content-Type':'application/json' }).end(JSON.stringify(data))
    if (pathname === '/api/start') return json(cli?{current:true,cli:true}:{current:!!source})
    if(pathname==='/api/context'||pathname==='/api/files'){
      const sessionID=searchParams.get('id')??''
      if(![...watching].some(ids=>ids.has(sessionID)))return res.writeHead(403).end()
      const c=await (cli?.connect??connect)(signal)
      const result=pathname==='/api/context'
        ? contextInfo((await c.experimental.session.contextUsage({sessionID,includeText:false,topItems:1},{signal})).window)
        : fileInfo(await c.session.diff({sessionID,context:0},{signal}))
      if(![...watching].some(ids=>ids.has(sessionID)))return res.writeHead(403).end()
      return json(result)
    }
    const automatic = searchParams.get('current') === '1' && !!source && !scenario && !project && !root
    if(cli&&(!automatic||pathname!=='/api/office'))return res.writeHead(403).end()
    if (pathname === '/api/projects') return json(await projects(await connect(signal), signal))
    if (pathname === '/api/roots') {
      const client = await connect(signal)
      if (!(await projects(client, signal)).some(p=>p.id === project)) return res.writeHead(400).end()
      return json((await sessions(client, project, signal, true)).map(s=>({ id:s.id, updated:s.time.updated })))
    }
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
      res.write(`data: ${JSON.stringify(cli?{...data,target:cli.target}:data)}\n\n`)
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
    if(cli){
      let branch:AbortController|undefined
      let last:Snapshot
      const route=()=>{
        if(ids.has(cli.target))return send(last)
        branch?.abort()
        ids.clear()
        pending=undefined
        last={connection:'syncing',updated:0,people:[]}
        if(!cli.target)return send(last)
        branch=new AbortController()
        void observe('',cli.target,branch.signal,data=>{last=data;send(data)},cli.connect)
      }
      cli.launched=0
      cli.listeners.add(route)
      res.on('close',()=>{cli.listeners.delete(route);branch?.abort()})
      return route()
    }
    if (!scenario) return await observe(project,automatic && typeof source==='string'?source:root,ctrl.signal,send)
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
 return server
}
