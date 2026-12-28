import { at, distance, key, neighbors, route, type Floor, type Point } from './map.ts'
import { toolKind, type Employee, type Status } from '../shared.ts'
import { defaults } from './preferences.ts'

export const timing = { hold:250, think:700, coffee:30000, game:60000, sofa:120000, departure:6500, result:1500, step:300,
  seat:440, lift:1800, leave:15*60_000, boarding:550, trot:350, sniff:2300, wag:1900, greet:2100, nap:10500, settle:1120 }
export type Pose = 'read'|'type'|'think'|'wait'|'error'|'idle'|'walk'|'stand'|'ask'|'folder'|'coffee'|'sofa'
export class Actor {
  employee:Employee
  home?:Point
  pos:Point
  target:Point
  path:Point[]=[]
  progress=0
  waited=0
  status:Status='unknown'
  idleAt=0
  exiting=false
  boardedAt?:number
  lastTool=-Infinity
  lastPose=-Infinity
  private workPose:Pose='think'
  pose:Pose='idle'
  resultUntil=0
  patrol=0
  left=false
  satAt=-Infinity
  stoodAt=-Infinity
  private offset=at(0,0)
  constructor(person:Employee,home:Point|undefined,pos:Point) {
    this.employee=person
    this.home=home
    this.pos=this.target=pos
  }
  update(person:Employee,now:number,updated?:number) {
    const changed = this.status!==person.status || person.status==='rest' && person.end!==this.employee.end ||
      person.status==='work' && person.start!==this.employee.start
    if (changed) {
      this.exiting=false
      this.boardedAt=undefined
      this.resultUntil=this.status!=='unknown' && person.result && person.status==='rest'?now+timing.result:0
      if(person.status==='rest')this.idleAt=now
      this.aim(this.progress ? this.path[0] : this.pos)
      this.lastPose=this.lastTool=-Infinity
    } else if(this.employee.active&&!person.active)this.lastTool=now
    // A short call can start and finish in the same 32 ms publication.
    const recent=person.history[0]
    let tool=person.tool
    if(updated!==undefined&&!changed&&!person.active&&!person.phase&&
      (recent?.step==='completed'||recent?.step==='error')&&recent.at!==this.employee.history[0]?.at&&
      recent.at<=updated&&updated-recent.at<timing.think) {
      tool=recent.text
      this.lastTool=now-(updated-recent.at)
    }
    this.employee=person
    this.status=person.status
    if(this.status!=='work') this.pose=this.status==='wait'||this.status==='error'?this.status:'idle'
    else {
      if(tool) {
        const kind=toolKind(tool)
        this.workPose=kind==='read'||kind==='search'||kind==='web'?'read':'type'
      } else if(person.phase==='writing')this.workPose='type'
      else if(person.phase||now-this.lastTool>=timing.think)this.workPose='think'
      if(this.workPose!==this.pose && now-this.lastPose>=timing.hold) {
        this.pose=this.workPose
        this.lastPose=now
      }
    }
  }
  aim(p:Point) {
    if (key(this.target)===key(p)) return
    this.target=p
    // Keep the reservation until the actor reaches the next cell's center.
    this.path.length=this.progress ? 1 : 0
    this.waited=0
  }
  atDesk() {
    return !!this.home && !this.path.length && !distance(this.pos,this.home)
  }
  transition(now:number) {
    if(!this.atDesk()||!this.employee.number||this.status==='wait'||this.status==='error')return
    if(now-this.stoodAt<timing.seat)return 8-Math.floor((now-this.stoodAt)*9/timing.seat)
    if(now-this.satAt<timing.seat)return Math.floor((now-this.satAt)*9/timing.seat)
  }
  point() {
    const next=this.path[0]??this.pos
    return at(this.pos.x+(next.x-this.pos.x)*this.progress,this.pos.y+(next.y-this.pos.y)*this.progress)
  }
  // Ease out the seating offset on task changes without moving the A* grid position.
  align(map:Floor,dt:number) {
    const p=this.point()
    const spot=this.status==='rest'?map.lounge.get(key(this.target)):undefined
    const seat=spot??this.home
    const anchor=spot?.anchor??(this.home&&map.deskPoint(this.home))
    const weight=seat?Math.max(0,1-distance(p,seat)):0
    const limit=dt/400
    for(const axis of ['x','y'] as const) {
      const desired=seat&&anchor?(anchor[axis]-seat[axis]-(axis==='x'?.5:.94))*weight:0
      this.offset[axis]+=Math.min(limit,Math.max(-limit,desired-this.offset[axis]))
    }
  }
  feet() {
    const p=this.point()
    return at(p.x+.5+this.offset.x,p.y+.94+this.offset.y)
  }
}

