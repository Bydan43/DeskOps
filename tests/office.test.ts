import test from 'node:test'
import assert from 'node:assert/strict'
import { Office, type Change } from '../src/model/office.ts'
import { counts } from '../src/shared.ts'
import { demo } from '../src/server/demo.ts'
import { at, distance, floor, key, neighbors, route, tileSize } from '../src/web/map.ts'
import { Actor, Movement, timing } from '../src/web/simulation.ts'
import { longCall, officeTime } from '../src/web/time.ts'
import { attention, level, toolLabel, waitTime } from '../src/web/monitor.ts'
import { defaults, preferences } from '../src/web/preferences.ts'

const start=500000
const day=demo('day',start)(0).people
const full=demo('full',start)(0).people
test('Lead keeps one identity across role changes, gaps in activity and pending requests',()=>{
  const o=new Office()
  o.restore([{id:'root',role:'build',busy:true}],100)
  assert.equal(o.view()[0].label,'Lead · Build')
  const pending:[string,string][]=[['p1','event.permission']]
  o.restore([{id:'root',role:'plan',busy:true,pending}],200)
  assert.equal(o.view()[0].label,'Lead · Plan')
  assert.equal(o.view()[0].requests![0].observed,true)
  o.change({session:'root',kind:'ask',id:'1',key:'f2',at:300})
  assert.equal(waitTime(o.view()[0],60199,defaults),undefined)
  assert.deepEqual(waitTime(o.view()[0],60200,defaults),{at:200,observed:true,level:'normal'})
  o.change({session:'root',kind:'answer',id:'2',key:'p1',at:60210})
  assert.deepEqual(waitTime(o.view()[0],300300,defaults),{at:300,observed:false,level:'warn'})
  assert.equal(waitTime(o.view()[0],900300,defaults)?.level,'urgent')
  o.disconnect(901000)
  o.restore([{id:'root',role:'Design',busy:true}],905000)
  assert.equal(o.view().length,1)
  const [lead]=o.view()
  assert.equal(lead.number,0)
  assert.equal(lead.label,'Lead · Design')
  assert.deepEqual(lead.changes,[{at:100,status:'work'},{at:200,status:'wait'},{at:901000,status:'unknown'},{at:905000,status:'work'}])
  assert.equal(lead.requests?.length,0)
})

test('Short labels work across shells and the journal retains the tool name',()=>{
  for(const name of ['shell','Bash','PowerShell'])assert.equal(toolLabel(name),'Running a command')
  assert.equal(toolLabel('Grep'),'Search')
  assert.equal(toolLabel('search'),'Search')
  assert.equal(toolLabel('apply_patch'),'Editing a file')
  assert.equal(toolLabel('webfetch'),'Web access')
  assert.equal(toolLabel('subagent'),'Delegating a task')
  assert.equal(toolLabel('glob',true),'Search (glob)')
  assert.equal(toolLabel('example.MyTool',true),'example.MyTool')
  assert.equal(toolLabel('constructor'),'constructor')
})

test('The attention queue respects filters, priority, age and connection loss',()=>{
  const snapshot=demo('day',start)(0)
  assert.deepEqual(attention(snapshot,start,defaults).map(a=>a.kind),['errors','permissions','questions'])
  const opts={...defaults,errors:false,questions:false,slow:1}
  const notices=attention(snapshot,start,opts)
  assert.equal(notices[0].kind,'permissions')
  assert.equal(notices.filter(i=>i.kind==='long').length,12)
  assert.equal(notices.find(i=>i.person?.number===9)?.text,'Long-running tool: Running a command')
  assert.equal(notices.at(-1)?.person?.number,0)
  snapshot.connection='offline'
  assert.deepEqual(attention(snapshot,start,opts).map(i=>i.kind),['lost'])
  assert.deepEqual(attention(snapshot,start,{...opts,lost:false}),[])
})

test('Preferences validate threshold order and leave session state unchanged',()=>{
  const p=preferences({fps:10,moderate:90,high:80,wait:10,coffee:200,leave:1,sound:'yes',leadRest:false,slow:2})
  assert.deepEqual(p,{...defaults,leadRest:false,slow:2})
  assert.equal(level({used:70,limit:100},p),'moderate')
  assert.equal(level({used:85,limit:100},p),'high')
  assert.equal(level({used:63,limit:100,trigger:63},p),'high')
  const sim=new Movement(floor(),false,true)
  sim.settings=p
  const idle=demo('rest',1000000)(0)
  sim.sync(idle.people,0,idle.updated)
  assert.ok(sim.actors[0].atDesk())
  assert.equal(sim.actors[0].status,'rest')
  assert.equal(counts(idle.people).rest,16)
})

