import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {sipFrame} from '../src/web/simulation.ts'

test('Coffee animation pauses, takes one sip and returns without skipping frames',()=>{
  const frames=Array.from({length:73},(_,i)=>sipFrame(i*1000/15))
  assert.deepEqual(frames.filter((f,i)=>f!==frames[i-1]),[0,1,2,3,4,5,4,3,2,1,0])
})

test('Atlas frames fit the PNG and each teammate has a portrait and complete animation cycles',()=>{
  const dir='src/web/public/office/'
  const {atlas,frames}=JSON.parse(readFileSync(dir+'manifest.json','utf8')) as {
    atlas:string; frames:Record<string,number[]>
  }
  const png=readFileSync(dir+atlas)
  for(const [name,[x,y,w,h]] of Object.entries(frames)) {
    assert.ok(x>=0&&y>=0&&w>0&&h>0&&x+w<=png.readUInt32BE(16)&&y+h<=png.readUInt32BE(20),name)
  }
  function clip(key:string,count:number,height=96) {
    for(let i=0;i<count;i++)assert.deepEqual(frames[`${key}-${i}`]?.slice(2),[96,height],`${key}-${i}`)
  }
  clip('eva',8,64)
  assert.deepEqual(frames.evaBed.slice(2),[72,128])
  clip('evaRest',2,80)
  assert.deepEqual(frames.serverRoom.slice(2),[76,202])
  assert.deepEqual(frames.foosball.slice(2),[65,108])
  assert.deepEqual(frames.chair.slice(2),[96,96])
  for(const name of ['nap','greet','sniff'])clip('eva'+name,9,64)
  clip('evawag',8,64)
  for(const name of ['north','south']) {
    clip('eva'+name,8,64)
    clip('folder'+name,8)
  }
  clip('folder',8)
  for(const name of ['bar','dining','dining-chair','couch'])assert.ok(frames[name])
  for(let n=0;n<=16;n++) {
    const portrait=readFileSync(`${dir}portrait-${n}.png`)
    assert.deepEqual([portrait.readUInt32BE(16),portrait.readUInt32BE(20)],[128,128])
    clip(`walk${n}`,8)
    for(const pose of ['stand','ask'])assert.deepEqual(frames[pose+n].slice(2),[96,96])
    for(const name of ['north','south'])clip(name+n,8)
    clip(`coffee${n}`,6)
    if(n) {
      clip(`seat${n}`,9)
      clip(`game${n}`,5)
    }
    clip(`sit${n}`,8)
    clip(`think${n}`,3)
    for(const pose of ['read','wait','sofa'])clip(pose+n,1)
  }
})
