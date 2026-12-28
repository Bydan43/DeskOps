import { Rectangle, Texture } from 'pixi.js'
import { desktop, manifest as readManifest } from './desktop.ts'
import { counts, type Employee } from '../shared.ts'
import type { Floor } from './map.ts'
import type { Pose } from './simulation.ts'
import type { Light } from './time.ts'

function canvas(w:number,h:number) {
  const image=document.createElement('canvas')
  image.width=w; image.height=h
  const c=image.getContext('2d')!
  c.imageSmoothingEnabled=false
  return c
}

export async function loadArt() {
  const manifest=await readManifest()
  if(!/^[\w-]+\.png$/.test(manifest.atlas))throw Error('atlas')
  const atlas=new Image()
  atlas.src=desktop?.atlas??'/office/'+manifest.atlas
  await atlas.decode()
  const sheet=Texture.from(atlas)
  sheet.source.scaleMode='nearest'
  const sprites=new Map<string,Texture>()
  for(const [name,[x,y,w,h]] of Object.entries(manifest.frames)) {
    sprites.set(name,new Texture({source:sheet.source,frame:new Rectangle(x,y,w,h)}))
  }
  function get(name:string) {
    const image=sprites.get(name)
    if(!image)throw Error(`Missing sprite: ${name}`)
    return image
  }
  return {manifest,get,atlas,destroy() {
    for(const frame of sprites.values())frame.destroy()
    sheet.destroy(true)
  }}
}
type Art=Awaited<ReturnType<typeof loadArt>>

export function person(art:Art,n:number,pose:Pose,f:number,dy=0) {
  const facing=dy>0?'south':dy<0?'north':''
  switch(pose) {
    case 'folder':return art.get(`folder${facing}-${f}`)
    case 'walk':return art.get(`${facing||'walk'}${n}-${f}`)
    case 'stand':case 'ask':return art.get(`${pose}${n}`)
    case 'coffee':return art.get(`coffee${n}-${f}`)
    // Lead folds his hands in frame 0. Repeat the neutral typing frame instead.
    case 'type':return art.get(`sit${n}-${n===0&&f===0?4:f}`)
    case 'idle':case 'error':return art.get(`sit${n}-0`)
    case 'think':return art.get(`think${n}-${Math.floor(f/3)}`)
    default:return art.get(`${pose}${n}-0`)
  }
}

// Pixel coordinates in the original SRV-01 artwork. One slot per teammate number.
export function serverPanel() {
  const c=canvas(76,202)
  const samples:number[]=[]
  const colors={work:'#54faff',wait:'#ffce42',error:'#ff574f',rest:'#467693',unknown:'#28425f'}
  const firstRow=[57,60,136,128]
  const blades=[[2,0],[2,1],[1,2],[0,2],[-1,2],[-2,1]]
  let last=-1,root:string|undefined
  function draw(people:Employee[],ms:number,paused:boolean) {
    const tick=Math.floor(ms/250)
    if(paused||root!==people[0]?.id) {
      samples.length=0
      last=-1
      root=people[0]?.id
    }
    if(paused||tick===last)return false
    if(Math.floor(tick/4)!==Math.floor(last/4)) {
      samples.push(counts(people).work)
      if(samples.length>16)samples.shift()
    }
    last=tick
    c.clearRect(0,0,76,202)
    // Hardware lights on the left, session states on the right.
    for(const [rack,y] of firstRow.entries()) {
      const x=23+24*(rack%2)
      for(let i=0;i<4;i++) {
        const phase=(tick+rack*3+i*5)%11
        c.fillStyle=phase<3?'#57ffcf':'#146174'
        c.fillRect(x,y+4*i,3,2)
        if(phase===4||phase===8) {
          c.fillStyle=phase===4?'#ffbf57':'#78dbff'
          c.fillRect(x+4,y+4*i,2,2)
        }
      }
    }
    for(const x of [50,57]) {
      const [dx,dy]=blades[(tick+x)%blades.length]
      c.fillStyle='#203653'
      c.fillRect(x-2,52,5,5)
      c.fillStyle='#8cc6df'
      for(const sign of [-1,1]) {
        c.fillRect(x+sign*dx,54+sign*dy,1,1)
        c.fillRect(x+sign*Math.round(dx/2),54+sign*Math.round(dy/2),1,1)
      }
      c.fillRect(x,54,1,1)
    }
    for(const p of people) {
      if(!p.parent||p.number<1||p.number>16)continue
      const slot=p.number-1, rack=Math.floor(slot/4)
      const y=firstRow[rack]+slot%4*4
      c.fillStyle=p.status==='work'&&(tick+slot*3)%7<2?'#2185bb':colors[p.status]
      c.fillRect(30+24*(rack%2),y,5,2)
    }
    c.fillStyle='#54f6d2'
    let prev=0
    for(const [i,n] of samples.entries()) {
      const y=176-Math.round(Math.min(16,n)*.4)
      if(!i)prev=y
      c.fillRect(50-samples.length+i,Math.min(y,prev),1,Math.abs(y-prev)+1)
      prev=y
    }
    return true
  }
  return {image:c.canvas,draw}
}