// Hold the mug, lift it, take a sip and lower it.
export function sipFrame(ms:number) {
  const t=ms%4800
  return Math.max(0,Math.min(5,Math.floor((t-1800)/130),Math.floor((3900-t)/130)))
}

// Eva avoids occupied cells without reserving the aisle herself.
class Eva {
  pos:Point
  pillow:Point
  path:Point[]=[]
  progress=0
  action:'sniff'|'wag'|'greet'|'nap'='wag'
  facingLeft=false
  since=0
  left=false
  constructor(map:Floor,live:boolean) {
    this.pillow=map.pillow
    this.pos=live?map.bedEntry:at(36,15)
    if(live) {
      this.action='nap'
      this.since=-timing.settle
    }
  }
  tick(m:Floor,actors:Actor[],occupied:Set<number>,now:number,dt:number) {
    if(!this.path.length) {
      if(now-this.since<timing[this.action])return
      const friend=actors.filter(a=>!a.path.length&&a.home&&!distance(a.pos,a.home)&&a.employee.parent)
      const visit=friend[Math.floor(Math.random()*friend.length)]
      const choice=Math.random()
      this.action=choice<.22&&this.action!=='nap'?'nap':visit&&choice<.65?'greet':choice<.8?'wag':'sniff'
      // The chair and desk cover the nearest cells.
      const goals=this.action==='nap'?[m.bedEntry]:
        this.action==='greet'?visit.pos.x>46?[at(52,visit.pos.y)]:
          [at(visit.pos.x-1,visit.pos.y+2),at(visit.pos.x+1,visit.pos.y+2),at(visit.pos.x-3,visit.pos.y)]:
        [at(22,16),at(30,6),at(44,21),at(14,13),at(38,6)]
      const index=Math.floor(Math.random()*goals.length)
      for(let i=0;i<goals.length&&!this.path.length;i++)
        this.path=route({free:m.evaFree},this.pos,goals[(index+i)%goals.length],occupied)
      this.since=now
      if(this.action==='greet')this.facingLeft=(this.path.at(-1)??this.pos).x>visit.pos.x
      if(!this.path.length) {
        if(!goals.some(p=>!distance(p,this.pos)))this.action='sniff'
        if(this.action==='greet')this.left=this.facingLeft
        return
      }
    }
    const next=this.path[0]
    if(!this.progress&&occupied.has(key(next))) {
      this.path=[]
      this.action='sniff'
      this.since=now
      return
    }
    if(next.x!==this.pos.x)this.left=next.x<this.pos.x
    this.progress+=dt/timing.trot
    if(this.progress>=1) {
      this.pos=this.path.shift()!
      if(!this.path.length&&this.action==='greet')this.left=this.facingLeft
      this.progress=0
      this.since=now
    }
  }
  frame(now:number) {
    const next=this.path[0]??this.pos
    const dx=next.x-this.pos.x,dy=next.y-this.pos.y
    const t=now-this.since
    const pose=this.path.length?dy>0?'south':dy<0?'north':'':this.action
    const edge=Math.max(0,Math.min(t,timing[this.action]-t))
    if(pose==='nap') {
      // The path ends at the rim. Reverse the final hop to leave the bed.
      const u=Math.min(1,edge/timing.settle)
      const x=this.pos.x+(this.pillow.x-this.pos.x)*u
      // Turn toward the bed only after clearing the nearest chair.
      const turn=Math.max(0,(u-.36)/.64)
      const y=this.pos.y+(this.pillow.y-this.pos.y)*turn-.46*Math.sin(Math.PI*turn)
      const name=u===1?`evaRest-${Math.floor(t/970)%2}`:
        u>.8?`evasouth-${Math.floor(edge/85)%8}`:`eva-${Math.floor(edge/85)%8}`
      return {x,y,left:u<=.8&&t<timing.settle,name}
    }
    const f=this.path.length?Math.floor(now/85)%8:
      pose==='wag'?Math.floor(t/110)%8:
      pose==='greet'?Math.min(8,Math.floor(edge/110)):
      edge<770?Math.floor(edge/110):7+Math.floor(t/170)%2
    return {x:this.pos.x+dx*this.progress,y:this.pos.y+dy*this.progress,left:!dy&&this.left,name:`eva${pose}-${f}`}
  }
}

const longestIdle=(a:Actor,b:Actor)=>a.idleAt-b.idleAt||a.employee.number-b.employee.number