test('Lighting follows local time and manual overrides leave the clock unchanged',()=>{
  for(const [hour,phase] of [[0,'night'],[5,'night'],[6,'morning'],[9,'morning'],[10,'day'],[17,'day'],[18,'evening'],[20,'evening'],[21,'night'],[23,'night']] as const){
    const now=new Date(2026,11,25,hour,0)
    assert.deepEqual(officeTime(now,'auto'),{minute:hour*60,light:phase})
    now.setMinutes(59)
    assert.deepEqual(officeTime(now,'auto'),{minute:hour*60+59,light:phase})
    assert.deepEqual(officeTime(now,'day'),{minute:hour*60+59,light:'day'})
  }
})

test('A long parallel call preserves status and its badge clears on wait or completion',()=>{
  const {o,view,event}=setup()
  o.change({...event(1),kind:'call',key:'a',name:'shell'})
  o.change({...event(200000),kind:'call',key:'b',name:'read'})
  assert.equal(longCall(view(),300000),undefined)
  assert.deepEqual(longCall(view(),300001),{name:'shell',began:1})
  assert.equal(view().status,'work')
  o.change({...event(300002),kind:'ask',key:'q'})
  assert.equal(longCall(view(),300002),undefined)
  o.change({...event(300003),kind:'answer',key:'q'})
  o.change({...event(300004),kind:'done',key:'a'})
  assert.equal(longCall(view(),300004),undefined)
  assert.equal(longCall(view(),500000)?.name,'read')
  o.change({...event(500001),kind:'end',result:'succeeded'})
  assert.equal(longCall(view(),500001),undefined)
})
const staff=[
  {id:'root',role:'Lead',busy:true},
  {id:'one',role:'Explore',parent:'root',busy:true},
  {id:'two',role:'Explore',parent:'one',busy:true}
]
function setup(){
  const o=new Office()
  o.restore(structuredClone(staff))
  const view=()=>o.view()[1]
  const event=(at:number)=>({id:String(at),at,session:'one'})
  return {o,view,event}
}

test('Demo scenarios cover a regular day, full occupancy, disconnect and recovery',()=>{
  assert.deepEqual(counts(day),{work:11,rest:2,wait:2,error:1,unknown:0})
  assert.equal(day[7].role,'DevOps')
  assert.equal(day[7].tool,'Bash')
  assert.equal(counts(full).work,16)
  const offline=demo('offline',start)
  assert.equal(offline(0).connection,'offline')
  assert.equal(offline(5300).connection,'syncing')
  assert.equal(offline(6800).connection,'demo')
  assert.deepEqual(offline(6800).people,day)
})

test('Session numbers and parents survive duplicates, late results and restarts',()=>{
  const {o,event,view}=setup()
  o.restore([staff[0],staff[2],staff[1]].map(s=>({...s})))
  assert.deepEqual(o.view().map(p=>p.label),['Lead','Explore #2','Explore #1'])
  assert.equal(view().parent,'one')
  o.restore(structuredClone(staff))
  const change:Change={...event(20),kind:'start',seq:20}
  assert.ok(o.change(change))
  assert.ok(!o.change(change))
  o.change({...event(21),kind:'end',seq:19,result:'failed'})
  assert.equal(view().status,'work')
  o.change({...event(22),kind:'end',seq:21,result:'interrupted'})
  assert.equal(view().result,'interrupted')
  o.change({...event(25),kind:'start',seq:22})
  assert.equal(view().result,undefined)
  assert.ok(view().history.some(h=>h.text==='result.interrupted'))
})

test('Parallel tools, a retry after a failed command and two independent requests',()=>{
  const {o,event,view}=setup()
  o.change({...event(0),kind:'call',key:'a',name:'Read'})
  o.change({...event(100),kind:'call',key:'b',name:'Bash'})
  assert.equal(view().extra,1)
  assert.equal(view().tool,'Bash')
  o.change({...event(200),kind:'fail',key:'a'})
  o.change({...event(240),kind:'retry'})
  assert.equal(view().extra,0)
  assert.equal(view().active,true)
  assert.equal(view().status,'work')
  o.change({...event(1500),kind:'done',key:'b'})
  assert.equal(view().active,false)
  assert.equal(view().phase,'retry')
  assert.equal(view().status,'work')
  for(const [i,key] of ['permission','form'].entries())o.change({...event(1600+i),kind:'ask',key})
  o.change({...event(1610),kind:'answer',key:'form'})
  assert.equal(view().status,'wait')
  o.change({...event(1620),kind:'answer',key:'permission'})
  o.change({...event(1605),kind:'ask',key:'permission'})
  assert.equal(view().status,'work')
  o.change({...event(1630),kind:'call',key:'c',name:'Edit'})
  assert.equal(view().phase,undefined)
  o.change({...event(1640),kind:'end',result:'failed'})
  assert.equal(view().status,'error')
  assert.equal(view().active,false)
})

