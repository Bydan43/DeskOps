export type Point = { x:number; y:number }
export const at = (x:number,y:number) => ({x,y})
export const key = (p:Point) => p.y * 100 + p.x
export const distance = (a:Point,b:Point) => Math.abs(a.x-b.x) + Math.abs(a.y-b.y)
export const neighbors = ({x,y}:Point) => [at(x-1,y),at(x+1,y),at(x,y+1),at(x,y-1)]
export const tileSize=32
type Box = Point & {w:number;h:number}
type ObjectOnMap = Box & {type:string; bounds:Box; sprite?:string}
export type LoungeSpot = Point & {
  kind:'sofa'|'chair'|'table'|'coffee'|'game'|'chat'
  anchor:Point
  left:boolean
}

// Rendering and Eva's pathfinding use the same furniture bounds.
function spriteBounds(type:string,col:number,row:number,cols:number,rows:number):Box {
  let x=col*tileSize,y=row*tileSize,w=cols*tileSize,h=rows*tileSize
  switch(type) {
    case 'desk':x-=2;y-=4;w=70;h=83;break
    case 'evaBed':x+=12;w=72;h=128;break
    case 'plant':x-=10;y-=46;w=52;h=73;break
    case 'cooler':y-=40;w=34;h=74;break
    case 'lift':x+=28;y=32;w=111;h=110;break
    case 'boss':x-=6;y+=4;w=201;h=87;break
    case 'couch':x-=4;y-=4;w=264;h=120;break
    case 'side':x-=22;y-=9;w=103;h=71;break
    case 'armchair':y-=21;w=62;h=76;break
    case 'dining':x++;y-=14;w=262;h=93;break
    case 'dining-chair':x-=17;y-=55;w=44;h=55;break
    case 'bar':x-=10;y-=1;w=244;h=75;break
    case 'foosball':y-=12;w=112;h=161;break
    case 'kitchen':x-=11;y-=20;h=114;w=229;break
    case 'fridge':x++;h=99;w=58;break
    case 'picture':x+=14;y+=25;h=38;w=54;break
    case 'certificate':y+=27;h=34;w=46;break
    case 'books':
      if(col>30){x-=63;w=86;h=88}else w=115
      y=129-h
      break
    case 'print':y=65;break
    case 'board':x+=4;y=51;w=86;h=49;break
    case 'whiteboard':x+=115;y=49;w=103;h=52;break
  }
  return {x,y,w,h}
}

