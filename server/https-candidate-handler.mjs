// Isolated HTTPS transport candidate. No SDK initialization, deployment entry point,
// credentials, production URL, or implicit route activation. Runtime actions retain
// their independent transactional authorization and token verification.
const MAX_BODY=64000;
const MAX_TOKEN=8192;
const identifier=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
function origin(value){
 if(typeof value!=='string')throw Error('EXACT_HTTPS_ORIGIN_REQUIRED');
 const u=new URL(value);
 if(u.protocol!=='https:'||u.origin!==value||u.username||u.password)throw Error('EXACT_HTTPS_ORIGIN_REQUIRED');
 return value;
}
function routeTable(runtime){
 return new Map([
  ['/attendance/provision',runtime.provisioner?.create],
  ['/attendance/preview',runtime.finalization?.preview],
  ['/attendance/freeze',runtime.finalization?.freeze],
  ['/attendance/complete',runtime.finalization?.complete],
  ['/attendance/inspect',runtime.finalization?.inspectAttempt],
  ['/attendance/recover',runtime.finalization?.recover],
  ['/attendance/rotate',runtime.rotateSeats],
  ['/reopen/start',runtime.reopen?.start],
  ['/reopen/copy',runtime.reopen?.copy],
  ['/reopen/activate',runtime.reopen?.activate],
  ['/admin/inspect',runtime.admin?.inspect],
  ['/admin/status',runtime.admin?.change],
  ['/admin/reserve',runtime.enrollment?.reserve],
  ['/admin/link-disabled',runtime.enrollment?.linkDisabled],
  ['/admin/reset',runtime.enrollment?.prepareReset],
  ['/admin/temporary',runtime.recoveryReview?.recordTemporaryCredential],
  ['/admin/complete',runtime.recoveryReview?.complete],
  ['/admin/master-grant',runtime.redeemMasterGrant],
  ['/source/versions',runtime.sourceManagement?.versions],
  ['/source/restore',runtime.sourceManagement?.restore],
  ['/source/appointment',runtime.sourceManagement?.saveAppointment],
  ['/settings/appointment-permission/inspect',runtime.sourceManagement?.inspectAppointmentPermission],
  ['/settings/appointment-permission',runtime.sourceManagement?.setAppointmentPermission]
 ]);
}
const denied=new Set(['MASTER_REQUIRED','MASTER_LINK_INVALID','ACTIVE_ACCOUNT_REQUIRED','PERMISSION_REQUIRED','FRESH_AUTH_REQUIRED','PASSWORD_CHANGE_REQUIRED','GOOGLE_PROOF_REQUIRED']);
const conflicts=new Set(['SOURCE_POINTER_CHANGED','SOURCE_PAYLOAD_INVALID','FINALIZATION_DATE_POINTER_MISMATCH','REOPEN_DATE_POINTER_MISMATCH','CORRECTION_JOB_MISMATCH','REOPEN_STATE_MISMATCH','INVALID_OBSERVATION','SEAT_LOCK_MISMATCH','DUPLICATE_SEAT','INVALID_COUNTS','FROZEN_EVIDENCE_REQUIRED','REOPEN_JOB_CONFLICT']);
async function parseBody(request){
 const length=request.headers.get('content-length');
 if(length!==null&&(!/^\d+$/.test(length)||Number(length)>MAX_BODY))return {error:'BODY_TOO_LARGE',status:413};
 if(!request.body)return {error:'BODY_REQUIRED',status:400};
 const reader=request.body.getReader(),chunks=[];let size=0;
 try{
  for(;;){
   const {done,value}=await reader.read();if(done)break;
   size+=value.byteLength;
   if(size>MAX_BODY){try{await reader.cancel();}catch{}return {error:'BODY_TOO_LARGE',status:413};}
   chunks.push(value);
  }
  const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));
  if(!data||Array.isArray(data)||typeof data!=='object'||Object.keys(data).some(k=>['token','__proto__','constructor','prototype'].includes(k)))return {error:'INVALID_BODY',status:400};
  return {data};
 }catch{return {error:'INVALID_JSON',status:400};}
 finally{reader.releaseLock();}
}
export function createHttpsCandidateHandler({runtime={},verifyToken,clientOrigin,endpointOrigin,allowedPaths=[],enabled=false}={}){
 // An empty or disabled candidate must not expose even preflight success.
 if(enabled!==true)return async()=>Response.json({error:'HTTPS_CANDIDATE_DISABLED'},{status:503,headers:{'cache-control':'no-store'}});
 const client=origin(clientOrigin),endpoint=origin(endpointOrigin),all=routeTable(runtime);
 if(typeof verifyToken!=='function'||!Array.isArray(allowedPaths)||!allowedPaths.length||new Set(allowedPaths).size!==allowedPaths.length||allowedPaths.some(p=>typeof all.get(p)!=='function'))throw Error('EXPLICIT_TRUSTED_ROUTE_CONFIGURATION_REQUIRED');
 const routes=new Map(allowedPaths.map(p=>[p,all.get(p)]));
 return async request=>{
  const headers={'cache-control':'no-store','vary':'Origin','x-content-type-options':'nosniff'};
  const reply=(body,status)=>Response.json(body,{status,headers});
  const url=new URL(request.url);
  if(url.origin!==endpoint||url.search||url.hash)return reply({error:'ENDPOINT_REJECTED'},403);
  if(request.headers.get('origin')!==client)return reply({error:'ORIGIN_REJECTED'},403);
  headers['access-control-allow-origin']=client;
  const action=routes.get(url.pathname);
  if(!action)return reply({error:'UNKNOWN_ROUTE'},404);
  if(request.method==='OPTIONS'){
   const asked=(request.headers.get('access-control-request-headers')||'').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean);
   if(request.headers.get('access-control-request-method')!=='POST'||asked.some(x=>!['authorization','content-type'].includes(x)))return reply({error:'PREFLIGHT_REJECTED'},403);
   return new Response(null,{status:204,headers:{...headers,'access-control-allow-methods':'POST','access-control-allow-headers':'Authorization, Content-Type','vary':'Origin, Access-Control-Request-Method, Access-Control-Request-Headers'}});
  }
  if(request.method!=='POST')return reply({error:'POST_REQUIRED'},405);
  const token=request.headers.get('authorization')?.match(/^Bearer ([^\s]+)$/)?.[1];
  if(!token||token.length>MAX_TOKEN)return reply({error:'AUTH_REQUIRED'},401);
  if(request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')return reply({error:'JSON_REQUIRED'},415);
  if(request.headers.has('content-encoding')&&request.headers.get('content-encoding')!=='identity')return reply({error:'ENCODING_REJECTED'},415);
  try{const proof=await verifyToken(token);if(!identifier(proof?.uid))throw Error('INVALID_PROOF');}
  catch{return reply({error:'AUTH_REJECTED'},401);}
  const body=await parseBody(request);
  if(body.error)return reply({error:body.error},body.status);
  try{return reply(await action({...body.data,token}),200);}
  catch(error){
   const code=error?.message;
   if(denied.has(code))return reply({error:code},403);
   if(conflicts.has(code))return reply({error:code},409);
   // Never return arbitrary error messages (which may contain identifiers or credentials).
   return reply({error:'REQUEST_REJECTED'},409);
  }
 };
}