test('Reconciliation matches calls with their results even when timestamps coincide',()=>{
  const {o,event,view}=setup()
  for(const key of ['a','b'])o.change({...event(5),id:key,kind:'call',key,name:'grep'})
  o.change({...event(7),kind:'done',key:'a'})
  o.change({...event(6),kind:'call',key:'a',name:'grep'})
  assert.equal(view().history.length,2)
  assert.equal(view().extra,0)
  assert.equal(view().tool,'grep')
  const recent=['a','b'].map(key=>({key,at:8,text:'grep',step:'completed' as const}))
  o.restore([{...staff[1],busy:false,recent},staff[0]])
  const worker=o.view()[0]
  assert.equal(worker.history.length,2)
  assert.ok(worker.history.every(h=>h.step==='completed'))
  assert.equal(worker.tool,undefined)
  assert.equal(worker.status,'rest')
})

test('Late calls and names preserve the most recent running tool and its start time',()=>{
  const {o,event,view}=setup()
  o.change({...event(30),kind:'call',key:'cmd'})
  o.change({...event(10),kind:'call',key:'a',name:'read'})
  o.change({...event(20),kind:'prepare',key:'cmd',name:'shell'})
  assert.deepEqual([view().tool,view().toolStart,view().extra],['shell',30,1])
  o.change({...event(40),kind:'fail',key:'cmd'})
  assert.deepEqual([view().tool,view().toolStart,view().status],['read',10,'work'])
  o.change({...event(50),kind:'done',key:'a'})
  o.change({...event(60),kind:'end',result:'succeeded'})
  assert.equal(view().status,'rest')
})

test('Only matching phase events change the work pose; errors interrupt it',()=>{
  const {o,event,view}=setup()
  const a=new Actor(view(),undefined,floor().lift)
  o.change({...event(2),kind:'phaseEnd',phase:'writing',key:'old',seq:1})
  o.change({...event(1),kind:'phase',phase:'writing',key:'old',seq:0})
  assert.equal(view().phase,undefined)
  o.change({...event(3),kind:'phase',phase:'thinking',key:'a',seq:2})
  a.update(view(),3)
  assert.equal(a.pose,'think')
  o.change({...event(300),kind:'phase',phase:'writing',key:'b',seq:3})
  o.change({...event(310),kind:'phaseEnd',phase:'writing',key:'a',seq:4})
  o.change({...event(320),kind:'retry',seq:2})
  assert.equal(view().phase,'writing')
  a.update(view(),320)
  assert.equal(a.pose,'type')
  o.change({...event(330),kind:'end',result:'failed'})
  a.update(view(),330)
  assert.equal(a.pose,'error')
  assert.equal(view().phase,undefined)
})

test('A held reading pose does not keep a finished search active or hide a request',()=>{
  const {o,event,view}=setup()
  const a=new Actor(view(),undefined,floor().lift)
  o.change({...event(0),kind:'call',key:'search',name:'grep'})
  a.update(view(),0)
  assert.equal(a.pose,'read')
  o.change({...event(50),kind:'done',key:'search'})
  o.change({...event(100),kind:'call',key:'cmd',name:'shell'})
  a.update(view(),100)
  assert.deepEqual([a.employee.tool,a.pose],['shell','read'])
  o.change({...event(130),kind:'done',key:'cmd'})
  a.update(view(),130)
  assert.deepEqual([a.status,a.employee.active,a.employee.tool],['work',false,undefined])
  a.update(view(),249)
  assert.equal(a.pose,'read')
  a.update(view(),250)
  assert.equal(a.pose,'type')
  o.change({...event(400),kind:'ask',key:'permission'})
  a.update(view(),400)
  assert.equal(a.pose,'wait')
  o.change({...event(450),kind:'answer',key:'permission'})
  a.update(view(),450)
  assert.equal(a.pose,'think')
})

test('A batched search animates for the remaining hold without becoming active again',()=>{
  const {o,event,view}=setup()
  const a=new Actor(view(),undefined,floor().lift)
  a.update(view(),0)
  o.change({...event(1010),kind:'call',key:'a',name:'grep'})
  o.change({...event(1020),kind:'done',key:'a'})
  a.update(view(),500,1040)
  assert.deepEqual([a.pose,a.employee.active],['read',false])
  a.update(view(),1000,1540)
  a.update(view(),1180)
  assert.equal(a.pose,'think')
  o.change({...event(1600),kind:'call',key:'b',name:'read'})
  o.change({...event(1610),kind:'done',key:'b'})
  a.update(view(),2500,3040)
  assert.equal(a.pose,'think')
})

test('Ten calls per second hold the work pose before switching to thinking',()=>{
  const {o,event,view}=setup()
  const a=new Actor(view(),undefined,floor().lift)
  for(let i=0;i<10;i++){
    const t=i*100
    o.change({...event(t),kind:'call',name:i?'Bash':'Read',key:String(i)})
    a.update(view(),t)
    o.change({...event(t+30),kind:'done',key:String(i)})
    a.update(view(),t+30)
    assert.equal(a.pose,t<timing.hold?'read':'type')
  }
  a.update(view(),930+699)
  assert.equal(a.pose,'type')
  a.update(view(),930+700)
  assert.equal(a.pose,'think')
  for(let t=5000;t<8000;t++)o.change({...event(t),kind:'retry'})
  assert.equal(view().history.length,50)
  assert.equal(o.seen.size,2048)
})

