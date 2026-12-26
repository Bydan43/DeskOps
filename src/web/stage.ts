import { Application, Sprite, Texture } from 'pixi.js'
import { background, loadArt, monitorLight, person, serverPanel, wallClock } from './art.ts'
import { floor, key, tileSize, type LoungeSpot } from './map.ts'
import { Movement, sipFrame, timing, type Pose } from './simulation.ts'
import type { Context, Snapshot, Status } from '../shared.ts'
import { elapsed as duration, longCall, type Light } from './time.ts'
import type { Preferences } from './preferences.ts'
import {level,waitTime} from './monitor.ts'
import { skin } from './desktop.ts'
import { t } from './i18n/index.ts'

export type Display = { snapshot:Snapshot; selected?:string; filter?:Status; fps:number; day:boolean; live:boolean;
  now:number; minute:number; light:Light; settings:Preferences; contexts:Map<string,Context|null> }

export async function createStage(host:HTMLElement, select:(id:string)=>void, onAway:(ids:Set<string>)=>void) {
  const art=await loadArt()
  const {manifest}=art
  const app=new Application()
  await app.init({preference:['webgl','canvas'],autoStart:false,antialias:false,resolution:1,
    roundPixels:true,background:'#191827',powerPreference:'low-power',sharedTicker:false})
  const canvas=app.canvas
  host.append(canvas)
  const textures=new Map<string,Texture>()
  function texture(name:string,draw:()=>HTMLCanvasElement) {
    let t=textures.get(name)
    if(!t) {
      t=Texture.from(draw())
      t.source.scaleMode='nearest'
      textures.set(name,t)
    }
    return t
  }
  const ground=new Sprite(), eva=new Sprite()
  const stations=new Map<number,{chair:Sprite;glow:Sprite}>()
  const occupied=new Map<number,Status>()
  const glowTexture=texture('monitor',monitorLight)
  const furniture:{sprite:Sprite;depth:number}[]=[]
  const actors=new Map<string,{sprite:Sprite;button:HTMLButtonElement;tag:HTMLElement;layout?:string;spot?:LoungeSpot;link?:SVGPathElement}>()
  const lines=host.querySelector<SVGSVGElement>('svg.links')!
  app.stage.sortableChildren=true
  ground.zIndex=-1
  app.stage.addChild(ground,eva)
  function detail(color:number) {
    const sprite=new Sprite(Texture.WHITE)
    sprite.tint=color
    app.stage.addChild(sprite)
    return sprite
  }
  const door=detail(0x261d30), light=detail(0xffdb94)
  const clock=wallClock()
  const dial=app.stage.addChild(new Sprite(texture('clock',()=>clock.image)))
  const panel=serverPanel()
  const leds=app.stage.addChild(new Sprite(texture('serverPanel',()=>panel.image)))
  const steam=Array.from({length:3},()=>detail(0xfff0db))
  const ball=detail(0xfff6cf)
  let state:Display
  let sim:Movement
  let away:Set<string>
  let elapsed=0,zoom=1,panX=0,panY=0,scale=1,ox=0,oy=0
  let width=0,height=0,frames=0,unspent=0
  function fit() {
    if(!sim)return
    const m=sim.map
    scale=Math.min(width/m.width,height/m.height)*zoom
    const dx=Math.max(0,(m.width*scale-width)/2),dy=Math.max(0,(m.height*scale-height)/2)
    panX=Math.max(-dx,Math.min(panX,dx));panY=Math.max(-dy,Math.min(panY,dy))
    ox=Math.round((width-m.width*scale)/2+panX)
    oy=Math.round((height-m.height*scale)/2+panY)
    ground.position.set(ox,oy)
    ground.setSize(Math.round(m.width*scale),Math.round(m.height*scale))
    dial.position.set(ox+56.09*scale,oy+1.55*scale)
    dial.setSize(1.75*scale,1.75*scale)
    const room=m.serverRoom
    leds.position.set(ox+room.x*ground.scale.x,oy+room.y*ground.scale.y)
    leds.setSize(room.w*ground.scale.x,room.h*ground.scale.y)
    for(const {sprite,depth} of furniture) {
      const {x,y,width,height}=sprite.texture.frame
      sprite.position.set(ox+x*ground.scale.x,oy+y*ground.scale.y)
      sprite.setSize(width*ground.scale.x,height*ground.scale.y)
      sprite.zIndex=oy+depth*ground.scale.y
    }
    for(const seat of m.seats.slice(1)) {
      const {chair,glow}=stations.get(key(seat))!
      const seatPoint=m.deskPoint(seat)
      place(chair,art.get('chair'),ox+seatPoint.x*scale,oy+seatPoint.y*scale)
      glow.position.set(ox+(seatPoint.x+1.08)*scale,oy+(seat.y-.38)*scale)
      glow.setSize(scale*5.5,scale*5.5)
      glow.alpha=state.light==='night'?.9:state.light==='evening'?.5:.23
    }
  }
  function focus() {
    const p=sim?.actors.find(a=>a.employee.id===state.selected)?.point()
    if(!p||zoom===1)return
    panX=(sim.map.width/2-p.x-1)*scale;panY=(sim.map.height/2-p.y+.25)*scale
    fit()
  }
  function magnify(step:number,x?:number,y?:number) {
    const old=zoom
    zoom=step?Math.max(1,Math.min(3,zoom+step)):1
    if(x!==undefined&&y!==undefined) {
      panX+=(x-width/2-panX)*(1-zoom/old);panY+=(y-height/2-panY)*(1-zoom/old)
    }
    fit()
    if(x===undefined)focus()
  }
  const resize=new ResizeObserver(()=>{
    width=host.clientWidth;height=host.clientHeight
    if(width&&height)app.renderer.resize(width,height)
    fit()
    if(sim&&width&&height&&!document.hidden) {
      draw(0)
      app.render()
    }
  })
  resize.observe(host)
  canvas.onwheel=e=>{e.preventDefault();magnify(e.deltaY<0?.25:-.25,e.offsetX,e.offsetY)}
  canvas.onpointerdown=e=>canvas.setPointerCapture(e.pointerId)
  canvas.onpointermove=e=>{
    if(canvas.hasPointerCapture(e.pointerId)) {panX+=e.movementX;panY+=e.movementY;fit()}
  }
  function presence() {
    if(away===sim.away)return
    away=sim.away
    for(const id of away) {
      const item=actors.get(id)
      if(item) {
        item.sprite.destroy()
        item.button.remove();item.link?.remove()
        actors.delete(id)
      }
    }
    onAway(away)
  }
  function update(display:Display) {
    const previous=state
    state=display
    const list=state.snapshot.people
    if(clock.draw(display.minute))dial.texture.source.update()
    if(previous?.snapshot.people[0]?.id!==list[0]?.id&&sim)sim=new Movement(sim.map,state.day,state.live)
    if(!sim) {
      const m=floor()
      sim=new Movement(m,state.day,state.live)
      for(const id of m.chairs) {
        const glow=app.stage.addChild(new Sprite(glowTexture))
        glow.anchor.set(.5)
        glow.blendMode='add'
        stations.set(id,{chair:app.stage.addChild(new Sprite()),glow})
      }
    }
    if(previous?.light!==display.light) {
      for(const {sprite} of furniture)sprite.destroy({texture:true})
      furniture.length=0
      for(const key of ['floor','front']) {
        textures.get(key)?.destroy(true)
        textures.delete(key)
      }
      const scene=background(sim.map,art,display.light)
      ground.texture=texture('floor',()=>scene.floor)
      const {source}=texture('front',()=>scene.front)
      for(const {frame,depth} of scene.layers) {
        const sprite=app.stage.addChild(new Sprite(new Texture({source,frame})))
        furniture.push({sprite,depth})
      }
      fit()
    }
    const connected=state.snapshot.connection==='connected'||state.snapshot.connection==='demo'
    const prefs=state.settings
    sim.settings=prefs
    eva.visible=prefs.eva
    if(previous?.settings.zoom!==prefs.zoom){zoom=prefs.zoom;panX=panY=0;fit();focus()}
    if(previous?.snapshot!==display.snapshot||previous.settings.leave!==prefs.leave) {
      sim.sync(list,elapsed,connected?Math.max(state.snapshot.updated,state.now):state.snapshot.updated)
      presence()
    }
    // Rendering pauses in a hidden tab, but confirmed idle time keeps accumulating.
    if(connected&&sim.live)for(const a of sim.actors) {
      if(a.status==='rest'&&a.employee.end!==undefined)
        a.idleAt=Math.min(a.idleAt,elapsed-(state.now-a.employee.end))
    }
    for(const [id,item] of actors) if(!list.some(p=>p.id===id)) {
      item.sprite.destroy();item.button.remove();item.link?.remove();actors.delete(id)
    }
    const selected=list.find(p=>p.id===display.selected)
    const links=connected&&prefs.links&&!!selected&&!away.has(selected.id)
    for(const p of list) {
      if(away.has(p.id))continue
      if(!actors.has(p.id)) {
        const sprite=new Sprite()
        app.stage.addChild(sprite)
        const button=document.createElement('button')
        button.className='agent'
        const tag=document.createElement('span')
        button.append(tag)
        button.onclick=()=>select(p.id)
        host.append(button)
        actors.set(p.id,{sprite,button,tag})
      }
      const item=actors.get(p.id)!
      const {sprite,button,tag}=item
      const slow=connected&&!!longCall(p,state.now,prefs.slow)
      if(tag.hasAttribute('data-slow')!==slow)tag.toggleAttribute('data-slow',slow)
      const wait=connected&&waitTime(p,state.now,prefs)
      const compact=prefs.compact&&p.number
      const name=p.number&&(!p.role||compact)?`${p.role.slice(0,6)||t('agent')} #${p.number}`:p.label
      const label=name+(wait?` · ${wait.observed?'≥':''}${duration(wait.at,state.now)}`:'')
      if(tag.textContent!==label)tag.textContent=label
      if(wait)tag.dataset.wait=wait.level
      else if(tag.dataset.wait)delete tag.dataset.wait
      const high=connected&&level(state.contexts.get(p.id),prefs)==='high'
      tag.toggleAttribute('data-high',high)
      const aria=`${p.role?p.label:name} · ${p.number}`
      if(button.getAttribute('aria-label')!==aria)button.setAttribute('aria-label',aria)
      if(previous?.snapshot===display.snapshot&&previous.selected===display.selected&&previous.filter===display.filter&&previous.settings===prefs)continue
      const relation=links?(selected.parent===p.id?'parent':p.parent===selected.id?'child':''):''
      if(relation) {
        if(!item.link) {
          item.link=document.createElementNS('http://www.w3.org/2000/svg','path')
          lines.append(item.link)
        }
        item.link.setAttribute('class',relation)
        item.link.setAttribute('marker-end',`url(#arrow-${relation})`)
      }else if(item.link){item.link.remove();item.link=undefined}
      const match=links?!!relation||p.id===state.selected:!state.filter||state.filter===p.status&&!!p.parent
      sprite.alpha=match?1:.4
      button.className=`agent ${p.status} ${state.selected===p.id?'selected':''} ${relation} ${!match?'muted':''}`
      button.dataset.id=p.id
    }
    if(previous?.selected!==display.selected)focus()
    app.ticker.maxFPS=display.fps
  }
  function drawLinks() {
    const center=actors.get(state.selected??'')?.sprite
    if(!center)return
    for(const {link,sprite} of actors.values())if(link) {
      const parent=link.classList.contains('parent')
      const a=parent?sprite:center,b=parent?center:sprite
      const dx=b.x-a.x,dy=b.y-a.y
      const offset=Math.min(.43,scale*1.1/Math.max(1,Math.hypot(dx,dy)))
      const path=`M${a.x+dx*offset} ${a.y+dy*offset-scale*.4} L${b.x-dx*offset} ${b.y-dy*offset-scale*.4}`
      if(link.getAttribute('d')!==path)link.setAttribute('d',path)
    }
  }
  function place(sprite:Sprite,frame:Texture,x:number,y:number,pet=false) {
    sprite.texture=frame
    const spec=pet?manifest.eva:manifest.people
    sprite.anchor.set(spec.anchor[0],spec.anchor[1])
    const ratio=scale*spec.scale/manifest.tile
    sprite.setSize(Math.round(ratio*sprite.texture.width),Math.round(ratio*sprite.texture.height))
    sprite.position.set(Math.round(x),Math.round(y));sprite.zIndex=Math.round(y)
  }
  function draw(dt:number) {
    if(!sim||!width||!height)return
    const paused=['offline','syncing'].includes(state.snapshot.connection)
    if(!paused){
      unspent+=dt
      const step=1000/30
      while(unspent>=step){
        unspent-=step
        elapsed+=step
        sim.tick(elapsed,step)
      }
      presence()
    }
    const m=sim.map
    const animate=state.settings.animations
    const frame=animate?Math.floor(elapsed/105):0
    const dog=sim.eva.frame(animate?elapsed:sim.eva.since+timing.settle)
    place(eva,art.get(dog.name),ox+(dog.x+.5)*scale,oy+(dog.y+.93)*scale,true)
    eva.scale.x=Math.abs(eva.scale.x)*(dog.left?-1:1)
    const liftTime=state.day?(elapsed+5700)%24000:elapsed-sim.liftAt
    const open=Math.max(0,Math.min(1,liftTime/400,(timing.lift-liftTime)/450))
    door.visible=light.visible=open>0
    if(open>0) {
      const {x,y,w,h}=m.door
      door.position.set(ox+(x+(1-open)*w/2)*ground.scale.x,oy+y*ground.scale.y)
      door.setSize(w*open*ground.scale.x,h*ground.scale.y)
      light.position.set(door.x,door.y+door.height)
      light.setSize(door.width,.12*scale)
    }
    leds.visible=!paused
    if(panel.draw(state.snapshot.people,elapsed,paused))leds.texture.source.update()
    steam.forEach((s,i)=>{
      const rise=(elapsed/1850+i/3)%1
      s.position.set(ox+(50.67+Math.sin(rise*8)*.1)*scale,oy+(18.48-rise*.77)*scale)
      s.setSize(.1*scale,.14*scale)
      s.alpha=.63*(1-rise)
    })
    const font=Math.max(11,Math.min(12,Math.round(scale)),Math.min(18,Math.round(scale*.59)))
    let players=0
    const labels=sim.actors.map(a=>{
      const p=a.feet()
      const spot=a.status==='rest'&&!a.path.length&&key(a.pos)===key(a.target)?m.lounge.get(key(a.pos)):undefined
      const item=actors.get(a.employee.id)!
      item.spot=spot
      if(spot?.kind==='game')players++
      const x=Math.round(ox+p.x*scale),y=Math.round(oy+p.y*scale)
      item.sprite.position.set(x,y)
      return {left:x-.78*scale,right:x+.78*scale,top:y-2.7*scale,bottom:y-1.26*scale}
    })
    for(const {sprite} of furniture) {
      const {x,y}=sprite.position
      sprite.visible=sim.actors.some(a=>{
        const body=actors.get(a.employee.id)!.sprite
        return body.y<sprite.zIndex&&body.y>y&&body.x>x-scale&&body.x<x+sprite.width+scale
      })
    }
    const rally=animate&&players===2?elapsed/340:0
    const stroke=Math.round(2*Math.sin(2.4*rally))
    const field=ox+m.game.x/tileSize*scale, top=oy+m.game.y/tileSize*scale
    labels.push({left:field+.45*scale,right:field+3.05*scale,top:top+.31*scale,bottom:top+3.76*scale})
    ball.position.set(field+(1.65+.72*Math.sin(2.4*rally))*scale,top+(1.96+1.49*Math.sin(rally))*scale)
    ball.setSize(.19*scale,.19*scale)
    occupied.clear()
    for(const actor of sim.actors) {
      const p=actor.employee
      const item=actors.get(p.id)!
      const {button,tag,sprite,spot}=item
      let pose:Pose=actor.pose
      if(state.day&&p.number===13)pose='folder'
      else if(actor.path.length)pose='walk'
      else if(spot)pose=spot.kind==='coffee'?'coffee':spot.kind==='game'||spot.kind==='chat'?'stand':'sofa'
      else if(!actor.atDesk())pose=p.status==='wait'?'ask':'stand'
      else if(p.number)occupied.set(key(actor.pos),p.status)
      const bossDesk=!p.number&&actor.atDesk()
      const {x,y}=sprite
      const walking=pose==='walk'||pose==='folder'
      const f=!animate?0:pose==='coffee'?sipFrame(elapsed+p.number*690):((walking?frame:Math.floor(elapsed/(p.number?165:360)))+p.number)%8
      const n=skin(p.number)
      const dy=(actor.path[0]?.y??actor.pos.y)-actor.pos.y
      const transition=animate?actor.transition(elapsed):undefined
      const image=spot?.kind==='game'?art.get(`game${n}-${2+(spot.left?-stroke:stroke)}`):
        transition===undefined?person(art,n,pose,f,dy):art.get(`seat${n}-${transition}`)
      const bob=!animate?0:spot?.kind==='chat'?Math.round(Math.max(0,Math.sin(elapsed/520)*(spot.left?1:-1))*Math.sin(elapsed/110)*scale*.08):
        pose==='wait'||pose==='error'||pose==='read'||pose==='sofa'?Math.round(Math.sin(elapsed/(pose==='wait'?230:650)+n)*scale*.04):0
      place(sprite,image,x,y+bob)
      if(bossDesk)sprite.zIndex=oy+9*scale
      sprite.scale.x=Math.abs(sprite.scale.x)*((spot?.left??(actor.left&&walking&&!dy))?-1:1)
      const mark=actor.resultUntil>elapsed&&p.result?(p.result==='succeeded'?'✓':'–'):''
      if(mark!== (tag.dataset.result??'')) {
        if(mark)tag.dataset.result=mark
        else delete tag.dataset.result
      }
      const size=spot?Math.max(11,Math.round(font*.86)):font
      const badge=!!mark||p.status==='error'||p.status==='wait'||tag.hasAttribute('data-slow')
      const tall=Math.ceil(size*1.55)+(badge?Math.ceil(size*.22)+2:2)
      const half=Math.ceil(((tag.textContent?.length??0)*.6+.9)*size/2)
      const right=half+(badge?Math.ceil(size*1.58)+2:0)
      const anchor=x
      const center=Math.max(half+3,Math.min(width-right-3,anchor))
      const above=Math.min(height-7,Math.max(tall+5,Math.round(y-scale*2.75-7)))
      const hidden=x<-scale||x>width+scale||y<0||y>height+scale*2
      if(button.hidden!==hidden)button.hidden=hidden
      if(hidden)continue
      // In a crowd, prefer a short pointer below the character to a label above someone else.
      const below=y+tall+8
      let left=center,bottom=above,best=Infinity,under=false
      const step=Math.ceil((tall+8)/2)
      const penalty=Math.max(32,scale*1.6)
      function tryRow(line:number,fromBelow=false) {
        const top=line-tall-(fromBelow?5:0),end=line+(fromBelow?0:5)
        const nearby=labels.filter(b=>end+2>b.top&&top-2<b.bottom)
        const candidates=[center]
        for(const b of nearby)candidates.push(Math.floor(b.left-right-4),Math.ceil(b.right+half+4))
        for(const cx of candidates) {
          const distance=Math.hypot(cx-center,fromBelow?line-below:above-line)+(fromBelow?penalty:0)
          if(distance>=best||cx-half<3||cx+right>width-3)continue
          if(nearby.some(b=>cx+right+4>b.left&&cx-half-4<b.right))continue
          left=cx;bottom=line;best=distance;under=fromBelow
        }
      }
      for(let row=above;row>=tall+5&&above-row<best;row-=step)tryRow(row)
      for(let row=below;row<=height-5&&row-below+penalty<best;row+=step)tryRow(row,true)
      labels.push({left:left-half,right:left+right,top:bottom-tall-(under?5:0),bottom:bottom+(under?0:5)})
      const tip=Math.max(8-half,Math.min(half-8,anchor-left))
      const layout=`${x},${y},${left},${bottom},${scale},${tip},${size},${under}`
      if(item.layout!==layout){
        item.layout=layout
        tag.toggleAttribute('data-below',under)
        button.style.cssText=`transform:translate(${x}px,${y}px);--u:${scale}px;font-size:${size}px;`
        tag.style.cssText=`left:${left-x}px;bottom:${y-bottom}px;--tip:${tip}px`
      }
    }
    if(state.settings.links)drawLinks()
    for(const [id,{chair,glow}] of stations) {
      chair.visible=!occupied.has(id)
      glow.visible=!paused&&occupied.get(id)==='work'
    }
    if(++frames%15===0)host.dataset.frames=String(frames)
  }
  app.ticker.add(t=>draw(Math.min(100,t.elapsedMS)))
  const visible=()=>document.hidden?app.stop():app.start()
  document.addEventListener('visibilitychange',visible)
  visible()
  return {update,magnify,destroy() {
    document.removeEventListener('visibilitychange',visible)
    resize.disconnect()
    app.destroy(true,{children:true})
    for(const t of textures.values())t.destroy(true)
    art.destroy()
    for(const a of actors.values())a.button.remove()
  }}
}
