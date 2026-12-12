// Loopback-only recovery client. No trusted bootstrap or ordinary read grant.
// A new invocation reconstructs the packet from the same verified archive
// and uses the server checkpoint, never a local progress counter.
import {prepareRecoveryTicketPacketLab,buildRecoveryRestCommitLab} from './atasst-managed-recovery-ticket-candidate.mjs';
const project='demo-atasst-recovery-authority',root='projects/'+project+'/databases/(default)/documents',api='http://127.0.0.1:8080/v1/';
const check=(v,c)=>{if(!v)throw Error(c)};
const keys=(o)=>Object.keys(o??{}).sort().join('|');
const text=(o,k)=>o?.[k]?.stringValue,integer=(o,k)=>o?.[k]?.integerValue;
const date=(x)=>typeof x==='string'&&Number.isFinite(Date.parse(x))?Date.parse(x):NaN;
export async function advanceRecoveryRestLab({ticketOptions,getToken,stillCurrent=()=>true,fetcher=globalThis.fetch,confirmed=false,maxSteps=5}={}){
 check(confirmed===true&&ticketOptions?.planOptions?.targetProject===project&&typeof getToken==='function'&&typeof fetcher==='function','RECOVERY_REST_DEMO_ONLY');
 check(Number.isSafeInteger(maxSteps)&&maxSteps>=1&&maxSteps<=10,'RECOVERY_REST_STEP_LIMIT');
 const guard=()=>check(stillCurrent(),'RECOVERY_REST_SESSION_CHANGED');guard();
 const packet=await prepareRecoveryTicketPacketLab({...ticketOptions,confirmed:true,stillCurrent});guard();
 let requests=0;
 async function request(path,body){
  guard();const token=await getToken();guard();check(typeof token==='string'&&token.length>0&&token!=='owner','RECOVERY_REST_TOKEN');
  requests++;
  // Do not retry commits after network failure or unknown acknowledgement.
  const res=await fetcher(api+root+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},cache:'no-store',redirect:'error',...(body?{body:JSON.stringify(body)}:{})});
  guard();check(res.status===200,'RECOVERY_REST_HTTP_'+res.status);const data=await res.json();guard();return data;
 }
 const expected=packet.authority.fields;
 async function authority(){
  const d=await request('/recoveryAuthorityLab/current'),f=d.fields;
  check(d.name===packet.authority.name&&keys(f)===keys(expected)&&Object.keys(expected).every(k=>{
   const x=expected[k],y=f[k];return k==='expiresAt'?date(x.timestampValue)===date(y?.timestampValue):keys(x)===keys(y)&&Object.entries(x).every(([tag,v])=>y[tag]===v);
  }),'RECOVERY_REST_AUTHORITY_BINDING');
  check(f.enabled.booleanValue===true,'RECOVERY_REST_AUTHORITY_DISABLED');
 }
 async function cursor(){
  const d=await request('/recoveryCheckpointLab/current'),f=d.fields;
  const n=Number(integer(f,'next'));
  check(d.name===packet.checkpoint.name&&keys(f)===keys(packet.checkpoint.fields)&&Number.isSafeInteger(n)&&n>=0&&n<=packet.total&&integer(f,'next')===String(n)&&
   text(f,'schema')==='atasst-recovery-authority-cursor-lab-v1'&&text(f,'archiveSha')===packet.archiveSha&&text(f,'planSha')===packet.planSha&&
   text(f,'phase')===(n===packet.total?'DATA_VERIFIED_AUTHORITY_PENDING':'RESTORING')&&typeof d.updateTime==='string'&&Number.isFinite(Date.parse(d.updateTime)),'RECOVERY_REST_CURSOR_BINDING');
  return {next:n,updateTime:d.updateTime};
 }
 await authority();let c=await cursor(),advanced=0;const startedAt=c.next;
 while(c.next<packet.total&&advanced<maxSteps){
  const before=c,body=buildRecoveryRestCommitLab(packet,before.next);
  // Compare-and-set the exact read cursor version, in addition to the
  // server rule binding the immutable ticket and the create-only target.
  body.writes[1].currentDocument={updateTime:before.updateTime};
  const reply=await request(':commit',body);
  check(Array.isArray(reply.writeResults)&&reply.writeResults.length===2,'RECOVERY_REST_ACK_UNKNOWN');
  c=await cursor();check(c.next===before.next+1,'RECOVERY_REST_CURSOR_MOVED');advanced++;
 }
 await authority();guard();
 return {schema:'atasst-recovery-rest-progress-lab-v1',planSha:packet.planSha,startedAt,next:c.next,total:packet.total,advanced,requests,
  dataWritesAcknowledged:c.next===packet.total,authorityDeferred:packet.authorityDeferred,exactTypedReadbackVerified:false,targetEmptyVerified:false,liveCompletenessVerified:false,operationalRestoreAllowed:false,activationAllowed:false};
}