test('Seats are unique and routes work in both directions',()=>{
    const m=floor()
    for(let x=1;x<26;x++) {
      assert.equal(m.isWall(x,13),x<=5||x>=21)
      if(x>=5)assert.equal(m.isWall(x,17),x>=21)
      if(x>=5&&x<21)assert.equal(route(m,at(x,16),at(x,18)).length,2)
      if(x>=6&&x<21)assert.equal(route(m,at(x,12),at(x,14)).length,2)
    }
    assert.equal(new Set(m.seats.map(key)).size,17)
    const desks=m.objects.filter(o=>o.type==='desk')
    assert.deepEqual([desks.filter(o=>o.x<26&&o.y<13).length,desks.filter(o=>o.y>17).length,
      desks.filter(o=>o.x>46).length],[6,6,4])
    assert.equal(m.chairs.size,m.seats.length-1)
    for(const seat of m.seats.slice(1)) {
      assert.ok(m.chairs.has(key(seat)))
      assert.ok(!m.evaFree(seat))
      const path=route(m,at(seat.x,seat.y-1),at(seat.x,seat.y+1))
      assert.ok(path.length>2 && path.every(p=>!m.chairs.has(key(p))))
    }
    assert.equal(m.lounge.size,20)
    const zones=[...m.lounge.values()].map(s=>s.kind)
    assert.deepEqual(zones.sort(),'chair chair chat chat chat coffee coffee coffee game game sofa sofa sofa sofa table table table table table table'.split(' '))
    const [left,right]=[...m.lounge.values()].filter(p=>p.kind==='game')
    assert.ok(m.game.h>m.game.w && left.x*32<m.game.x && right.x*32>=m.game.x+m.game.w-8)
    assert.equal(left.y,right.y)
    assert.ok(!left.left&&right.left)
    for(const goal of [...m.seats,...m.lounge.values()]){
      for(const [from,to] of [[m.lift,goal],[goal,m.lift]]){
        let prev=from
        for(const p of route(m,from,to)){
          assert.ok(m.free(p))
          assert.ok(!m.chairs.has(key(p))||key(p)===key(to))
          assert.equal(distance(p,prev),1)
          prev=p
        }
        assert.equal(key(prev),key(to))
        assert.deepEqual(route(m,from,to,new Set([key(to)])),[])
      }
    }
})

test('The server room is closed with a two-cell aisle between the glass and furniture',()=>{
    const m=floor()
    for(let y=17;y<30;y++) {
      for(let x=0;x<5;x++) {
        assert.ok(!m.free(at(x,y)))
        assert.ok(!m.evaFree(at(x,y)))
      }
      if(y<29)for(const x of [5,6])assert.ok(m.free(at(x,y))&&!m.chairs.has(key(at(x,y))))
    }
    for(const {type,bounds} of m.objects) {
      if(type==='desk'&&bounds.y>=m.serverRoom.y)assert.ok(bounds.x>=m.serverRoom.w+2*tileSize)
    }
})

test('Only the assigned desk chair is occupied and standing reverses the sitting animation',()=>{
  const sim=new Movement(floor(),false,true)
  const people=full.slice(0,2)
  sim.sync(people,0)
  const actor=sim.actors[1]
  assert.ok(!actor.atDesk())
  let t=0
  while(!actor.atDesk() && t<20000)sim.tick(t+=40,40)
  assert.ok(actor.atDesk())
  assert.equal(actor.transition(t),0)
  assert.equal(actor.transition(t+timing.seat-1),8)
  assert.equal(actor.transition(t+timing.seat),undefined)
  t+=timing.seat
  sim.sync([people[0],{...people[1],status:'rest',active:false}],t)
  sim.tick(t+=timing.coffee,40)
  assert.equal(actor.transition(t),8)
  assert.equal(actor.transition(t+timing.seat-1),0)
  sim.tick(t+=timing.seat,40)
  assert.ok(!actor.atDesk())
  assert.equal(actor.transition(t),undefined)
  sim.sync(people,t)
  while(!actor.atDesk() && t<80000)sim.tick(t+=40,40)
  assert.ok(actor.atDesk())
})

