import webpush from 'npm:web-push@3.6.7'
import {sendOne} from './dispatch.mjs'

// Called from the private scheduler only. The function has its own long random secret.
const env=(k:string)=>Deno.env.get(k) || ''
const rpc=async (method:string,args:Record<string,string>={})=>{
 const key=env('SUPABASE_SERVICE_ROLE_KEY')
 const res=await fetch(env('SUPABASE_URL')+'/rest/v1/rpc/'+method,{
  method:'POST',headers:{'Content-Type':'application/json',apikey:key,Authorization:'Bearer '+key},
  body:JSON.stringify(args),redirect:'error',signal:AbortSignal.timeout(8000)
 })
 if(!res.ok)throw Error('RPC unavailable')
 return res.status===204?null:res.json()
}
Deno.serve(async req=>{
 const secret=env('HEART_DISPATCH_TOKEN')
 if(req.method!=='POST'||secret.length<32||req.headers.get('x-heart-dispatch')!==secret)
  return new Response(null,{status:403})
 const vapid={publicKey:env('VAPID_PUBLIC_KEY'),privateKey:env('VAPID_PRIVATE_KEY'),subject:env('VAPID_SUBJECT')}
 if(!vapid.privateKey||!vapid.publicKey||!vapid.subject)return new Response(null,{status:503})
 try{
  const jobs=await rpc('heart_push_claim')
  await Promise.all(jobs.map(async (job:{lease:string})=>{
   const outcome=await sendOne(job,webpush.generateRequestDetails.bind(webpush),vapid)
   await rpc('heart_push_complete',{receipt:job.lease,outcome})
  }))
  return Response.json({processed:jobs.length})
 }catch{return new Response(null,{status:503})}
})
