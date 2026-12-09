// A increment 4: publish source/talk while fenced, verify typed materialization,
// commit immutable receipt/epoch, and release only after server readback.
// Demo only. No normal write paths are opened before final release.
import {sealMaintenanceIntent} from './atasst-maintenance-fence-candidate.mjs';
import {sealRosterMaterialization} from './atasst-roster-materialization-candidate.mjs';
import {rosterApplyContract} from './atasst-roster-apply-candidate.mjs';
import {decodeTalk,preserveTalk} from './atasst-spark-weekend-commit-candidate.mjs';
import './real-source-103.js';
const check=(x,c)=>{if(!x)throw Error(c)};
const stable=x=>x&&typeof x.toMillis==='function'?x.toMillis():Array.isArray(x)?x.map(stable):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
const same=(a,b)=>JSON.stringify(stable(a))===JSON.stringify(stable(b));
const hash=async x=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(x))),b=>b.toString(16).padStart(2,'0')).join('');
const stamp='SERVER_COMMIT_TIMESTAMP',times=new Set(['valid_from','valid_to','updated_at','created_at']);
const match=(a,b)=>a&&Object.entries(b).every(([k,v])=>same(a[k],v));
const idle=g=>g?.schema==='spark-source-activity-v1'&&g.active_meeting_id===null&&g.active_revision_id===null;
export function createRosterPublicationCandidate({db,sdk,session,canWrite=()=>true,enabled=false}={}){
 check(enabled===true&&db?.app?.options?.projectId==='demo-atasst-draft-010','ROSTER_PUBLICATION_DEMO_ONLY');
 const ref=(...p)=>sdk.doc(db,...p),fence=ref('maintenanceFence','current'),source=ref('sourceImportState','current'),talk=ref('publicTalkState','current'),epoch=ref('sparkMembershipEpoch','current'),gate=ref('sparkSourceActivity','current'),job=j=>ref('maintenanceJobs',j),state=j=>ref('maintenanceRosterState',j),receipt=j=>ref('maintenanceRosterReceipts',j),batch=h=>ref('sourceImportBatches',h),talkBatch=h=>ref('publicTalkVersionBatches',h),catalog=ref('publicTalkCatalogAnchor','current'),event=v=>ref('publicTalkCommitEvents',String(v));
 const guard=g=>check(g?.uid&&g.same()&&canWrite(),'ROSTER_PUBLICATION_SESSION');
 const data=s=>s.exists()?s.data():null;
 const read=async(g,r)=>{guard(g);const s=await sdk.getDocFromServer(r);guard(g);check(s.metadata.fromCache===false&&s.metadata.hasPendingWrites===false,'ROSTER_PUBLICATION_SERVER_REQUIRED');return data(s);};
 async function load(){
  const g=session(),f=await read(g,fence);check(f?.actorUid===g.uid&&['APPLYING','VERIFYING'].includes(f.phase),'ROSTER_PUBLICATION_NOT_OWNED');
  const [a,c]=await Promise.all([read(g,job(f.jobId)),read(g,state(f.jobId))]);check(a?.actorUid===g.uid&&typeof a.payloadJson==='string'&&await hash(a.payloadJson)===a.planSha&&c?.next===5,'ROSTER_PUBLICATION_STEPS_INCOMPLETE');
  const plan=JSON.parse(a.payloadJson),intent=await sealMaintenanceIntent(plan),packet=await sealRosterMaterialization(plan),contract=await rosterApplyContract(plan);
  check(match(a,intent)&&match(c,contract)&&c.next===5,'ROSTER_PUBLICATION_PLAN_CHANGED');
  const again=await read(g,fence);check(again?.phase===f.phase&&again.version===f.version&&again.jobId===f.jobId,'ROSTER_PUBLICATION_FENCE_CHANGED');
  return {g,f,a,c,plan,packet,p:packet.publication};
 }
 function eventFor(x){const {a,p,g}=x;return {schema:'atasst-reference-rebind-v1',previous_source_sha256:a.sourceSha,previous_source_revision:a.sourceRevision,source_sha256:p.sourceRaw.sha256,source_revision:p.sourceRevision,previous_talk_sha256:a.talkSha,previous_talk_revision:a.talkRevision,talk_sha256:p.talkSha,talk_revision:p.talkRevision,activity_version:a.activityVersion,operation_id:a.jobId,actor:g.uid};}
 function receiptFor(x){const {a,c,p,g}=x;return {schema:'atasst-roster-maintenance-receipt-v1',jobId:a.jobId,actorUid:g.uid,kind:a.kind,planSha:a.planSha,rootHash:c.rootHash,publicationSha:c.publicationSha,sourceSha:p.sourceRaw.sha256,sourceRevision:p.sourceRevision,talkSha:p.talkSha,talkRevision:p.talkRevision,membershipEpoch:p.membershipEpoch,controlRevision:c.controlAfter};}
 const fenceMatch=(f,x,phase)=>f?.jobId===x.f.jobId&&f.actorUid===x.g.uid&&f.version===x.f.version&&f.phase===phase;
 function sourceMatch(raw,expected){return match(raw,{schema:expected.schema,sha256:expected.sha256,payload_json:expected.payload_json});}
 async function publish({confirmed=false}={}){
  check(confirmed===true,'ROSTER_PUBLICATION_CONFIRMATION');const x=await load(),{g,f,a,c,p}=x;
  if(f.phase==='VERIFYING')return {phase:'VERIFYING',jobId:f.jobId,replayed:true};
  const nr=batch(p.sourceRaw.sha256),ev=event(p.talkRevision),oldRaw=await read(g,batch(a.sourceSha)),traw=await read(g,talkBatch(a.talkSha));
  const before=await AtRealSource103.decode(oldRaw),next=await AtRealSource103.decode(p.sourceRaw),talkData=await decodeTalk(traw);
  check(oldRaw.sha256===a.sourceSha&&traw.sha256===a.talkSha&&same(next.people.find(y=>y.person_id===c.personId),x.plan.personAfter),'ROSTER_PUBLICATION_RAW_MISMATCH');
  preserveTalk(talkData,talkData,next,a.jobId);guard(g);
  await sdk.runTransaction(db,async tx=>{
   guard(g);const [fp,cp,sp,tp,ep,gp,cat,np,evp]=await Promise.all([fence,state(a.jobId),source,talk,epoch,gate,catalog,nr,ev].map(r=>tx.get(r))).then(v=>v.map(data));
   check(fenceMatch(fp,x,'APPLYING')&&cp?.next===5&&cp.planSha===a.planSha&&sp?.sha256===a.sourceSha&&sp.revision===a.sourceRevision&&tp?.sha256===a.talkSha&&tp.revision===a.talkRevision&&tp.source_sha256===a.sourceSha&&tp.source_revision===a.sourceRevision&&ep?.version===a.membershipEpoch&&idle(gp)&&gp.version===a.activityVersion&&cat?.sha256===tp.catalog_sha256&&evp===null,'ROSTER_PUBLICATION_STALE');
   if(np)check(sourceMatch(np,p.sourceRaw),'ROSTER_PUBLICATION_EXISTING_HASH_MISMATCH');
   const ts=sdk.serverTimestamp();
   if(!np)tx.set(nr,{...p.sourceRaw,created_by:g.uid,created_at:ts});
   tx.update(source,{sha256:p.sourceRaw.sha256,revision:p.sourceRevision,updated_by:g.uid,updated_at:ts});
   tx.update(talk,{...tp,source_sha256:p.sourceRaw.sha256,source_revision:p.sourceRevision,revision:p.talkRevision,updated_by:g.uid,updated_at:ts});
   tx.set(ev,{...eventFor(x),at:ts});
   tx.update(fence,{phase:'VERIFYING',version:f.version+1,updatedAt:ts});
  });
  const v=await load();check(v.f.phase==='VERIFYING','ROSTER_PUBLICATION_UNCONFIRMED');return {phase:'VERIFYING',jobId:v.f.jobId};
 }
 async function verify(x){
  const {g,a,p,packet}=x;check(x.f.phase==='VERIFYING','ROSTER_PUBLICATION_NOT_VERIFIED');
  const [sp,tp,raw,traw,cat,ev,ep,gp,rc,...rows]=await Promise.all([source,talk,batch(p.sourceRaw.sha256),talkBatch(p.talkSha),catalog,event(p.talkRevision),epoch,gate,receipt(a.jobId),...packet.steps.map(s=>ref(...s.path.split('/')))].map(r=>read(g,r)));
  check(sp?.sha256===p.sourceRaw.sha256&&sp.revision===p.sourceRevision&&tp?.sha256===p.talkSha&&tp.revision===p.talkRevision&&tp.source_sha256===sp.sha256&&tp.source_revision===sp.revision&&cat?.sha256===tp.catalog_sha256&&traw?.catalog_sha256===cat.sha256&&sourceMatch(raw,p.sourceRaw)&&match(ev,eventFor(x))&&idle(gp)&&gp.version===a.activityVersion,'ROSTER_PUBLICATION_READBACK');
  await AtRealSource103.decode(raw);await decodeTalk(traw);
  for(let i=0;i<rows.length;i++){
   const step=packet.steps[i],v=rows[i],expected=step.action==='CREATE'?step.after:{...step.before,...step.after};
   check(v&&Object.entries(expected).every(([k,w])=>times.has(k)&&w===stamp?v[k]&&typeof v[k].toMillis==='function':same(v[k],w))&&(step.action!=='CREATE'||Object.keys(v).length===Object.keys(expected).length),'ROSTER_PUBLICATION_TYPED_READBACK');
  }
  check(ep?.schema==='spark-membership-epoch-v1'&&((ep.version===a.membershipEpoch&&rc===null)||(ep.version===p.membershipEpoch&&ep.last_correction_id===a.jobId&&match(rc,receiptFor(x)))),'ROSTER_PUBLICATION_RECEIPT_STATE');
  const f=await read(g,fence);check(fenceMatch(f,x,'VERIFYING'),'ROSTER_PUBLICATION_FENCE_CHANGED');
  return {receipt:rc,epoch:ep};
 }
 async function finish({confirmed=false}={}){
  check(confirmed===true,'ROSTER_PUBLICATION_FINISH_CONFIRMATION');const x=await load(),{g,a,p}=x;
  let v=await verify(x);
  if(!v.receipt){
   await sdk.runTransaction(db,async tx=>{
    guard(g);const [fp,ep,rc]=await Promise.all([fence,epoch,receipt(a.jobId)].map(r=>tx.get(r))).then(z=>z.map(data));
    check(fenceMatch(fp,x,'VERIFYING')&&ep?.version===a.membershipEpoch&&rc===null,'ROSTER_PUBLICATION_RECEIPT_STALE');
    tx.update(epoch,{version:p.membershipEpoch,last_correction_id:a.jobId});
    tx.set(receipt(a.jobId),{...receiptFor(x),at:sdk.serverTimestamp()});
   });
   v=await verify(x);
  }
  check(match(v.receipt,receiptFor(x))&&v.epoch.version===p.membershipEpoch,'ROSTER_PUBLICATION_FINAL_READBACK');
  await sdk.runTransaction(db,async tx=>{
   guard(g);const [fp,ep,rc]=await Promise.all([fence,epoch,receipt(a.jobId)].map(r=>tx.get(r))).then(z=>z.map(data));
   check(fenceMatch(fp,x,'VERIFYING')&&ep?.version===p.membershipEpoch&&ep.last_correction_id===a.jobId&&match(rc,receiptFor(x)),'ROSTER_PUBLICATION_RELEASE_STALE');
   tx.set(fence,{schema:'atasst-maintenance-fence-v1',phase:'IDLE',version:fp.version+1,jobId:null,actorUid:null,updatedAt:sdk.serverTimestamp()});
  });
  const f=await read(g,fence),s=await read(g,source),t=await read(g,talk),e=await read(g,epoch);
  check(f?.phase==='IDLE'&&s?.sha256===p.sourceRaw.sha256&&s.revision===p.sourceRevision&&t?.sha256===p.talkSha&&t.revision===p.talkRevision&&e?.version===p.membershipEpoch,'ROSTER_PUBLICATION_RELEASE_UNCONFIRMED');
  return {confirmed:true,jobId:a.jobId,phase:'IDLE',sourceRevision:p.sourceRevision,talkRevision:p.talkRevision,membershipEpoch:p.membershipEpoch};
 }
 return Object.freeze({publish,finish});
}
