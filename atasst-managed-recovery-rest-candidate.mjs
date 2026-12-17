// Loopback-only recovery client. No trusted bootstrap or operational authority.
// A new invocation reconstructs the packet from the same verified archive
// and uses the server checkpoint, never a local progress counter.
import {prepareRecoveryTicketPacketLab,buildRecoveryRestCommitLab} from './atasst-managed-recovery-ticket-candidate.mjs';
const project='demo-atasst-recovery-authority',root='projects/'+project+'/databases/(default)/documents',api='http://127.0.0.1:8080/v1/';
const check=(v,c)=>{if(!v)throw Error(c)};
const keys=(o)=>Object.keys(o??{}).sort().join('|');
const text=(o,k)=>o?.[k]?.stringValue,integer=(o,k)=>o?.[k]?.integerValue;
const date=(x)=>typeof x==='string'&&Number.isFinite(Date.parse(x))?Date.parse(x):NaN;
export async function advanceRecoveryRestLab({ticketOptions,getToken,stillCurrent=()=>true,fetcher=globalThis.fetch,confirmed=false,maxSteps=5,verifyReadback=false,readbackStart=0,maxReadback=100}={}){
 check(confirmed===true&&ticketOptions?.planOptions?.targetProject===project&&typeof getToken==='function'&&typeof fetcher==='function','RECOVERY_REST_DEMO_ONLY');
 check(typeof verifyReadback==='boolean'&&Number.isSafeInteger(readbackStart)&&readbackStart>=0&&Number.isSafeInteger(maxReadback)&&maxReadback>=1&&maxReadback<=100,'RECOVERY_REST_VERIFY_FLAG');
 check(Number.isSafeInteger(maxSteps)&&maxSteps>=1&&maxSteps<=10,'RECOVERY_REST_STEP_LIMIT');
 const guard=()=>check(stillCurrent(),'RECOVERY_REST_SESSION_CHANGED');guard();
 const packet=await prepareRecoveryTicketPacketLab({...ticketOptions,confirmed:true,stillCurrent});guard();
 check(!verifyReadback||readbackStart<packet.total,'RECOVERY_REST_READBACK_RANGE');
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
 // Verification is a read-only invocation: never advance replay implicitly.
 if(verifyReadback)check(c.next===packet.total,'RECOVERY_REST_READBACK_NOT_READY');
 while(!verifyReadback&&c.next<packet.total&&advanced<maxSteps){
  const before=c,body=buildRecoveryRestCommitLab(packet,before.next);
  // Compare-and-set the exact read cursor version, in addition to the
  // server rule binding the immutable ticket and the create-only target.
  body.writes[1].currentDocument={updateTime:before.updateTime};
  const reply=await request(':commit',body);
  check(Array.isArray(reply.writeResults)&&reply.writeResults.length===2,'RECOVERY_REST_ACK_UNKNOWN');
  c=await cursor();check(c.next===before.next+1,'RECOVERY_REST_CURSOR_MOVED');advanced++;
 }
 await authority();guard();
 let verifiedCount=0,verifiedWindow=null;
 if(verifyReadback){
  check(c.next===packet.total,'RECOVERY_REST_READBACK_NOT_READY');
  const before=c;
  const end=Math.min(readbackStart+maxReadback,packet.total);
  for(const t of packet.tickets.slice(readbackStart,end)){
   const name=t.fields.target.referenceValue;
   check(name.startsWith(root+'/'),'RECOVERY_REST_READBACK_PATH');
   const path=name.slice(root.length+1).split('/').map(encodeURIComponent).join('/');
   const d=await request('/'+path);
   check(d.name===name&&canonicalFields(d.fields??{})===canonicalFields(t.fields.payload.mapValue.fields),'RECOVERY_REST_READBACK_MISMATCH');
   verifiedCount++;
  }
  await authority();const after=await cursor();
  check(after.next===before.next&&after.updateTime===before.updateTime,'RECOVERY_REST_READBACK_CURSOR_CHANGED');
  verifiedWindow={archiveSha:packet.archiveSha,planSha:packet.planSha,targetProject:project,checkpointUpdateTime:before.updateTime,start:readbackStart,endExclusive:end,total:packet.total,verifiedCount,localEvidenceOnly:true};
 }
 return {schema:'atasst-recovery-rest-progress-lab-v1',planSha:packet.planSha,startedAt,next:c.next,total:packet.total,advanced,requests,
  dataWritesAcknowledged:c.next===packet.total,authorityDeferred:packet.authorityDeferred,exactTypedReadbackVerified:verifyReadback&&readbackStart===0&&verifiedCount===packet.total,verifiedCount,verifiedWindow,readbackScope:'EXPECTED_ORDINARY_DOCUMENTS_ONLY',targetInventoryVerified:false,originalNumericTypeCompletenessVerified:false,targetEmptyVerified:false,liveCompletenessVerified:false,operationalRestoreAllowed:false,activationAllowed:false};
}

// Compare typed REST payloads without losing int64 or timestamp precision.
// Equivalent protobuf JSON empty containers and UTC fraction padding normalize.
// This compares the compiled ticket, not unknowable legacy number provenance.
export function canonicalFields(fields){
 check(fields&&typeof fields==='object'&&!Array.isArray(fields),'RECOVERY_REST_READBACK_FIELDS');
 return JSON.stringify(Object.keys(fields).sort().map(k=>[k,normalize(fields[k],0)]));
}
function normalize(v,depth){
 check(depth<=40&&v&&typeof v==='object'&&Object.keys(v).length===1,'RECOVERY_REST_READBACK_TYPE');
 const [k,x]=Object.entries(v)[0];
 const map=f=>{check(f&&typeof f==='object'&&!Array.isArray(f),'RECOVERY_REST_READBACK_MAP');return Object.keys(f).sort().map(n=>[n,normalize(f[n],depth+1)]);};
 switch(k){
 case 'nullValue':check(x===null||x==='NULL_VALUE','RECOVERY_REST_READBACK_NULL');return [k];
 case 'booleanValue':check(typeof x==='boolean','RECOVERY_REST_READBACK_BOOL');return [k,x];
 case 'stringValue':case 'bytesValue':case 'referenceValue':check(typeof x==='string','RECOVERY_REST_READBACK_STRING');return [k,x];
 case 'integerValue':check(typeof x==='string'&&/^-?(0|[1-9]\d*)$/.test(x),'RECOVERY_REST_READBACK_INT');return [k,x];
 case 'doubleValue':check(typeof x==='number'||['NaN','Infinity','-Infinity'].includes(x),'RECOVERY_REST_READBACK_DOUBLE');return [k,Object.is(x,-0)?'-0':String(x)];
 case 'timestampValue':{const m=typeof x==='string'&&/^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{1,9}))?Z$/.exec(x);check(m&&Number.isFinite(Date.parse(m[1]+'Z')),'RECOVERY_REST_READBACK_TIME');return [k,m[1],(m[2]??'').padEnd(9,'0')];}
 case 'geoPointValue':check(x&&typeof x==='object'&&Number.isFinite(x.latitude??0)&&Number.isFinite(x.longitude??0),'RECOVERY_REST_READBACK_GEO');return [k,x.latitude??0,x.longitude??0];
 case 'arrayValue':check(x&&Array.isArray(x.values??[]),'RECOVERY_REST_READBACK_ARRAY');return [k,(x.values??[]).map(y=>normalize(y,depth+1))];
 case 'mapValue':check(x&&typeof x==='object','RECOVERY_REST_READBACK_MAP');return [k,map(x.fields??{})];
 default:throw Error('RECOVERY_REST_READBACK_UNSUPPORTED');
 }
}
