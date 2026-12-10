// Approved A: common maintenance fence candidate, isolated only.
// This first increment supports a reviewed, cancelable reservation before any
// materialization. No partial writes, automatic expiry, or unlock after start.
const check=(v,c)=>{if(!v)throw Error(c)};
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,90}$/.test(x);
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const rev=x=>Number.isSafeInteger(x)&&x>=0;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const hash=async x=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(x))),b=>b.toString(16).padStart(2,'0')).join('');
const idle=x=>x?.schema==='spark-source-activity-v1'&&rev(x.version)&&x.active_meeting_id===null&&x.active_revision_id===null;
const neutral=x=>x===null||x?.schema==='atasst-maintenance-fence-v1'&&rev(x.version)&&x.phase==='IDLE'&&x.jobId===null&&x.actorUid===null;
export async function sealMaintenanceIntent(plan){
 check(plan?.schema==='atasst-roster-lifecycle-preview-v1'&&id(plan.operationId)&&id(plan.actorUid)&&['REGISTER_PERSON','TRANSFER_CURRENT_GROUP'].includes(plan.kind)&&plan.writes===0&&plan.operationalWriteAllowed===false,'MAINTENANCE_REVIEWED_PLAN_REQUIRED');
 const x=plan.expected,n=plan.next;
 check(sha(x?.sourceSha)&&rev(x.sourceRevision)&&x.sourceRevision>0&&sha(x.talkSha)&&rev(x.talkRevision)&&x.talkRevision>0&&rev(x.membershipEpoch)&&rev(x.activityVersion)&&sha(n?.sourceRaw?.sha256)&&n.sourceRevision===x.sourceRevision+1&&n.talkSha===x.talkSha&&n.talkRevision===x.talkRevision+1&&n.membershipEpoch===x.membershipEpoch+1,'MAINTENANCE_PLAN_BINDING');
 const payloadJson=JSON.stringify(plan);
 check(new TextEncoder().encode(payloadJson).length<=400000&&await hash(n.sourceRaw.payload_json)===n.sourceRaw.sha256,'MAINTENANCE_PLAN_CAPACITY_OR_HASH');
 return {schema:'atasst-maintenance-intent-v1',jobId:plan.operationId,actorUid:plan.actorUid,kind:plan.kind,planSha:await hash(payloadJson),payloadJson,sourceSha:x.sourceSha,sourceRevision:x.sourceRevision,talkSha:x.talkSha,talkRevision:x.talkRevision,membershipEpoch:x.membershipEpoch,activityVersion:x.activityVersion};
}
export function createMaintenanceFenceCandidate({db,sdk,session,canWrite=()=>true,enabled=false}={}){
 check(enabled===true&&db?.app?.options?.projectId==='demo-atasst-draft-010','MAINTENANCE_DEMO_ONLY');
 const ref=(...p)=>sdk.doc(db,...p),fence=ref('maintenanceFence','current'),source=ref('sourceImportState','current'),talk=ref('publicTalkState','current'),epoch=ref('sparkMembershipEpoch','current'),activity=ref('sparkSourceActivity','current'),cursor=ref('phonePreparationState','bootstrap');
 const guard=g=>check(g?.uid&&g.same()&&canWrite(),'MAINTENANCE_SESSION_OR_BUSY');
 const data=s=>s.exists()?s.data():null;
 async function read(g,r){guard(g);const s=await sdk.getDocFromServer(r);guard(g);check(!s.metadata.fromCache&&!s.metadata.hasPendingWrites,'MAINTENANCE_SERVER_REQUIRED');return data(s);}
 async function status(){const g=session();const f=await read(g,fence);if(neutral(f))return {phase:'IDLE',version:f?.version??0};check(f?.schema==='atasst-maintenance-fence-v1'&&id(f.jobId)&&id(f.actorUid)&&rev(f.version)&&['REVIEWED','APPLYING','VERIFYING'].includes(f.phase),'MAINTENANCE_FENCE_INVALID');return {phase:f.phase,version:f.version,jobId:f.jobId,owned:f.actorUid===g.uid};}
 async function acquire(plan,{confirmed=false}={}){
  const g=session();guard(g);check(confirmed===true&&plan?.actorUid===g.uid,'MAINTENANCE_CONFIRMATION_REQUIRED');
  const a=await sealMaintenanceIntent(plan),job=ref('maintenanceJobs',a.jobId);
  await sdk.runTransaction(db,async tx=>{
   guard(g);const [f,j,s,t,e,h,c]=await Promise.all([fence,job,source,talk,epoch,activity,cursor].map(p=>tx.get(p))).then(v=>v.map(data));
   check(neutral(f)&&j===null&&c?.ready===true&&idle(h)&&h.version===a.activityVersion&&s?.sha256===a.sourceSha&&s.revision===a.sourceRevision&&t?.sha256===a.talkSha&&t.revision===a.talkRevision&&t.source_sha256===s.sha256&&t.source_revision===s.revision&&e?.schema==='spark-membership-epoch-v1'&&e.version===a.membershipEpoch,'MAINTENANCE_STALE_OR_ACTIVE');
   guard(g);tx.set(job,{...a,createdAt:sdk.serverTimestamp()});tx.set(fence,{schema:'atasst-maintenance-fence-v1',phase:'REVIEWED',version:(f?.version??0)+1,jobId:a.jobId,actorUid:g.uid,updatedAt:sdk.serverTimestamp()});
  });
  return resume();
 }
 async function resume(){
  const g=session();guard(g);const f=await read(g,fence);check(f?.phase==='REVIEWED'&&f.actorUid===g.uid,'MAINTENANCE_NOT_OWNED_OR_STARTED');
  const a=await read(g,ref('maintenanceJobs',f.jobId));check(a?.actorUid===g.uid&&a.jobId===f.jobId&&typeof a.payloadJson==='string'&&await hash(a.payloadJson)===a.planSha,'MAINTENANCE_JOB_INTEGRITY');
  const plan=JSON.parse(a.payloadJson),expected=await sealMaintenanceIntent(plan);
  check(Object.entries(expected).every(([k,v])=>same(a[k],v)),'MAINTENANCE_JOB_CHANGED');
  const again=await read(g,fence);check(again?.jobId===f.jobId&&again.version===f.version&&again.phase===f.phase,'MAINTENANCE_FENCE_CHANGED');
  return {phase:f.phase,version:f.version,jobId:f.jobId,plan,materialized:0};
 }
 async function cancelBeforeStart(jobId,{confirmed=false}={}){
  const g=session();guard(g);check(confirmed===true&&id(jobId),'MAINTENANCE_CANCEL_CONFIRMATION');
  await sdk.runTransaction(db,async tx=>{
   guard(g);const f=data(await tx.get(fence));check(f?.phase==='REVIEWED'&&f.jobId===jobId&&f.actorUid===g.uid,'MAINTENANCE_CANCEL_FORBIDDEN');
   tx.set(fence,{schema:'atasst-maintenance-fence-v1',phase:'IDLE',version:f.version+1,jobId:null,actorUid:null,updatedAt:sdk.serverTimestamp()});
  });
  const f=await status();check(f.phase==='IDLE','MAINTENANCE_CANCEL_UNCONFIRMED');return f;
 }
 return Object.freeze({status,acquire,resume,cancelBeforeStart});
}
