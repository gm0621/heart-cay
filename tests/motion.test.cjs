const test=require('node:test')
const assert=require('node:assert/strict')
const {chromium,webkit}=require('playwright')
const {start}=require('./preview.cjs')

for(const engine of [chromium,webkit])test('island animation timing and interrupted gestures · '+engine.name(),async t=>{
 const server=await start(0,false)
 t.after(server.close)
 const browser=await engine.launch()
 t.after(()=>browser.close())
 const page=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true})
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 await page.goto(server.url+'/a')
 await page.waitForSelector('#mailCount:visible')
 const result=await page.evaluate(()=>{
  cancelAnimationFrame(islandFrame)
  near();stepView(3)
  const initialPoints=points
  const motion=[]
  for(let id=0;id<=10;id++){
   moment15(id)
   const start=t
   for(const elapsed of [0,.5,1.5,4.6,gestureDuration()-.12]){
    t=start+elapsed
    draw()
    motion.push(frameInterval())
   }
   t=start+gestureDuration()+.1
   draw()
  }
  const settled=frameInterval()
  // A second gesture must inherit the pose on screen even before the next frame.
  const sequence=[]
  for(const [id,key] of [[5,'kiss'],[4,'cheek'],[9,'pat'],[3,'clasp'],[8,'hair'],[6,'rose'],[7,'gift']]){
   moment15(id);draw();t+=1.2;draw()
   const before=gesturePose[key]
   moment15(2);draw()
   const during=gesturePose[key]
   t+=.1;draw()
   const partial=gesturePose[key]
   moment15(1);draw()
   const next=gesturePose[key]
   t+=.4;draw()
   sequence.push([before,during,partial,next,gesturePose[key]])
  }
  const incoming=walkingPath(2.849),turn=walkingPath(2.85),outgoing=walkingPath(2.851)
  moment15(3);mutualScene={start:t,key:'walk'}
  t+=2.85;draw()
  const far=walkCamera.x
  reset();near();moment15(2);draw()
  const interrupted=walkCamera.x
  t+=.22;draw()
  const returning=walkCamera.x
  t+=.4;draw()
  const home=walkCamera===null
  // Sample the same camera move on screens with different frame periods.
  const travel=hz=>{
   reset();stepView(3);near()
   for(let i=0;i<hz/5;i++)stepView(1/hz)
   return [a,e,z,f]
  }
  const slow=travel(30),fast=travel(120)
  stepView(3)
  const countFrames=hz=>{
   let frames=0
   const paint=draw
   try{
    draw=()=>frames++
    last=nextPaint=previousInterval=0
    moment15(1)
    for(let i=0;i<hz;i++){
     loop(1000+i*1000/hz)
     cancelAnimationFrame(islandFrame)
    }
    return frames
   }finally{draw=paint}
  }
  const frames=[60,90,120].map(countFrames)
  return {motion,settled,sequence,turn:[incoming.direction,turn.direction,outgoing.direction],
    far,interrupted,returning,home,slow,fast,frames,delta:points-initialPoints}
 })
 assert.ok(result.motion.every(ms=>ms<=17&&ms<result.settled))
 for(const [before,during,partial,next,end] of result.sequence){
  assert.equal(before,1)
  assert.equal(during,before)
  assert.ok(partial>0&&partial<during)
  assert.equal(next,partial)
  assert.equal(end,0)
 }
 assert.ok(result.turn[0]<0&&Math.abs(result.turn[1])<1e-6&&result.turn[2]>0)
 assert.ok(Math.abs(result.turn[2]-result.turn[0])<.03)
 assert.equal(result.far,result.interrupted)
 assert.ok(result.far<result.returning&&result.returning<0&&result.home)
 result.fast.forEach((v,i)=>assert.ok(Math.abs(v-result.slow[i])<1e-6))
 assert.deepEqual(result.frames,[60,60,60])
 assert.equal(result.delta,0)
 await page.emulateMedia({reducedMotion:'reduce'})
 // WebKit can apply an emulated media preference after the protocol call returns.
 await page.waitForFunction(()=>reducedMotion.matches,undefined,{timeout:5000})
 const reduced=await page.evaluate(()=>{
  reset();near();stepView(.016)
  moment15(3);mutualScene={start:t,key:'walk'};t+=1.5;draw()
  return z===Z&&f===F&&walkCamera===null&&frameInterval()>=30
 })
 assert.equal(reduced,true)
 assert.deepEqual(errors,[])
})
