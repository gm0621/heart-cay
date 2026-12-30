// One synchronous meter in the singleton SQLite-backed Durable Object.
// Count both ingress and egress, with a small allowance for framing per leg.
// A restart can forfeit the tail of a reservation, never spend it twice.
export const LIMIT=100_000_000_000
export const FRAME=3232 // 1600 signed PCM samples + sequence, IV and GCM tag
export const COST=(FRAME+128)*2
export function taipeiMonth(ms){
 return new Date(ms+8*3600000).toISOString().slice(0,7)
}
export class Meter {
 constructor(kv){
  this.kv=kv
  this.credit=0
 }
 take(now){
  const month=taipeiMonth(now)
  if(this.month!==month){this.credit=0;this.month=month}
  if(this.credit<COST){
   const key='reserved:'+month
   const used=this.kv.get(key)??0
   if(!Number.isSafeInteger(used)||used<0||used>LIMIT)throw Error('invalid meter')
   const reserve=Math.min(COST*40,LIMIT-used)
   if(this.credit+reserve<COST)return false
   this.kv.put(key,used+reserve)
   this.credit+=reserve
  }
  this.credit-=COST
  return true
 }
}
