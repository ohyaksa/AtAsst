// Browser-side attendance HTTPS connection candidate. No endpoint is inferred.
const PATHS=new Set(['/attendance/provision','/attendance/preview','/attendance/freeze','/attendance/complete','/attendance/inspect','/attendance/recover','/attendance/rotate','/reopen/start','/reopen/copy','/reopen/activate']);
const READ_ONLY=new Set(['/attendance/preview','/attendance/inspect']);
const SAFE_DENIALS=new Set(['AUTH_REQUIRED','AUTH_REJECTED','MASTER_REQUIRED','MASTER_LINK_INVALID','ACTIVE_ACCOUNT_REQUIRED','PERMISSION_REQUIRED','FRESH_AUTH_REQUIRED','PASSWORD_CHANGE_REQUIRED','GOOGLE_PROOF_REQUIRED']);
const fail=code=>Object.assign(Error(code),{code});
function assertSession(s){if(!s?.uid||typeof s.same!=='function'||typeof s.getToken!=='function'||!s.same())throw fail('STALE_SESSION');}
async function boundedJson(response){
 const length=response.headers.get('content-length');
 if(length!==null&&(!/^\d+$/.test(length)||Number(length)>2000000))throw fail('INVALID_RESPONSE');
 const type=response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
 if(type!=='application/json'||!response.body)throw fail('INVALID_RESPONSE');
 const reader=response.body.getReader(),chunks=[];let size=0;
 try{
  for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;
   if(size>2000000){try{await reader.cancel();}catch{}throw fail('INVALID_RESPONSE');}
   chunks.push(value);}
 }finally{reader.releaseLock();}
 const bytes=new Uint8Array(size);let at=0;for(const part of chunks){bytes.set(part,at);at+=part.byteLength;}
 const value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
 if(!value||typeof value!=='object'||Array.isArray(value))throw fail('INVALID_RESPONSE');
 return value;
}
export function createOperationalAttendanceClient({enabled=false,endpointOrigin,allowedPaths=[],getSession,fetcher=globalThis.fetch,timeoutMs=45000}={}){
 if(enabled!==true)return Object.freeze({call:async()=>{throw fail('OPERATIONAL_CLIENT_DISABLED');}});
 const endpoint=new URL(endpointOrigin);
 if(endpoint.protocol!=='https:'||endpoint.origin!==endpointOrigin||endpoint.username||endpoint.password||
    typeof getSession!=='function'||typeof fetcher!=='function'||!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>120000||
    !Array.isArray(allowedPaths)||!allowedPaths.length||new Set(allowedPaths).size!==allowedPaths.length||allowedPaths.some(p=>!PATHS.has(p)))throw fail('OPERATIONAL_CLIENT_CONFIG_REQUIRED');
 const paths=new Set(allowedPaths);
 let busy=false;
 async function call(path,body){
  if(!paths.has(path))throw fail('OPERATIONAL_ROUTE_DISABLED');
  if(busy)throw fail('REQUEST_IN_PROGRESS');
  if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(k=>['token','__proto__','constructor','prototype'].includes(k)))throw fail('INVALID_REQUEST');
  let payload;try{payload=JSON.stringify(body);}catch{throw fail('INVALID_REQUEST');}
  if(typeof payload!=='string'||new TextEncoder().encode(payload).byteLength>64000)throw fail('INVALID_REQUEST');
  const s=getSession();assertSession(s);
  const mutation=!READ_ONLY.has(path);
  let dispatched=false, timer=null;
  const controller=new AbortController();
  busy=true;
  try{
   const token=await s.getToken();assertSession(s);
   if(typeof token!=='string'||!token.length||token.length>8192||/\s/.test(token))throw fail('AUTH_REQUIRED');
   // No implicit token refresh/retry or redirect. A timeout does not undo a server transaction.
   const work=async()=>{
    dispatched=true;
    const response=await fetcher(endpoint.origin+path,{method:'POST',mode:'cors',credentials:'omit',cache:'no-store',redirect:'error',
       headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:payload,signal:controller.signal});
    assertSession(s);
    const value=await boundedJson(response);assertSession(s);
    if(response.status===200&&!Object.hasOwn(value,'error'))return value;
    if((response.status===401||response.status===403)&&SAFE_DENIALS.has(value.error))throw fail(value.error);
    throw fail(mutation?'COMMIT_UNKNOWN':'SERVER_READ_REJECTED');
   };
   const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(fail('REQUEST_TIMEOUT'));},timeoutMs);});
   return await Promise.race([work(),timeout]);
  }catch(error){
   if(dispatched){
    if(!s.same())throw fail(mutation?'COMMIT_UNKNOWN':'STALE_SESSION');
    if(SAFE_DENIALS.has(error?.code))throw fail(error.code);
    // Never expose arbitrary network/server error details, or retry an ambiguous mutation.
    throw fail(mutation?'COMMIT_UNKNOWN':'SERVER_READ_REJECTED');
   }
   if(!s.same())throw fail('STALE_SESSION');
   throw fail('AUTH_REQUIRED');
  }finally{if(timer!==null)clearTimeout(timer);busy=false;}
 }
 return Object.freeze({call});
}
