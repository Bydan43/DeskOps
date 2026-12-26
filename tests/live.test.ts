import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { Office, type Change, type Staff } from '../src/model/office.ts'
import { counts } from '../src/shared.ts'
import { floor } from '../src/web/map.ts'
import { Movement } from '../src/web/simulation.ts'

test('Office fixture covers nesting, duplicates, step failures, requests and token usage',()=>{
  const office=new Office()
  const read=(name:string)=>JSON.parse(readFileSync(new URL(`live/${name}.json`,import.meta.url),'utf8'))
  office.restore(read('team') as Staff[])
  for(const event of read('events') as Change[])office.change(event)
  const people=office.view()
  const [,alpha,beta,gamma]=people
  assert.deepEqual(counts(people),{work:2,wait:1,error:1,rest:1,unknown:0})
  const sim=new Movement(floor(),false,true)
  sim.sync([people[0]],0)
  sim.sync(people,10)
  const arrivals=sim.actors.filter(a=>a.status==='wait'||a.status==='error')
  assert.deepEqual(arrivals.map(a=>a.pose),['wait','error'])
  assert.ok(arrivals.every(a=>!a.atDesk()))
  for(let t=10;t<25000;t+=50)sim.tick(t,50)
  assert.ok(arrivals.every(a=>a.atDesk()))
  assert.deepEqual(arrivals.map(a=>a.pose),['wait','error'])
  assert.deepEqual([alpha.label,beta.label,gamma.parent],['Explore #1','Explore #2','alpha'])
  assert.deepEqual([alpha.tool,alpha.extra,alpha.toolStart],['grep',0,150])
  assert.equal(alpha.history.filter(e=>e.step).length,2)
  const staff=people.filter(p=>p.parent)
  assert.equal(staff.filter(p=>p.parent==='lead').length,4)
  assert.deepEqual((['input','output','tokens'] as const).map(field=>
    staff.reduce((sum,p)=>sum+p[field]!,0)),[2210,360,2570])
  assert.equal(staff.flatMap(p=>p.history).filter(h=>h.step==='error').length,1)
  assert.equal(alpha.history.filter(h=>h.text==='event.retry').length,1)
  office.change({id:'answer',session:'gamma',at:260,kind:'answer',key:'question'})
  assert.equal(office.view().find(p=>p.id==='gamma')?.status,'work')
  for(const p of staff.filter(p=>p.status==='work'||p.status==='wait')){
    office.change({id:`end:${p.id}`,session:p.id,at:300,kind:'end',result:'succeeded'})
  }
  assert.deepEqual(counts(office.view()),{work:0,wait:0,error:1,rest:4,unknown:0})
  assert.ok(office.view().every(p=>!p.active))
})