test('The elevator is recessed and the Lead office and third room open only onto the hall',()=>{
    const m=floor()
    for(let x=0;x<m.width;x++) {
      assert.ok(m.isWall(x,0))
      for(let y=1;y<=3;y++)assert.ok(!m.free(at(x,y)))
    }
    const lift=m.objects.find(o=>o.type==='lift')!.bounds
    assert.ok(lift.y>=tileSize && lift.x<m.door.x && lift.x+lift.w>m.door.x+m.door.w)
    assert.equal(lift.y+lift.h,m.door.y+m.door.h)
    for(const x of [32,46])for(let y=1;y<=12;y++)assert.ok(m.isWall(x,y))
    for(let x=42;x<=58;x++)assert.ok(m.isWall(x,17))
    for(const [x,goal] of [[37,m.seats[0]],[49,at(52,11)]] as const) {
      for(let i=0;i<5;i++)assert.ok(m.free(at(x+i,12)))
      assert.ok(route(m,m.lift,goal).some(p=>p.y===12 && p.x>=x && p.x<x+5))
    }
    for(const {x,y,w,h} of m.partitions) {
      for(let i=x;i<x+w;i+=tileSize) {
        assert.ok(m.isWall(i/tileSize,y/tileSize))
        assert.ok(!m.evaFree(at(i/tileSize,Math.floor((y+h)/tileSize))))
      }
    }
})

test('Windows line the top wall, pots sit on the floor and the kitchen entrance stays clear',()=>{
    const m=floor()
    assert.equal(new Set(m.walls.map(key)).size,m.walls.length)
    assert.equal(m.windows.length,4)
    for(const {x,y,w,h} of m.windows) {
      assert.ok(y>=tileSize && y+h<4*tileSize)
      for(let i=Math.floor(x/tileSize);i<Math.ceil((x+w)/tileSize);i++) {
        const sides=neighbors(at(i,0)).filter(n=>m.isWall(n.x,n.y))
        assert.equal(sides.length,2)
        assert.ok(sides.every(n=>n.y===0))
      }
      for(const {type,bounds:b} of m.objects)assert.ok(b.x+b.w<=x||b.x>=x+w||b.y+b.h<=y||b.y>=y+h,type)
    }
    for(const {bounds:b} of m.objects.filter(o=>o.type==='plant')) {
      for(const {x,y} of m.walls) {
        assert.ok(b.x+b.w*.75<=x*tileSize||b.x+b.w*.25>=(x+1)*tileSize||
          b.y+b.h<=y*tileSize||b.y+b.h-18>=(y+1)*tileSize+12)
      }
    }
    for(let i=37;i<42;i++)assert.ok(m.free(at(i,17)))
    assert.ok(m.free(at(35,24)))
    assert.ok(m.objects.some(o=>o.type==='foosball'))
})

test('Eva can visit each desk, face its occupant and offer a paw',t=>{
    const m=floor()
    for(let i=1;i<m.seats.length;i++) {
      const sim=new Movement(m,false)
      sim.sync([full[0],full[i]],0)
      const random=t.mock.method(Math,'random',()=>.4)
      sim.tick(2000,50)
      random.mock.restore()
      assert.equal(sim.eva.action,'greet')
      assert.ok(sim.eva.path.length&&sim.eva.path.every(m.evaFree))
      for(let ms=2050;sim.eva.path.length&&ms<30000;ms+=50)sim.tick(ms,50)
      const p=sim.eva.frame(sim.eva.since+timing.greet/2)
      const seat=sim.actors[1].pos
      if(seat.x>46)assert.deepEqual(at(p.x,p.y),at(52,seat.y))
      else assert.equal(distance(p,seat),3)
      assert.equal(p.left,p.x>seat.x)
      assert.equal(p.name,'evagreet-8')
      assert.equal(sim.eva.frame(sim.eva.since+timing.greet-1).name,'evagreet-0')
    }
})

test('Eva reaches the bed, settles on the cushion and returns to the aisle',t=>{
    const m=floor(),sim=new Movement(m,false)
    const bed=m.objects.find(o=>o.type==='evaBed')!
    assert.deepEqual([bed.bounds.w,bed.bounds.h],[72,128])
    assert.ok(m.free(at(2,4))&&m.free(at(2,9)))
    for(let i=0;i<bed.w;i++)for(let j=0;j<bed.h;j++) {
      const p=at(bed.x+i,bed.y+j)
      assert.ok(!m.free(p)&&!m.evaFree(p))
    }
    for(const x of [4,5])assert.ok(m.free(at(x,6)))
    const random=t.mock.method(Math,'random',()=>0)
    sim.tick(2000,50)
    random.mock.restore()
    assert.equal(sim.eva.action,'nap')
    assert.deepEqual(sim.eva.path.at(-1),m.bedEntry)
    assert.ok(sim.eva.path.every(m.evaFree))
    for(let ms=2050;sim.eva.path.length&&ms<=30000;ms+=50) {
      sim.tick(ms,50)
      const p=sim.eva.frame(ms)
      const x=(p.x+.5)*tileSize,y=(p.y+.93)*tileSize
      for(const {type,bounds:b} of m.objects)
        assert.ok(x+39<=b.x||x-39>=b.x+b.w||y<=b.y||y-45>=b.y+b.h,type)
    }
    assert.deepEqual(sim.eva.pos,m.bedEntry)
    const start=sim.eva.since
    for(let ms=0;ms<timing.settle;ms+=30) {
      const p=sim.eva.frame(start+ms)
      const q=sim.eva.frame(start+timing.nap-ms)
      assert.equal(p.x,q.x)
      assert.equal(p.y,q.y)
      assert.ok((p.x+.5)*tileSize+40<6*tileSize-10 || p.y===8)
    }
    const sleeping=[2000,2970].map(ms=>sim.eva.frame(start+ms))
    assert.deepEqual(sleeping.map(p=>p.name).sort(),['evaRest-0','evaRest-1'])
    for(const p of sleeping) {
      assert.equal(p.x,m.pillow.x)
      assert.equal(p.y,m.pillow.y)
      assert.equal(p.left,false)
    }
    const end=sim.eva.frame(start+timing.nap)
    assert.equal(end.x,m.bedEntry.x)
    assert.equal(end.y,m.bedEntry.y)
    sim.tick(start+timing.nap,50)
    assert.notEqual(sim.eva.action,'nap')
    assert.ok(sim.eva.path.length>0&&sim.eva.path.every(m.evaFree))
    for(const [x,y] of [[37,24],[42,24],[46,23],[42,23]])assert.ok(!m.evaFree(at(x,y)))
})