export function wallClock() {
  const c=canvas(56,56)
  let last=-1
  function disk(r:number,y:number,color:string) {
    c.fillStyle=color
    for(let i=-r;i<=r;i++){
      const x=Math.round(Math.sqrt(r*r-i*i))
      c.fillRect(28-x,y+i,2*x+1,1)
    }
  }
  function draw(minute:number) {
    if(last===minute)return false
    last=minute
    disk(24,30,'#31172d60')
    disk(24,27,'#281d30')
    disk(21,27,'#c2864a')
    disk(19,27,'#fff0c1')
    function line(turn:number,from:number,to:number,w:number,color:string) {
      c.fillStyle=color
      for(let r=from;r<=to;r++){
        c.fillRect(Math.round(28+r*Math.sin(turn*2*Math.PI))-1,
          Math.round(27-r*Math.cos(turn*2*Math.PI))-1,w,w)
      }
    }
    for(let i=0;i<12;i++)line(i/12,i%3?16:14,17,2,'#674538')
    line(minute/720,0,10,4,'#291f36')
    line(minute/60,0,15,2,'#193052')
    disk(2,27,'#b56332')
    return true
  }
  return {image:c.canvas,draw}
}

export function monitorLight() {
  const c=canvas(176,176)
  const g=c.createRadialGradient(88,88,0,88,88,88)
  g.addColorStop(0,'#68daff9a')
  g.addColorStop(.52,'#63b2ff48')
  g.addColorStop(1,'#63b2ff00')
  c.fillStyle=g
  c.fillRect(0,0,176,176)
  return c.canvas
}

