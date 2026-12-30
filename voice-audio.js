// 100 ms of mono 16 kHz PCM per encrypted message. Only decoded remote
// samples reach the output. Drop old audio rather than growing latency.
class IslandAudio extends AudioWorkletProcessor {
 constructor(){
  super()
  this.block=new Int16Array(1600)
  this.index=this.phase=this.sum=this.count=0
  this.queue=[]
  this.position=0
  this.port.onmessage=({data})=>{
   if(data.byteLength!==3200)return
   if(this.queue.length>=4){this.queue.shift();this.position=0}
   this.queue.push(new Int16Array(data))
  }
 }
 process(inputs,outputs){
  const input=inputs[0]?.[0], output=outputs[0][0]
  for(let i=0;i<output.length;i++){
   this.sum+=input?.[i]||0
   this.count++
   this.phase+=16000
   if(this.phase>=sampleRate){
    this.phase-=sampleRate
    this.block[this.index++]=Math.round(Math.max(-1,Math.min(1,this.sum/this.count))*32767)
    this.count=this.sum=0
    if(this.index===1600){
     this.port.postMessage(this.block.buffer,[this.block.buffer])
     this.block=new Int16Array(1600)
     this.index=0
    }
   }
   const block=this.queue[0]
   if(!block){output[i]=0;continue}
   const j=Math.floor(this.position),frac=this.position-j
   output[i]=(block[j]*(1-frac)+(block[j+1]??block[j])*frac)/32768
   this.position+=16000/sampleRate
   if(this.position>=1600){this.queue.shift();this.position-=1600}
  }
  return true
 }
}
registerProcessor('island-audio',IslandAudio)