export function floor() {
  const width = 59, height = 30
  const blocked = new Set<number>()
  const objects:ObjectOnMap[] = []
  function block(x:number,y:number,w=1,h=1) {
    for(let i=0;i<w;i++) for(let j=0;j<h;j++) blocked.add(key(at(x+i,y+j)))
  }
  function prop(type:string,x:number,y:number,w=1,h=1,offsetX=0,sprite?:string) {
    const bounds=spriteBounds(type,x,y,w,h)
    bounds.x+=offsetX
    objects.push({type,x,y,w,h,bounds,sprite})
    block(x,y,w,h)
    return bounds
  }
  const walls:Point[] = []
  function wall(x:number,y:number,w=1,h=1) {
    for(let i=0;i<w;i++)for(let j=0;j<h;j++)walls.push(at(x+i,y+j))
    block(x,y,w,h)
  }
  // The front of a partition extends below its grid cells.
  const partitions:Box[]=[]
  function partition(x:number,y:number,w:number) {
    wall(x,y,w)
    partitions.push({x:x*tileSize,y:y*tileSize,w:w*tileSize,h:61})
  }
  wall(0,0,width)
  block(0,1,width,3)
  wall(0,29,27)
  wall(32,29,27)
  wall(0,1,1,12)
  wall(26,1,1,6)
  wall(26,11,1,2)
  for(const x of [32,46,58])wall(x,1,1,11)
  partition(0,13,6)
  partition(21,13,6)
  partition(32,12,5)
  partition(42,12,7)
  partition(54,12,5)
  for (const x of [0,26,32,58]) {
    wall(x,17,1,x===0||x===58?12:3)
    if(x===26||x===32)wall(x,25,1,4)
  }
  wall(1,17,2)
  partition(21,17,5)
  partition(33,17,4)
  partition(42,17,16)
  const liftBounds=prop('lift',27,0,5,4)
  const door={x:liftBounds.x+14,y:liftBounds.y+32,w:74,h:78}
  const desks:Point[] = []
  for(const y of [5,10,20,25]) {
    for(const x of (y>=20?[8,15,22]:[7,14,21])) desks.push(at(x,y))
  }
  // Move the outer row toward the wall so Eva can pass between chairs and desks.
  for(const y of [5,9])for(const x of [49,55])desks.push(at(x,y))
  const deskOffset=(seat:Point)=>seat.x===54?10:0
  const chairShift=at(10,-8)
  for(const {x,y} of desks)prop('desk',x,y,2,2,deskOffset(at(x-1,y+1)))
  const serverRoom=prop('serverRoom',0,17,5,13)
  const bed=prop('evaBed',1,5,3,4)
  const bedEntry=at(5,8)
  const pillow=at((bed.x+bed.w/2-2)/tileSize-.5,(bed.y+76)/tileSize-.93)
  prop('cooler',25,27)
  prop('books',3,1,4,2)
  prop('print',12,1,3,2)
  prop('board',19,1,3,2)
  prop('books',37,1,3,3)
  prop('picture',41,1,2,2)
  prop('certificate',44,1,2,2)
  prop('whiteboard',49,1,5,3)
  prop('boss',37,7,6,2)
  prop('couch',35,20,8,2)
  prop('side',38,24,3,2)
  prop('armchair',35,26,2,2,3)
  prop('armchair',41,26,2,2,-13)
  prop('kitchen',49,18,7,2)
  prop('fridge',56,18,2,3)
  prop('bar',49,20,7,2)
  const game=prop('foosball',44,23,4,5)
  const columns=[50,53,56]
  // Chairs occupy the destination itself, freeing the cell behind the desk.
  for(const col of columns) {
    prop('dining-chair',col,25,1,0).y+=19
    prop('dining-chair',col,28,1,0).y+=20
  }
  prop('dining',49,25,8,2)
  for(const [x,y,variant,offset] of [
    [1,3,0,12],[8,3,1,-26],[24,3,2],[2,11,3],[24,11,4],[24,20,0,12],
    [34,3,1,-11],[34,11,2],[48,3,3,-12],[57,8,4],[34,20,5],[34,27,0],
    [27,4,3,6],[31,4,4,-6]])
    prop('plant',x,y,1,1,offset,'plant'+variant)
  const wallKeys=new Set(walls.map(key))
  const isWall=(x:number,y:number)=>wallKeys.has(key(at(x,y)))
  // Windows and sunlight share the same coordinates in facade pixels.
  const windows:Box[]=[[277,92],[502,92],[1222,88],[1577,88]].map(([x,w])=>({x,y:42,w,h:55}))
  const free = (p:Point) => p.x>=0 && p.x<width && p.y>=0 && p.y<height && !blocked.has(key(p))
  // Cover all frames, turns, tail and snout, with a margin for rounding.
  const evaBlocked=new Set<number>()
  function avoid({x,y,w,h}:Box) {
    const left=Math.ceil((x-40)/tileSize-.5),right=Math.floor((x+w+40)/tileSize-.5)
    const top=Math.ceil(y/tileSize-.93),bottom=Math.floor((y+h+46)/tileSize-.93)
    for(let i=left;i<=right;i++)for(let j=top;j<=bottom;j++)evaBlocked.add(key(at(i,j)))
  }
  for(const o of objects)avoid(o.bounds)
  for(const face of partitions)avoid(face)
  avoid({x:0,y:0,w:width*tileSize,h:118})
  for(const p of walls)avoid({x:p.x*tileSize,y:p.y*tileSize,w:tileSize,h:tileSize+12})
  const seats = [at(39,6), ...desks.map(p=>at(p.x-1,p.y+1))]
  const chairs=new Set(seats.slice(1).map(key))
  for(const seat of seats.slice(1))avoid({x:seat.x*tileSize-10+chairShift.x+deskOffset(seat),y:seat.y*tileSize-4+chairShift.y,w:28,h:46})
  const evaFree=(p:Point)=>free(p)&&!evaBlocked.has(key(p))
  const lounge=new Map<number,LoungeSpot>()
  // Each seat has a free approach cell and an anchor on the furniture.
  function spot(kind:LoungeSpot['kind'],x:number,y:number,ax:number,ay:number,left=false) {
    const p={x,y,kind,anchor:at(ax/tileSize,ay/tileSize),left}
    lounge.set(key(p),p)
    return p
  }
  const coffee=spot('coffee',52,22,1677,704)
  spot('coffee',50,22,1595,704)
  spot('coffee',55,22,1760,704,true)
  spot('chat',43,20,1400,690)
  spot('chat',45,19,1462,662,true)
  spot('chat',47,20,1521,694,true)
  const gameSeats=[spot('game',43,25,1398,842),spot('game',48,25,1532,842,true)]
  spot('chair',36,28,1154,894)
  spot('chair',41,28,1330,894,true)
  spot('table',50,24,1605,821)
  spot('table',53,28,1701,916)
  const sofa=spot('sofa',36,22,1154,723)
  spot('sofa',38,22,1218,723)
  spot('sofa',40,22,1280,723,true)
  spot('sofa',42,22,1344,738,true)
  for(const col of columns) {
    if(col!==50)spot('table',col,24,col*tileSize+5,821,col===56)
    if(col!==53)spot('table',col,28,col*tileSize+5,916,col===56)
  }
  // Prefer open aisles but allow narrow paths behind furniture.
  const narrow=new Set(lounge.keys())
  for(const face of partitions)for(let x=face.x;x<face.x+face.w;x+=tileSize)
    narrow.add(key(at(x/tileSize,face.y/tileSize+1)))
  for(const {bounds:b} of objects) {
    const row=Math.floor(b.y/tileSize)
    for(let x=Math.floor(b.x/tileSize);x<Math.ceil((b.x+b.w)/tileSize);x++)
      for(let y=row;y<(b.y+b.h)/tileSize;y++)narrow.add(key(at(x,y)))
  }
  const lift=at(29,4)
  // Leave the center aisle open when a group arrives at the elevator.
  const arrivals=[lift]
  for(const y of [7,10,13])for(const x of [27,31])arrivals.push(at(x,y))
  for(const y of [16,19])for(const x of [27,29,31])arrivals.push(at(x,y))
  for(const x of [34,37,40,24,21,18])arrivals.push(at(x,15))
  const deskPoint=(seat:Point)=>key(seat)===key(seats[0])?at(seat.x+1,seat.y+1.41):
    at(seat.x+.42+(chairShift.x+deskOffset(seat))/tileSize,seat.y+1.41+chairShift.y/tileSize)
  return {width,height,objects,walls,isWall,partitions,windows,door,serverRoom,bedEntry,pillow,seats,chairs,deskPoint,deskOffset,free,evaFree,lift,arrivals,narrow,coffee,sofa,lounge,game,gameSeats }
}
export type Floor = ReturnType<typeof floor>

export function route(map:{free:Floor['free'];chairs?:Set<number>;narrow?:Set<number>}, from:Point, to:Point, reserved=new Set<number>()) {
  if (!map.free(to) || reserved.has(key(to))) return []
  const open = [from], costs = new Map([[key(from),0]]), previous = new Map<number,Point>()
  const score = (p:Point) => costs.get(key(p))! + distance(p,to)
  while(open.length) {
    let best = 0
    for(let i=1;i<open.length;i++) if(score(open[i])<=score(open[best])) best=i
    const [p] = open.splice(best,1)
    if(key(p)===key(to)) {
      const path:Point[] = []
      for(let step=p;key(step)!==key(from);step=previous.get(key(step))!) path.push(step)
      return path.reverse()
    }
    for(const n of neighbors(p)) {
      const id=key(n)
      const cost=costs.get(key(p))!+(map.narrow?.has(id)?3:1)
      if(!map.free(n)||reserved.has(id)||(map.chairs?.has(id)&&id!==key(to))||cost>=(costs.get(id)??Infinity)) continue
      costs.set(id,cost)
      previous.set(id,p)
      open.push(n)
    }
  }
  return []
}
