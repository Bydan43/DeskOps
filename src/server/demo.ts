import { Office } from '../model/office.ts'
import type { Snapshot, Scenario } from '../shared.ts'

const roles = ['Lead','Frontend','Backend','API','UI','SQL','Docs','DevOps','SRE','CI/CD','QA','Review','Security','Explore','Mobile','Tests','Audit']
const tools = ['subagent','Edit','Write','Read','Edit','Bash','Read','Bash','Bash','Bash','Read','Read','Grep','Glob','Bash','Bash','Read']

export function demo(scenario: Scenario, now: number) {
  const office = new Office()
  const full = scenario === 'full'
  office.restore(roles.map((role, i) => ({
    id: role, parent: i ? (i === 12 ? 'Review' : 'Lead') : undefined, role:i?role:'Build',
    task: `demo.${role}`, tokens: 870 + 197 * i, input:720+180*i, output:150+17*i, cost: (i+1)*0.012, busy: false,
    model:i%2?'Atlas':'Nova',provider:'Demo',
    recentUsage:[{model:i%2?'Atlas':'Nova',tokens:870+197*i}],
    context:{used:600+180*i,limit:4096,trigger:3200},
    files:{items:i===7?[{name:'deployment.yaml',status:'modified'},{name:'values.yaml',status:'added'}]:[],omitted:0},
    command: role === 'DevOps' ? 'kubectl get pods' : undefined
  })),now-7200000)
  let serial = 0
  roles.forEach((session, i) => {
    const event = (offset: number) => ({ session, at: now - (scenario==='rest'?180000:85000) - 7000*i + offset, id: String(serial++) })
    for(let n=0;n<4;n++){
      const base=-6600000+n*1600000+i%5*80000
      office.change({...event(base),kind:'start'})
      if((i+n)%3===0) {
        office.change({...event(base+330000),kind:'ask',key:'old'})
        office.change({...event(base+470000),kind:'answer',key:'old'})
      }
      office.change({...event(base+580000+i%4*98000),kind:'end',result:'succeeded'})
    }
    office.change({ ...event(0), kind: 'start' })
    office.change({ ...event(2500), kind: 'call', key: 'file', name: 'Read' })
    office.change({ ...event(4700), kind: 'done', key: 'file' })
    office.change({ ...event(6000), kind: 'call', key: 'main', name: tools[i] })
    if(scenario==='rest'){
      office.change({...event(12000),kind:'end',result:'succeeded'})
      return
    }
    if (!full && (i === 1 || i === 10)) office.change({ ...event(9000), kind: 'ask', key: i===1?'q':'p',
      name: i === 1 ? 'demo.form' : 'demo.permission' })
    if (!full && (i === 8 || i === 14 || i === 15)) office.change({ ...event(12000), kind: 'end',
      result: i === 8 ? 'failed' : 'succeeded', reason: i === 8 ? 'demo.timeout' : undefined })
  })
  return (elapsed: number): Snapshot => {
    const failed = scenario === 'offline' && elapsed < 6800
    return { people: office.view(), connection: failed ? elapsed < 5300 ? 'offline' : 'syncing' : 'demo',
      updated: failed ? now : now + elapsed }
  }
}
