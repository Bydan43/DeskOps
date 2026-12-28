import { basename } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { OpenCode, type OpenCodeClient, type SessionInfo } from '@opencode/client'
import { Service } from '@opencode/client/service'
import { Office } from '../model/office.ts'
import { branch, BranchEvents, normalize, safeName, staff } from '../model/opencode.ts'
import type { Snapshot } from '../shared.ts'

export { branch, normalize }

export async function connect(signal: AbortSignal,cli?:OpenCodeClient) {
  const auth = cli ? undefined : process.env.OPENCODE_AUTHORIZATION
  const service = auth ? undefined : await Service.discover()
  const url = new URL((cli ? service?.url : process.env.OPENCODE_URL) ?? '')
  if (!['127.0.0.1','localhost','[::1]'].includes(url.hostname) || url.protocol !== 'http:' ||
      url.username || url.password || url.search || url.hash || url.pathname !== '/') throw Error('address')
  const headers = auth ? { Authorization: auth } :
    service && new URL(service.url).origin === url.origin ? Service.headers(service) : undefined
  const client = OpenCode.make({
    baseUrl: url.origin, headers,
    fetch: (input, init) => fetch(input, { ...init, redirect: 'error' })
  })
  const { version,pid } = await client.server.info({ signal })
  if (!/^2\.\d+\.\d+/.test(version)) throw Error('version')
  if(cli){
    const host=await cli.server.info({signal})
    if(!pid||host.pid!==pid||!host.urls.some(address=>new URL(address).origin===url.origin))throw Error('service')
  }
  return client
}

export async function projects(client: OpenCodeClient, signal: AbortSignal) {
  const list = await client.project.list({}, { signal })
  return list.map(p => ({ id: p.id, name: safeName(p.name) || safeName(basename(p.canonical)) }))
}

export async function sessions(client: OpenCodeClient, project: string, signal: AbortSignal, roots = false) {
  const all = new Map<string, SessionInfo>()
  const seen = new Set<string>()
  let cursor: string | undefined
  do {
    const page = await client.session.list(cursor ? { cursor } :
      { project, parentID: roots ? null : undefined, limit: 50, order: 'desc' }, { signal })
    for (const s of page.data) if (s.projectID === project && (!roots || !s.parentID)) all.set(s.id, s)
    cursor = page.cursor.next ?? undefined
    if (cursor && seen.has(cursor)) throw Error('cursor')
    if (cursor) seen.add(cursor)
  } while (cursor)
  return [...all.values()]
}

async function snapshot(c: OpenCodeClient, project: string, root: string, signal: AbortSignal, known:Set<string>) {
  const rows = branch(await sessions(c, project, signal), root)
  for(const s of rows) known.add(s.id)
  const active = await c.session.active({ signal })
  return staff(rows,active,async sessionID=>Promise.all([
    c.session.form.list({sessionID},{signal}), c.permission.list({sessionID},{signal}),
    c.message.list({sessionID,order:'desc',type:'assistant',limit:8},{signal})
  ]))
}

export async function observe(project: string, root: string, signal: AbortSignal, send: (data: Snapshot) => void,open=connect) {
  const model = new Office()
  let updated = 0, attempt = 0, gap = false
  function publish(connection: Snapshot['connection']) {
    if (signal.aborted) return
    if (connection === 'connected') updated = Date.now()
    send({ connection, people: model.view(), updated, gap })
  }
  while (!signal.aborted) {
    const scope = new AbortController()
    const stop = AbortSignal.any([signal, scope.signal])
    let watchdog: NodeJS.Timeout | undefined
    let syncing: Promise<void> | undefined
    let flush: NodeJS.Timeout | undefined
    try {
      publish('syncing')
      const initial = AbortSignal.any([stop, AbortSignal.timeout(6000)])
      const c = await open(initial)
      if (!project) {
        let session = await c.session.get({sessionID:root},{signal:initial})
        const visited = new Set([session.id])
        while (session.parentID) {
          if (visited.has(session.parentID)) throw Error('parent')
          visited.add(session.parentID)
          session = await c.session.get({sessionID:session.parentID},{signal:initial})
        }
        project = session.projectID
        root = session.id
      }
      const events = new BranchEvents()
      events.known.add(root)
      let dirty = false
      // Events for this branch can arrive while any page is being fetched.
      async function sync() {
        do {
          dirty = false
          events.begin()
          const staff = await snapshot(c, project, root, AbortSignal.any([stop, AbortSignal.timeout(20000)]),events.known)
          stop.throwIfAborted()
          events.restore(model,staff)
          publish('connected')
        } while (dirty)
        attempt = 0
        syncing = undefined
      }
      const refresh = () => {
        if (syncing) dirty = true
        else syncing = sync().catch(() => scope.abort())
      }
      watchdog = setTimeout(() => scope.abort(), 45000)
      for await (const event of c.event.subscribe({ signal: stop, onActivity: () => watchdog?.refresh() })) {
        if (event.type === 'server.connected') { refresh(); continue }
        if (event.type === 'session.created') {
          if (event.data.projectID === project && event.data.parentID && (syncing || events.known.has(event.data.parentID))) {
            events.created(event.data.sessionID)
            refresh()
          }
          continue
        }
        if (event.type === 'session.deleted' || event.type === 'session.agent.selected' || event.type === 'session.model.selected' || event.type === 'session.status') {
          if (events.known.has(event.data.sessionID)) refresh()
          continue
        }
        const change = normalize(event)
        if (!change || !events.known.has(change.session)) continue
        if (syncing) {
          if (!events.buffer(change)) throw Error('overflow')
        } else if (model.change(change)) {
          if (!flush) flush = setTimeout(() => {
            flush = undefined
            if (!syncing && !stop.aborted) publish('connected')
          }, 32)
        }
      }
    } catch {
      // Transport errors can contain URLs and session data.
    } finally {
      scope.abort()
      clearTimeout(watchdog)
      clearTimeout(flush)
      await syncing
    }
    if (updated) {gap = true;model.disconnect(updated)}
    publish('offline')
    await sleep(Math.min(30000, 1000 * 2**attempt++ + Math.random()*300), undefined, { signal }).catch(() => {})
  }
}
