// Short-lived grants for this pair's encrypted fallback. No TURN credentials.
function base64url(bytes:Uint8Array){
 return btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
}
export async function issue(req: Request,env:(key:string)=>string,send:typeof fetch=fetch){
 const origin=env('HEART_SITE_ORIGIN')||'https://gm0621.github.io'
 const headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'POST, OPTIONS',
  'Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info',
  'Cache-Control':'private, no-store','Vary':'Origin'}
 const reply=(status:number,payload:unknown={})=>Response.json(payload,{status,headers})
 if(req.headers.get('Origin')!==origin)return reply(403)
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers})
 const auth=req.headers.get('Authorization')||''
 if(req.method!=='POST'||!/^Bearer \S+$/.test(auth))return reply(401)
 try{
  const {tag,device,id}=await req.json()
  if(!id||!device||!tag)return reply(403)
  const permission=await send(env('SUPABASE_URL')+'/rest/v1/rpc/heart_voice',{
   method:'POST',headers:{apikey:env('SUPABASE_ANON_KEY')||req.headers.get('apikey')||'',Authorization:auth,'Content-Type':'application/json'},
   body:JSON.stringify({op:'status',params:{tag,device,id}}),redirect:'error',signal:AbortSignal.timeout(5000)
  })
  if(!permission.ok)return reply(403)
  const call=await permission.json()
  if(call.state!=='talking'||call.id!==id||!call.relay||![1,2].includes(call.seat))return reply(403)
  const der=env('HEART_RELAY_SIGNER')
  if(!der)return reply(503)
  const key=await crypto.subtle.importKey('pkcs8',Uint8Array.from(atob(der),c=>c.charCodeAt(0)),
   {name:'ECDSA',namedCurve:'P-256'},false,['sign'])
  const bytes=new TextEncoder(),exp=Date.now()+90000
  const body=base64url(bytes.encode(JSON.stringify({id,seat:call.seat,nonce:crypto.randomUUID(),exp})))
  const sig=await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},key,bytes.encode(body))
  return reply(200,{ticket:body+'.'+base64url(new Uint8Array(sig))})
 }catch{return reply(503)}
}
