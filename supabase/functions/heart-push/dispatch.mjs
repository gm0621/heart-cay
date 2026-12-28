// Use the maintained Web Push implementation for VAPID and payload encryption.
// The sender gets only an opaque event id and a fixed template identifier.
export async function sendOne(job, generate, vapidDetails, send = fetch) {
 const {endpoint,keys,id,kind}=job
 const allowed=/^https:\/\/(?:fcm\.googleapis\.com|[a-z0-9-]+\.notify\.windows\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com)\/[a-zA-Z0-9_./%:~+=?-]+$/
 if(!allowed.test(endpoint))return 'gone'
 try{
  const req=generate({endpoint,keys},JSON.stringify({id,kind}),{vapidDetails,TTL:600,urgency:'normal'})
  // Let fetch supply Content-Length. Never follow a subscription redirect.
  const headers=new Headers(req.headers)
  headers.delete('content-length')
  const res=await send(endpoint,{method:'POST',headers,body:req.body,redirect:'error',signal:AbortSignal.timeout(7000)})
  await res.body?.cancel()
  return res.ok?'ok':res.status===410||res.status===404?'gone':'retry'
 }catch{return 'retry'}
}