// Lighting affects only the background. Labels and characters render separately.
export function background(map:Floor,{atlas,manifest}:Art,light:Light) {
  const {width,height}=map
  const t=manifest.tile, right=33*t, end=width*t
  const c=canvas(end,height*t)
  const front=canvas(end,height*t)
  const layers=[]
  const rect=(x:number,y:number,w:number,h:number,color:string)=>{
    c.fillStyle=color;c.fillRect(x,y,w,h)
  }
  function stamp(name:string,x:number,y:number,w:number,h:number,flip=false) {
    c.save()
    c.translate(x+(flip?w:0),y)
    if(flip)c.scale(-1,1)
    c.drawImage(atlas,...manifest.frames[name],0,0,w,h)
    c.restore()
  }
  function tile(name:string,x:number,y:number,w:number,h:number) {
    const frame=manifest.frames[name]
    const pattern=canvas(frame[2],frame[3])
    pattern.drawImage(atlas,...frame,0,0,frame[2],frame[3])
    c.fillStyle=c.createPattern(pattern.canvas,'repeat')!
    c.fillRect(x,y,w,h)
  }
  function glow(x:number,y:number,size:number,color:string) {
    const g=c.createRadialGradient(x,y,0,x,y,size)
    g.addColorStop(0,color);g.addColorStop(1,color.slice(0,7)+'00')
    c.fillStyle=g;c.fillRect(x-size,y-size,size*2,size*2)
  }
  function shade(x:number,y:number,w:number,h:number) {
    c.save()
    c.translate(x,y)
    c.scale(w,h)
    const g=c.createRadialGradient(0,0,0,0,0,1)
    g.addColorStop(0,'#2c112780')
    g.addColorStop(.52,'#31143142')
    g.addColorStop(1,'#29132d00')
    c.fillStyle=g;c.fillRect(-1,-1,2,2)
    c.restore()
  }
  tile('hall',0,0,end,height*t)
  tile('floor',0,0,right-7*t,13*t+18)
  tile('floor',0,17*t+16,right-7*t,13*t-16)
  tile('floor',right+13*t,0,13*t,12*t+16)
  tile('wood',right,0,13*t,12*t+16)
  tile('parquet',right,18*t,26*t,12*t)
  stamp('rug',right+78,198,294,144)
  rect(right+53,696,270,205,'#d59b73')
  stamp('mat',right+53,696,270,205)
  // Shade the baseboards and soften the light in the center of each room.
  for(const [x,y,w,h] of [[0,0,right-7*t,434],[0,560,right-7*t,400],
    [right,0,13*t,400],[right+14*t,0,12*t,400],[right,576,26*t,384]]) {
    const ambient=c.createLinearGradient(0,y,0,y+h)
    ambient.addColorStop(0,y===560?'#51234131':'#421e3a8c')
    ambient.addColorStop(.44,'#ffb96a14')
    ambient.addColorStop(.73,'#ffd48412')
    ambient.addColorStop(1,'#51234131')
    c.fillStyle=ambient;c.fillRect(x,y,w,h)
  }
  // A single silhouette prevents shadows from stacking at the joints.
  const outline=new Path2D()
  for(const {x,y} of map.walls)outline.rect(x*t,y*t,t,t+12)
  c.save()
  c.fillStyle='#422b3b'
  c.shadowBlur=78;c.shadowColor='#261632db';c.shadowOffsetY=18
  c.fill(outline)
  c.shadowBlur=9;c.shadowOffsetY=6;c.shadowColor='#21193399'
  c.fill(outline)
  c.restore()
  // The same room edges define the walls and clip the light, in pixels.
  const rooms:[number,number,string][]=[
    [t,right-7*t,'#dbad87'],[right-6*t,right-t,'#cb987a'],
    [right,right+13*t,'#cf9060'],[right+14*t,end-t,'#d7b993']
  ]
  for(const {x,y,w,h} of map.windows) {
    if(light==='night')continue
    const [start,stop]=rooms.find(([a,b])=>x>=a&&x+w<=b)!
    const depth=5.4*t*(light==='day'?1:1.32),pane=(w-12)/3
    const slope=light==='morning'?.66:light==='day'?-.58:-.78
    c.save()
    c.beginPath()
    c.rect(start,0,stop-start,height*t)
    c.clip()
    glow(x+w/2,t/2,5*t,'#ffbf5d91')
    c.transform(1,0,slope,1,x+6,y+h+1)
    c.globalCompositeOperation='screen'
    c.globalAlpha=.8
    const sun=c.createLinearGradient(0,0,0,depth)
    sun.addColorStop(0,'#ffba4852')
    sun.addColorStop(.47,light==='evening'?'#ff6022ee':light==='morning'?'#fff5bccc':'#ffb533ba')
    sun.addColorStop(1,'#ff992500')
    c.fillStyle=sun
    for(let i=0;i<3;i++) {
      c.fillRect(i*pane,0,pane-4,depth*.45)
      c.fillRect(i*pane,depth*.45+4,pane-4,depth*.55-4)
    }
    c.restore()
  }
  const wall=map.isWall
  for(const {x,y} of map.walls) {
    const u=x*t,v=y*t
    const up=wall(x,y-1),down=wall(x,y+1),left=wall(x-1,y),right=wall(x+1,y)
    if(!down) {
      rect(u,v+t,t,12,'#302332')
      rect(u,v+t,t,9,'#765052')
      rect(u,v+t+5,t,4,'#513745')
      rect(u,v+t+1,2,8,'#412c3a')
      if(!left||wall(x-1,y+1))rect(u,v+t,2,10,'#392431')
      if(!right||wall(x+1,y+1))rect(u+t-2,v+t,2,10,'#392431')
    }
    rect(u,v,t,t,(x+y)%3?'#dfac90':'#e7b698')
    if(up)rect(u,v,t,2,'#be8373')
    if(left)rect(u,v,2,t,'#be8373')
    if(!up) {
      rect(u,v,t,2,'#392431')
      rect(u,v+2,t,3,'#ffdeb1')
    }
    if(!down) {
      rect(u,v+t-5,t,3,'#b37a61')
      rect(u,v+t-2,t,2,'#492d36')
    }
    if(!left) {
      rect(u,v,2,t,'#392431')
      rect(u+2,v+(up?0:2),3,t-(up?0:2),'#ffd2a5')
    }
    if(!right) {
      rect(u+t-5,v+(up?0:2),3,t-(up?0:2),'#c48b6d')
      rect(u+t-2,v,2,t,'#392431')
    }
  }
  // Back wall, recesses, baseboard and floor shadow.
  for(const [a,b,tone] of rooms) {
    const w=b-a
    c.save()
    c.beginPath();c.rect(a,t,w,132);c.clip()
    rect(a,t,w,86,tone)
    const vertical=c.createLinearGradient(0,t,0,113)
    vertical.addColorStop(0,'#2e182cb0')
    vertical.addColorStop(.24,'#57273b40')
    vertical.addColorStop(.8,'#fff1c21f')
    vertical.addColorStop(1,'#73373148')
    c.fillStyle=vertical;c.fillRect(a,t,w,80)
    for(let i=0;i<32;i+=2) {
      c.globalAlpha=.35*(1-i/32)**2
      rect(a+i,t,2,86,'#36172b')
      rect(b-2-i,t,2,86,'#36172b')
    }
    c.globalAlpha=1
    for(let i=a+64;i<b;i+=64) {
      rect(i,40,1,71,'#411d3026')
      rect(i+1,40,1,71,'#fff0b83b')
    }
    rect(a,107,w,11,'#492937')
    rect(a,107,w,2,'#774134')
    rect(a,109,w,2,'#ffcf87')
    rect(a,111,w,4,'#a86644')
    rect(a,115,w,1,'#603033')
    for(let i=0;i<32;i+=2) {
      c.globalAlpha=.52*(1-i/32)**2
      rect(a,118+i,w,2,'#301428')
    }
    c.globalAlpha=1
    for(const win of map.windows)if(win.x>=a&&win.x<b)drawWindow(win.x,win.y,win.w)
    c.restore()
  }
  function drawWindow(x:number,y:number,w:number) {
    const night=light==='night',sunset=light==='evening'
    c.save()
    c.translate(x,y)
    rect(-3,3,w+6,53,'#441e3177')
    rect(-1,0,w+2,55,'#3b2533')
    rect(1,2,w-2,52,'#ae6848')
    rect(3,4,w-6,50,'#683a36')
    const sky=c.createLinearGradient(0,6,0,52)
    sky.addColorStop(0,night?'#192457':sunset?'#9076a3':'#65b4db')
    sky.addColorStop(.51,night?'#445ba1':sunset?'#faa272':'#bde6ed')
    sky.addColorStop(.85,night?'#757fc4':sunset?'#ffde8a':'#fff2c4')
    c.fillStyle=sky;c.fillRect(5,6,w-10,46)
    c.save()
    c.beginPath();c.rect(5,6,w-10,46);c.clip()
    if(sunset&&x<400) {
      rect(56,23,10,8,'#fff6b8')
      rect(58,21,6,12,'#fff6b8')
    }
    for(let j=0;j<4;j++)rect(6+((x*5+j*27)%(w-16)),10+(j*7)%11,14+j*3,2,night?'#6c73b7':'#fff5d680')
    // Keep each window's skyline stable as the light changes.
    for(let i=0;i<2;i++) {
      const col=night?(i?'#181c47':'#303869'):sunset?(i?'#845572':'#bb7277'):(i?'#7696af':'#95bcca')
      for(let j=0;j<w;j+=8) {
        const n=(j*31+x*13+i*5)%17,top=27+i*11+Math.round(n*.77)
        rect(j,top,9,30,col)
        if(n%4===0)rect(j+3,top-4,2,4,col)
        for(let k=top+3;k<51;k+=5)if((k+j+y)%4)rect(j+2,k,3,2,night?'#ffd379':'#ffce94a8')
      }
    }
    for(let i=0;i<24;i++)rect(25-i,6+i*2,5,2,'#fffcdd44')
    c.restore()
    rect(4,17,w-8,3,'#573341')
    rect(5,20,w-10,1,'#ffd688')
    for(const i of [1,2]) {
      const px=Math.round(i*w/3)-2
      rect(px,4,4,50,'#52303a')
      rect(px+1,6,1,46,'#e5925a')
    }
    rect(-4,53,w+8,6,'#522c36')
    rect(-2,53,w+4,4,'#c58150')
    rect(-3,52,w+6,3,'#ffe5a9')
    rect(0,59,w,3,'#50293d57')
    glow(w/2,41,w*.98,night?'#5271e652':sunset?'#ffb24255':'#ffffe644')
    c.restore()
  }
  for(const {x,y,w,h} of map.partitions) {
    const left=wall(x/t-1,y/t),right=wall((x+w)/t,y/t)
    c.save()
    c.shadowBlur=14;c.shadowOffsetY=9;c.shadowColor='#210f24b0'
    rect(x,y+24,w,36,'#32212f')
    c.restore()
    rect(x,y+17,w,h-17,'#392431')
    const face=c.createLinearGradient(0,y+19,0,y+54)
    face.addColorStop(0,'#805052')
    face.addColorStop(.24,'#c38b70')
    face.addColorStop(.8,'#d59e7c')
    face.addColorStop(1,'#ae7159')
    c.fillStyle=face;c.fillRect(x+2,y+20,w-4,33)
    rect(x+2,y+52,w-4,2,'#754232')
    rect(x+2,y+54,w-4,2,'#f1bb81')
    rect(x+2,y+56,w-4,3,'#905343')
    rect(x,y+14,w,3,'#ca8970')
    rect(x,y+17,w,2,'#55323c')
    for(let j=64;j<w;j+=64) {
      rect(x+j,y+24,1,28,'#46263830')
      rect(x+j+1,y+24,1,28,'#fff6b644')
    }
    if(!left) {
      rect(x,y,2,h,'#37212f')
      rect(x+2,y+2,2,14,'#ffd7a6')
      rect(x+2,y+20,3,32,'#e3a47d')
    }else rect(x+2,y+20,5,32,'#5d28374a')
    if(!right) {
      rect(x+w-2,y,2,h,'#37212f')
      rect(x+w-5,y+2,3,15,'#af7361')
      rect(x+w-6,y+20,4,32,'#915756')
    }else rect(x+w-7,y+20,5,32,'#5d28374a')
  }
  let desk=0
  for(const {x,type,sprite,bounds:{x:a,y:b,w:u,h:v}} of map.objects) {
    if(type==='evaBed') {
      stamp(type,a,b,u,v)
      continue
    }
    if(type==='serverRoom') {
      c.save()
      c.shadowColor='#17243ec9';c.shadowBlur=22;c.shadowOffsetX=4
      stamp(type,a,b,u,v)
      c.restore()
      glow(a+u*.58,b,60,'#4de5ff33')
      continue
    }
    const name=type==='desk'?'desk'+desk++%8:sprite??type
    const base=type==='couch'?v*.74:v
    const mounted=type==='picture'||type==='certificate'||type==='board'||type==='whiteboard'
    if(!mounted)shade(a+u*.48,b+base-5,u*.61+6,Math.min(32,v*.29))
    if(type==='couch')shade(a+u*.86,b+v-5,53,28)
    if(type==='boss') {
      // The chair back stays behind the desk when Lead takes a break.
      rect(a+82,b-25,40,36,'#211b29')
      rect(a+85,b-28,34,38,'#211b29')
      rect(a+85,b-24,34,25,'#473442')
      rect(a+88,b-25,28,4,'#74504c')
      rect(a+89,b-17,26,18,'#322836')
    }
    if(type==='picture') {
      rect(a-5,b-1,u+11,v+11,'#47203365')
      rect(a-5,b-5,u+10,v+10,'#4c2921')
      rect(a-3,b-4,u+6,2,'#bd7943')
    }
    c.save()
    c.shadowColor='#1c102681';c.shadowOffsetX=mounted?0:-4
    c.shadowOffsetY=mounted?4:8;c.shadowBlur=mounted?5:12
    if(type==='whiteboard') {
      // Crop the stand off the original whiteboard to mount it on the wall.
      const [x0,y0]=manifest.frames.whiteboard
      c.drawImage(atlas,x0+7,y0+1,65,41,a,b,u,v)
      rect(a+28,b+v,u-56,3,'#562d37')
      rect(a+32,b+v-2,12,2,'#38769a')
      rect(a+48,b+v-2,12,2,'#b03026')
    }else {
      const flip=type==='armchair'&&x===35
      stamp(name,a,b,u,v,flip)
      // Reuse the lit silhouette to hide the feet of people walking behind furniture.
      if(['desk','plant','cooler','boss','couch','side','armchair','foosball','dining','dining-chair','bar'].includes(type)) {
        front.save()
        front.translate(a+(flip?u:0),b)
        if(flip)front.scale(-1,1)
        front.drawImage(atlas,...manifest.frames[name],0,0,u,v)
        front.restore()
        const depth=type==='dining'?26*t:b+v*.54
        layers.push({frame:new Rectangle(a,b,u,v),depth})
      }
    }
    c.restore()
    if(type==='lift')glow(a+u*.46,b+28,31,'#1aff8c37')
    if(type==='kitchen')glow(a+100,b+74,48,'#ffb94225')
    if(type==='boss')glow(a+40,b+18,74,'#ffdb4875')
  }
  if(light==='morning')rect(0,0,end,height*t,'#ffe9b619')
  if(light==='evening'||light==='night') {
    const night=light==='night'
    c.globalCompositeOperation='multiply'
    rect(0,0,end,height*t,night?'#696bae':'#f5c6bb')
    c.globalCompositeOperation='source-over'
    rect(0,0,end,height*t,night?'#10256042':'#57195517')
    c.globalCompositeOperation='screen'
    for(const {x,w} of map.windows) {
      glow(x+w/2,t/2,4*t,night?'#598efa6c':'#ff843488')
    }
    // Soft light preserves the dark furniture outlines.
    c.globalCompositeOperation='overlay'
    for(const {type,bounds:{x,y,w,h}} of map.objects) {
      if(type==='boss')lampGlow(x+40,y+23,166,'#fff1caff')
      if(type==='dining'||type==='couch')glow(x+w/2,y+h/2,232,'#ffe7bbcb')
    }
    c.globalCompositeOperation='screen'
    for(const {type,bounds:{x,y,w,h}} of map.objects) {
      if(type==='boss')lampGlow(x+40,y+23,107,'#ffb23a82')
      if(type==='kitchen')glow(x+w/2,y+80,63,'#ff9b3820')
      if(type==='serverRoom')glow(x+w*.6,y+h/2,200,'#469dff51')
      if(type==='lift')glow(x+w/2,y+h*.55,135,'#96c9fd31')
    }
  }
  function lampGlow(x:number,y:number,r:number,color:string) {
    c.save()
    c.beginPath()
    c.rect(0,0,end-t-3,height*t)
    c.clip()
    glow(x,y,r,color)
    c.restore()
  }
  front.globalCompositeOperation='source-in'
  front.drawImage(c.canvas,0,0)
  return {floor:c.canvas,front:front.canvas,layers}
}