test('The bed and sleeping Eva stay by the wall when the whole team connects',t=>{
  const live=new Movement(floor(),false,true)
  const p=live.eva.frame(0)
  live.sync(full,0)
  assert.deepEqual(live.eva.frame(0),p)
  assert.ok(p.name.startsWith('evaRest-'))
  const demo=new Movement(floor(),true)
  t.mock.method(Math,'random',()=>0)
  demo.tick(2000,50)
  demo.sync(full,2000)
  assert.deepEqual(demo.eva.path.at(-1),demo.map.bedEntry)
  assert.ok(demo.eva.path.every(demo.map.evaFree))
})

test('Eva changes rooms without crossing furniture as the roster changes',()=>{
  const sim=new Movement(floor(),false,true)
  sim.sync(full.slice(0,4),0)
  const cells=new Set<number>()
  for(let t=0;t<90000;t+=50) {
    if(t===5000)sim.sync(full,t)
    sim.tick(t,50)
    const p=sim.eva.frame(t)
    assert.ok(sim.map.evaFree(sim.eva.pos)&&p.x>=0&&p.y>=0&&p.x<sim.map.width&&p.y<sim.map.height)
    assert.ok(!p.name.endsWith('--1'))
    cells.add(key(sim.eva.pos))
  }
  assert.ok(cells.size>5)
})

test('Adding teammates mid-step preserves other positions',()=>{
  const sim=new Movement(floor(),false,true)
  sim.sync(full.slice(0,13),0)
  for(let t=0;t<5000;t+=50)sim.tick(t,50)
  const positions=sim.actors.map(a=>a.point())
  sim.sync(full,5000)
  for(const [i,p] of positions.entries()) {
    const a=sim.actors[i]
    assert.equal(a.point().y,p.y)
    assert.equal(a.point().x,p.x)
    assert.ok(sim.map.free(a.pos))
  }
})

test('All 16 teammates reach their desks from the elevator without head-on collisions',()=>{
  const sim=new Movement(floor(),false,true)
  sim.sync(full,0)
  const arrivals=sim.actors.slice(1).map(a=>a.pos)
  for(const [i,p] of arrivals.entries()){
    assert.ok(sim.map.free(p))
    for(const q of arrivals.slice(i+1))assert.ok(Math.abs(p.x-q.x)>=2||Math.abs(p.y-q.y)>=3)
  }
  for(let t=0;t<32000;t+=50){
    sim.tick(t,50)
    const cells=sim.actors.flatMap(a=>a.progress?[key(a.pos),key(a.path[0])]:[key(a.pos)])
    assert.equal(new Set(cells).size,cells.length)
  }
  for(const a of sim.actors)assert.deepEqual(a.home,a.pos)
})

test('Routing prefers the open aisle to a shortcut behind monitors',()=>{
  const m=floor()
  const path=route(m,at(7,9),at(23,9))
  assert.deepEqual(path.at(-1),at(23,9))
  assert.ok(path.some(p=>p.y===8))
  assert.ok(path.slice(0,-1).every(p=>!m.narrow.has(key(p))))
})

test('Returning from a break keeps feet moving smoothly and aligns seats with their anchors',()=>{
  const sim=new Movement(floor(),false,true)
  const rest=demo('rest',300000)(0)
  sim.sync(rest.people,0,rest.updated)
  const previous=sim.actors.map(a=>a.feet())
  sim.sync(full,0)
  assert.deepEqual(sim.actors.map(a=>a.feet()),previous)
  const dt=1000/30
  for(let t=dt;t<35000;t+=dt){
    sim.tick(t,dt)
    for(const [i,a] of sim.actors.entries()){
      const p=a.feet()
      assert.ok(Math.hypot(p.x-previous[i].x,p.y-previous[i].y)<.24,`Position jump for #${i} at ${t} ms`)
      previous[i]=p
    }
  }
  for(const a of sim.actors)assert.deepEqual(a.feet(),sim.map.deskPoint(a.home!))
})