export class Movement {
  settings=defaults
  map:Floor
  actors: Actor[]=[]
  away=new Set<string>()
  day:boolean
  live:boolean
  eva:Eva
  liftAt=-Infinity
  nextBreak=0
  nextExit=0
  constructor(map:Floor,day:boolean,live=false) {
    this.map=map; this.day=day; this.live=live
    this.eva=new Eva(map,live)
  }
  sync(people:Employee[],now:number,updated=0) {
    const m=this.map
    const first=this.live&&!this.actors.length
    const taken = new Set(this.actors.flatMap(a=>a.path.length?[key(a.pos),key(a.path[0])]:[key(a.pos)]))
    const away=new Set<string>()
    const present:Actor[]=[]
    for(const person of people) {
      let actor=this.actors.find(a=>a.employee.id===person.id)
      const age=this.live&&person.status==='rest'&&person.end!==undefined?Math.max(0,updated-person.end):0
      if(!actor) {
        if(person.parent&&person.status==='rest'&&(age>=this.settings.leave*60000||this.away.has(person.id)&&
          (!updated||person.end===undefined))) {
          away.add(person.id)
          continue
        }
        const n=person.number
        const home=m.seats[n===7?8:n===8?7:n]
        let pos=home
        if(this.day && n>=13 && n<=15) pos=n===13?at(29,15):n===14?m.sofa:m.coffee
        if(this.live && n && (!home || person.status==='work' || !first || taken.has(key(home)))) {
          this.liftAt=now
          pos=m.arrivals.find(p=>!taken.has(key(p)))??home
        }
        actor=new Actor(person,home,pos??at(m.lift.x,5))
        taken.add(key(actor.pos))
      }
      actor.update(person,now,this.live?updated:undefined)
      if(age)actor.idleAt=Math.min(actor.idleAt,now-age)
      present.push(actor)
    }
    const previous=this.actors
    this.actors=present
    if(away.size!==this.away.size||[...away].some(id=>!this.away.has(id)))this.away=away
    if(first)this.breaks(now,taken,true)
    else if(this.live)this.matchPlayers(now,false)
    for(const a of present)if(!previous.includes(a))a.align(m,Infinity)
  }
  matchPlayers(now:number,initial:boolean) {
    const m=this.map
    const players=m.gameSeats.map(spot=>this.actors.find(a=>a.status==='rest'&&key(a.target)===key(spot)))
    if(players[0]&&players[1])return
    const candidates=this.actors.filter(a=>a.employee.parent&&a.home&&a.status==='rest'&&!a.exiting&&
      now-a.idleAt>=Math.max(timing.game,this.settings.coffee*1000)&&!players.includes(a)&&(initial||m.lounge.has(key(a.target))))
    const single=players[0]??players[1]
    if(candidates.length<(single?1:2)) {
      if(single) {
        const free=[...m.lounge.values()].find(s=>s.kind!=='game'&&s.kind!=='sofa'&&
          !this.actors.some(a=>key(a.target)===key(s)))
        single.aim(free??single.home!)
      }
      return
    }
    candidates.sort(longestIdle)
    // Reserve both sides together. A replacement keeps the other player on the same side.
    for(const [i,spot] of m.gameSeats.entries()) {
      if(players[i])continue
      const a=candidates.shift()!
      a.aim(spot)
      if(initial)a.pos=spot
    }
  }
  // Reserve the seat when the trip starts and release it on a status change.
  breaks(now:number,occupied:Set<number>,initial=false) {
    if(now<this.nextBreak)return
    const m=this.map
    const coffee=this.settings.coffee*1000,sofa=this.settings.sofa*60000
    this.matchPlayers(now,initial)
    const waiting:Actor[]=[]
    const taken=new Set(occupied)
    for(const a of this.actors) {
      if(!a.home||a.exiting||a.status!=='rest'||now<a.resultUntil)continue
      const current=m.lounge.get(key(a.target))
      if(!a.employee.parent&&!this.settings.leadRest){a.aim(a.home);continue}
      if(!current)a.aim(a.home)
      else taken.add(key(current))
      if(!current&&now-a.idleAt>=(a.employee.parent?coffee:sofa))waiting.push(a)
    }
    waiting.sort(longestIdle)
    for(const a of waiting) {
      const age=now-a.idleAt
      let index=0
      for(const spot of m.lounge.values()) {
        const delay=spot.kind==='sofa'?sofa:coffee+index*timing.departure
        index++
        if(spot.kind==='game'||age<delay||taken.has(key(spot)))continue
        a.aim(spot)
        if(!initial) {
          this.nextBreak=now+timing.departure*(.8+.2*(a.employee.number%3))
          return
        }
        a.pos=spot
        taken.add(key(spot))
        break
      }
    }
    if(!waiting.length&&!taken.has(key(m.sofa))) {
      const visitor=this.actors.find(a=>a.status==='rest'&&now-a.idleAt>=sofa&&
        m.lounge.get(key(a.target))?.kind==='coffee')
      if(visitor)visitor.aim(m.sofa)
    }
  }
  exits(now:number) {
    const lift=this.map.lift
    if(now>=this.nextExit) {
      const next=this.actors.filter(a=>a.employee.parent&&a.status==='rest'&&!a.exiting&&
        now-a.idleAt>=this.settings.leave*60000).sort(longestIdle)[0]
      if(next) {
        next.exiting=true
        next.aim(lift)
        this.nextExit=now+timing.lift
        this.matchPlayers(now,false)
      }
    }
    for(const a of this.actors) {
      if(!a.exiting||a.progress||distance(a.pos,lift))continue
      if(a.boardedAt===undefined)this.liftAt=a.boardedAt=now
      if(now-a.boardedAt<timing.boarding)continue
      this.away=new Set(this.away).add(a.employee.id)
      this.actors=this.actors.filter(other=>other!==a)
      break
    }
  }
  tick(now:number,dt:number) {
    const m=this.map
    if(this.live)this.exits(now)
    const held=new Set<number>()
    const occupied=new Set<number>()
    const leaving=new Set<number>()
    for(const a of this.actors) {
      occupied.add(key(a.pos))
      if(a.path[0] && a.progress>0) {
        leaving.add(key(a.pos))
        occupied.add(key(a.path[0]))
      }
    }
    if(this.live)this.breaks(now,occupied)
    if(this.settings.eva&&this.settings.animations)this.eva.tick(m,this.actors,occupied,now,dt)
    for(const a of this.actors) {
      a.update(a.employee,now)
      const n=a.employee.number
      if(this.day && n===13) {
        const tour=[at(30,15),at(39,15),at(39,12),at(39,14),at(21,14),at(21,15)]
        if(now>3000) {
          if(!distance(a.pos,tour[a.patrol])) a.patrol=(a.patrol+1)%tour.length
          a.aim(tour[a.patrol])
        }
      } else if(a.home && (a.status==='work'||a.status==='wait'||a.status==='error')) a.aim(a.home)
      held.add(key(a.target))
    }
    const queue=this.actors.slice().sort((a,b)=>b.waited-a.waited||a.employee.number-b.employee.number)
    let searches=4
    for(const a of queue) {
      if(!a.progress&&!distance(a.pos,a.target)) {
        if(a.stoodAt!==-Infinity&&a.atDesk()) {
          a.satAt=now-Math.max(0,timing.seat-(now-a.stoodAt))
          a.stoodAt=-Infinity
        }
        continue
      }
      if(!a.progress&&a.home&&!distance(a.pos,a.home)) {
        if(a.stoodAt===-Infinity)a.stoodAt=now-Math.max(0,timing.seat-(now-a.satAt))
        if(now-a.stoodAt<timing.seat)continue
      }
      const peek=a.path[0]
      // Avoid mirroring an oncoming teammate who is already stepping aside.
      if(!a.progress&&peek&&leaving.has(key(peek)))continue
      if(!a.progress && (!peek||occupied.has(key(peek)))) {
        if(searches<=0 || a.waited>0 && a.waited<220) { a.waited+=dt; continue }
        searches--
        a.path=route(m,a.pos,a.target,occupied)
        if(!a.path.length) {
          if(a.waited>=220 && peek && occupied.has(key(peek))) {
            const free=neighbors(a.pos).find(p=>m.free(p)&&!m.chairs.has(key(p))&&!occupied.has(key(p))&&!held.has(key(p)))
            if(free) a.path=[free]
          }
          a.waited=a.path.length?0:1
          if(!a.path.length) continue
        }
      }
      const next=a.path[0]
      a.stoodAt=-Infinity
      leaving.add(key(a.pos))
      occupied.add(key(next))
      a.waited=0
      if(next.x!==a.pos.x) a.left=next.x<a.pos.x
      a.progress+=dt/timing.step
      if(a.progress>=1) {
        a.pos=a.path.shift()!
        a.progress=0
        if(a.home&&!distance(a.pos,a.home))a.satAt=now
      }
    }
    for(const a of this.actors)a.align(m,dt)
  }
}
