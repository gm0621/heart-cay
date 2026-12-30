// Use the maintained Web Push implementation for VAPID and payload encryption.
// The sender gets only an opaque event id and a fixed template identifier.
const templates=new Set(['private','test','bottle','letter','reply','capsule','gift','full',
 'miss','hug','beat','arrival','invite','answer','chat','voice'])

export async function sendOne(job, generate, vapidDetails, send = fetch) {
 const {endpoint,keys,id,kind}=job
 // Daily thoughts are inbox-only. Acknowledge a stray job without contacting
 // the provider or removing the device. Never forward a gesture as a template.
 if(kind==='thought')return 'ok'
 const allowed=/^https:\/\/(?:fcm\.googleapis\.com|[a-z0-9-]+\.notify\.windows\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com)\/[a-zA-Z0-9_./%:~+=?-]+$/
 if(!allowed.test(endpoint))return 'gone'
 try{
  const ring=Number.isInteger(job.ringTTL)&&job.ringTTL>0
  const req=generate({endpoint,keys},JSON.stringify({id,kind:templates.has(kind)?kind:'private'}),
    {vapidDetails,TTL:ring?Math.min(job.ringTTL,45):600,urgency:ring?'high':'normal'})
  // Let fetch supply Content-Length. Never follow a subscription redirect.
  const headers=new Headers(req.headers)
  headers.delete('content-length')
  const res=await send(endpoint,{method:'POST',headers,body:req.body,redirect:'error',signal:AbortSignal.timeout(7000)})
  await res.body?.cancel()
  return res.ok?'ok':res.status===410||res.status===404?'gone':'retry'
 }catch{return 'retry'}
}

// Only the scoped signature and a single-use id cross the pg_net queue.
// The database enforces the lifetime and atomically consumes the id.
export async function verifyWake(headers, secret) {
 const nonce=headers.get('x-heart-wake')||''
 const signature=headers.get('x-heart-signature')||''
 if(secret.length<32||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(nonce)||!/^[a-f0-9]{64}$/.test(signature))return null
 const bytes=new TextEncoder()
 const key=await crypto.subtle.importKey('raw',bytes.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['verify'])
 const tag=Uint8Array.from(signature.match(/../g),s=>parseInt(s,16))
 return await crypto.subtle.verify('HMAC',key,tag,bytes.encode('heart-push:v1:'+nonce))?nonce:null
}