test('Seats and avatars stay with their sessions as the roster changes: 0 → 3 → 5 → 16 → 3',()=>{
  const office=new Office()
  const sim=new Movement(floor(),false,true)
  const rows=full.map(({id,parent,role})=>({id,parent,role,busy:true}))
  let now=0
  for(const size of [0,3,5,16,3]){
    const previous=sim.actors.slice()
    office.restore(rows.slice(0,size+1))
    const people=office.view()
    assert.equal(counts(people).work,size)
    sim.sync(people,now)
    assert.equal(sim.actors.length,size+1)
    assert.equal(sim.actors[0].employee.label,'Lead · Build')
    for(const [i,a] of sim.actors.entries()){
      if(previous[i])assert.equal(a,previous[i])
      assert.equal(a.employee.number,i)
    }
    for(const end=now+32000;now<end;now+=50)sim.tick(now,50)
    for(const a of sim.actors)assert.deepEqual(a.pos,a.home)
  }
  office.restore([...rows.slice(0,4),{...rows[4],id:'replacement'}])
  assert.equal(office.view().at(-1)?.number,4)
})

test('Lead joins 16 idle teammates after two minutes and everyone returns to their own desk',()=>{
  const idle=demo('rest',300000)(0)
  assert.equal(counts(idle.people).rest,16)
  for(const restored of [false,true]) {
    const sim=new Movement(floor(),false,true)
    sim.sync(idle.people,0,restored?idle.updated:0)
    const visitors=()=>sim.actors.filter(a=>sim.map.lounge.has(key(a.pos)))
    assert.equal(visitors().length,restored?17:0)
    let t=0,departed=0
    function advance(end:number) {
      for(;t<end;t+=50){
        sim.tick(t,50)
        if(!restored&&t<timing.sofa)assert.ok(sim.actors[0].atDesk())
        const cells=sim.actors.flatMap(a=>a.progress?[key(a.pos),key(a.path[0])]:[key(a.pos)])
        assert.equal(new Set(cells).size,cells.length)
        const targets=sim.actors.filter(a=>sim.map.lounge.has(key(a.target))).map(a=>key(a.target))
        assert.equal(new Set(targets).size,targets.length)
        if(!restored)assert.ok(targets.length<=departed+1)
        departed=targets.length
      }
    }
    advance(180000)
    assert.equal(visitors().length,17)
    const zones=visitors().map(a=>sim.map.lounge.get(key(a.pos))!.kind)
    assert.deepEqual(zones.sort(),'chair chair chat chat chat coffee coffee coffee game game sofa sofa sofa sofa table table table'.split(' '))
    sim.sync(full,t)
    advance(t+35000)
    for(const a of sim.actors)assert.deepEqual(a.pos,a.home)
  }
})

test('Existing and newly opened branches use the same 15-minute idle threshold',()=>{
  const idle=demo('rest',1000000)(0).people[1]
  const end=idle.end!
  const sim=new Movement(floor(),false,true)
  sim.sync([full[0],idle],0,end+899000)
  sim.tick(999,33)
  assert.ok(!sim.actors[1].exiting)
  sim.tick(1000,33)
  assert.ok(sim.actors[1].exiting)
  const restored=new Movement(floor(),false,true)
  restored.sync([full[0],idle],0,end+900000)
  assert.ok(restored.away.has(idle.id))
  // Another short run started and finished between snapshots.
  restored.sync([full[0],{...idle,end:end+901000}],1000,end+901000)
  assert.equal(restored.away.size,0)
  assert.equal(restored.actors[1].employee.id,idle.id)
})

test('All 16 leave via the elevator without blocking aisles and return with the same numbers',()=>{
  const idle=demo('rest',1000000)(0).people
  const sim=new Movement(floor(),false,true)
  sim.sync(idle,0)
  for(let t=0;t<180000;t+=50)sim.tick(t,50)
  const seats=sim.actors.map(a=>a.home)
  sim.tick(timing.leave-1,50)
  assert.ok(sim.actors.every(a=>!a.exiting))
  let t=timing.leave
  for(;t<timing.leave+60000;t+=50) {
    const before=sim.actors
    sim.tick(t,50)
    for(const a of before)if(sim.away.has(a.employee.id)){
      assert.deepEqual(a.pos,sim.map.lift)
      assert.ok(t-sim.liftAt<timing.lift)
    }
    const cells=sim.actors.flatMap(a=>a.progress?[key(a.pos),key(a.path[0])]:[key(a.pos)])
    assert.equal(new Set(cells).size,cells.length)
  }
  assert.equal(sim.away.size,16)
  assert.deepEqual(sim.actors.map(a=>a.employee.label),['Lead · Build'])
  assert.ok(sim.map.lounge.has(key(sim.actors[0].pos)))
  sim.sync(idle,t)
  assert.equal(sim.actors.length,1)
  sim.sync(full,t)
  assert.equal(sim.away.size,0)
  for(const end=t+35000;t<end;t+=50)sim.tick(t,50)
  assert.deepEqual(sim.actors.map(a=>a.pos),seats)
  assert.deepEqual(sim.actors.map(a=>a.employee.number),idle.map(a=>a.number))
})

test('Requests, failures and work interrupt departures and bring absent teammates back',()=>{
  const idle=demo('rest',1000000)(0).people[1]
  for(const status of ['work','wait','error'] as const) {
    for(const restored of [false,true]) {
      const sim=new Movement(floor(),false,true)
      let t=0
      sim.sync([full[0],idle],t,restored?idle.end!+timing.leave:0)
      if(restored)assert.ok(sim.away.has(idle.id))
      else {
        t=timing.leave
        while(t<timing.leave+30000&&sim.actors[1].boardedAt===undefined)sim.tick(t+=50,50)
        assert.deepEqual(sim.actors[1].pos,sim.map.lift)
      }
      sim.sync([full[0],{...idle,status}],t)
      assert.equal(sim.away.size,0)
      assert.equal(sim.actors[1].status,status)
      for(const end=t+30000;t<end;t+=50)sim.tick(t,50)
      assert.ok(sim.actors.every(a=>a.atDesk()))
      assert.equal(sim.actors.length,2)
    }
  }
})

test('Foosball pairs the longest idle players, preserves sides on substitution and stops without a partner',()=>{
  const idle=demo('rest',start)(0).people
  idle[0]=full[0]
    const sim=new Movement(floor(),false,true)
    const sides=()=>sim.map.gameSeats.map(s=>sim.actors.find(a=>a.status==='rest'&&key(a.target)===key(s))?.employee.number)
    const team=[idle[0],idle[3],idle[2],idle[1]]
    sim.sync(team,0,start)
    assert.deepEqual(sides(),[3,2])
    sim.sync([idle[0],full[3],idle[2],idle[1]],10)
    assert.deepEqual(sides(),[1,2])
    for(let t=10;t<30000;t+=50)sim.tick(t,50)
    for(const a of sim.actors)assert.equal(key(a.pos),key(a.target))
    sim.sync([idle[0],full[3],idle[2]],30000)
    assert.deepEqual(sides(),[undefined,undefined])
    assert.equal(sim.map.lounge.get(key(sim.actors[2].target))?.kind,'coffee')
    for(let t=30000;t<60000;t+=50)sim.tick(t,50)
    assert.equal(sim.map.lounge.get(key(sim.actors[2].pos))?.kind,'sofa')
    const fresh=new Movement(floor(),false,true)
    fresh.sync(team,0)
    for(let t=0;t<timing.game;t+=50) {
      fresh.tick(t,50)
      assert.ok(fresh.actors.every(a=>fresh.map.lounge.get(key(a.target))?.kind!=='game'))
    }
    for(let t=timing.game;t<timing.game+30000;t+=50)fresh.tick(t,50)
    assert.deepEqual(fresh.map.gameSeats.map(s=>fresh.actors.find(a=>key(a.pos)===key(s))?.employee.number),[1,2])
})

test('Short runs finish before arrival and a permission request interrupts a walk',()=>{
  const {o,event}=setup()
  const sim=new Movement(floor(),false,true)
  sim.sync(o.view(),0)
  const dt=1000/30
  for(let i=1;i<=8;i++)sim.tick(i*dt,dt)
  const a=sim.actors[1]
  const before=a.point(),next=a.path[0]
  assert.ok(a.progress>.88 && a.path.length>1)
  o.change({...event(270),kind:'end',result:'succeeded'})
  sim.sync(o.view(),270)
  assert.equal(a.status,'rest')
  assert.deepEqual(a.point(),before)
  assert.deepEqual(a.path,[next])
  assert.equal(a.employee.history[0].text,'result.succeeded')
  sim.tick(320,50)
  assert.equal(a.path.length,0)
  assert.deepEqual(a.point(),next)
  sim.tick(270+timing.coffee,50)
  assert.equal(a.target,sim.map.coffee)
  sim.tick(270+timing.sofa,50)
  assert.equal(a.target,sim.map.sofa)
  const walking=a.point()
  o.change({...event(130000),kind:'ask',key:'permission'})
  sim.sync(o.view(),130000)
  assert.equal(a.pose,'wait')
  assert.deepEqual(a.point(),walking)
  for(let t=130000;t<155000;t+=50)sim.tick(t,50)
  assert.ok(a.atDesk())
  assert.equal(a.pose,'wait')
})
