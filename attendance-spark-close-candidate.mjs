import {readPinnedAttendanceSource} from './attendance-pinned-source-candidate.mjs';
// Disabled first-closure candidate. Never uses an untrusted cached total as official.
import {createLockedReviewCandidate} from './attendance-locked-review-candidate.mjs';
import {verifyPinnedHistoricalManifestCandidate} from './attendance-historical-manifest-candidate.mjs';
import {readApprovedAnchor} from './attendance-manifest-version-candidate.mjs';
const check=(ok,code)=>{if(!ok)throw Object.assign(Error(code),{code});};
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const decision='ACKNOWLEDGE_ALL_LOCKED_EVIDENCE';
const limit=v=>v.selected_modes.reduce((n,mode)=>n+(mode===1?1:3),0)+(v.selected_modes.some(n=>n!==1)?v.roster_ids.length:0);
export function createSparkCloseCandidate({db,sdk,getUid,sessionValid,enabled=false,activityGate=false,historicalCorrection=false,versionedAnchors=false}={}){
 const {doc,runTransaction,getDocFromServer,serverTimestamp}=sdk??{};
 const review=createLockedReviewCandidate({db,sdk,getUid,sessionValid,enabled});
 const guard=u=>check(enabled===true&&id(u)&&getUid()===u&&sessionValid(u),'CLOSE_NOT_AUTHORIZED');
 const read=s=>{check(s.metadata?.fromCache===false&&s.metadata.hasPendingWrites===false,'UNVERIFIED_READ');return s.exists()?s.data():null;};
 const refs=(m,r)=>[doc(db,'attendanceMeetings',m),doc(db,'attendanceMeetings',m,'attendanceRevisions',r)];
 function binding(m,r,meet,v){
  check(meet?.meeting_id===m&&v?.meeting_id===m&&v.revision_id===r&&v.lock_contract==='spark-lock-v1'&&(v.revision_no===1||(historicalCorrection===true&&activityGate===true&&Number.isSafeInteger(v.revision_no)&&v.revision_no>=2&&v.pinned_source_sha256===v.source_sha256&&id(v.source_revision_id)&&id(v.reopen_job_id)&&id(v.activation_operation_id)&&id(v.activated_by)&&v.activated_at?.toMillis))&&id(v.lock_operation_id)&&v.approved_manifest_day===meet.meeting_date,'CLOSE_CONTRACT_REQUIRED');
 }
 async function readClosed({meetingId:m,revisionId:r}){
  const u=getUid?.();guard(u);check(id(m)&&id(r),'INVALID_CLOSE_REQUEST');
  const [mr,vr]=refs(m,r),[ms,vs]=await Promise.all([getDocFromServer(mr),getDocFromServer(vr)]);guard(u);
  const meet=read(ms),v=read(vs);binding(m,r,meet,v);
  check(meet.latest_finalized_revision_id===r&&v.state==='CLOSED'&&v.official_contract==='spark-locked-v1'&&v.review_decision===decision&&id(v.close_operation_id)&&id(v.closed_by)&&v.closed_at?.toMillis&&Number.isSafeInteger(v.version)&&v.version>=2,'NOT_OFFICIAL_CLOSED');
  const [aa,bb,pp]=await Promise.all([readApprovedAnchor({db,doc,day:meet.meeting_date,pinnedSha:v.approved_manifest_sha256,versioned:versionedAnchors,read:async ref=>read(await getDocFromServer(ref))}),readPinnedAttendanceSource({db,doc,digest:v.source_sha256,read:async ref=>read(await getDocFromServer(ref))}),getDocFromServer(doc(db,'attendanceMeetings',m,'attendanceRevisions',r,'reviewProof',v.lock_operation_id))]);guard(u);
  const a=aa.anchor,batch=bb,p=read(pp);
  check(a?.schema==='spark-approved-day-lab-v1'&&a.date===meet.meeting_date&&a.manifest_sha256===v.approved_manifest_sha256,'APPROVED_MANIFEST_MISSING');
  const h=(await verifyPinnedHistoricalManifestCandidate({batch,meetingDate:meet.meeting_date,meetingType:meet.meeting_type,manifest:a.manifest,pinnedSha:a.manifest_sha256})).manifest;guard(u);
  check(same(h.roster_ids,v.roster_ids)&&same(h.seat_ids,v.seat_ids)&&h.source_sha256===v.source_sha256,'APPROVED_MANIFEST_MISMATCH');
  check(p?.version===v.version-1&&p.lock_operation_id===v.lock_operation_id&&p.source_sha256===v.source_sha256&&p.next_index===limit(v),'CLOSE_PROOF_INCOMPLETE');
  const e=await review.readClosedEvidence({meetingId:m,revisionId:r});guard(u);
  check(e.version===v.version&&e.operationId===v.lock_operation_id&&e.observationReady&&e.totals,'CLOSED_EVIDENCE_INVALID');
  const pinned=JSON.parse(batch.payload_json),names=new Map(pinned.people.map(p=>[p.person_id,p.display_name])),seats=new Map(pinned.seats.map(s=>[s.seat_id,s.kind]));
  const spaceOf=k=>['stage','podium','auxpodium'].includes(k)?'PLATFORM':['left','center','right'].includes(k)?'AUDIENCE':['sound','mic','attendant','eldersOther'].includes(k)?'OTHER_SPACE':null;
  const rows=e.preferredMode===1?null:h.memberships.map(hm=>{
   const status=e.people.get(hm.person_id);check(status&&['IN_PERSON','ZOOM','ABSENT'].includes(status.status),'CLOSED_PERSON_MISSING');
   const display_name=names.get(hm.person_id),position_id=status.seatId??null,space=position_id?spaceOf(seats.get(position_id)):null;
   check(typeof display_name==='string'&&display_name.trim()&&((e.preferredMode===3&&status.status==='IN_PERSON')?!!space:position_id===null),'CLOSED_POSITION_INVALID');
   return {person_id:hm.person_id,display_name,group_id_at_meeting:hm.group_id,membership_id_at_meeting:hm.membership_id,status:status.status,position_id,space,seat_id:space==='AUDIENCE'?position_id:null};
  });
  const [ma,va]=await Promise.all([getDocFromServer(mr),getDocFromServer(vr)]);guard(u);
  const afterM=read(ma),afterV=read(va);check(afterM?.latest_finalized_revision_id===r&&afterV?.state==='CLOSED'&&afterV.version===v.version&&afterV.close_operation_id===v.close_operation_id,'CLOSED_CHANGED');
  return {state:'CLOSED',official:true,meetingId:m,revisionId:r,meetingDate:meet.meeting_date,meetingType:meet.meeting_type,version:v.version,operationId:v.close_operation_id,preferredMode:e.preferredMode,totals:e.totals,regular:e.regular,guest:e.guest,zones:e.zones,rows,discrepancies:e.discrepancies};
 }
 async function close({meetingId:m,revisionId:r,version,lockOperationId,closeOperationId,acknowledgeAll=false}){
  const u=getUid?.();guard(u);
  check(id(m)&&id(r)&&id(lockOperationId)&&id(closeOperationId)&&Number.isSafeInteger(version)&&version>0&&acknowledgeAll===true,'CLOSE_CONFIRMATION_REQUIRED');
  const [mr,vr]=refs(m,r);
  // A complete immutable proof is checked by Rules. Review here also detects
  // malformed privileged data and requires an explicit user acknowledgement.
  const initial=read(await getDocFromServer(vr));guard(u);
  if(initial?.state==='CLOSED'){
   check(initial.close_operation_id===closeOperationId&&initial.closed_by===u&&initial.lock_operation_id===lockOperationId&&initial.version===version+1,'STALE_CLOSE');
   return readClosed({meetingId:m,revisionId:r});
  }
  const e=await review.readLocked({meetingId:m,revisionId:r});guard(u);
  check(e.version===version&&e.operationId===lockOperationId&&e.observationReady&&e.totals,'CLOSE_REVIEW_INCOMPLETE');
  await runTransaction(db,async tx=>{
   guard(u);const [ms,vs]=await Promise.all([tx.get(mr),tx.get(vr)]),meet=ms.exists()?ms.data():null,v=vs.exists()?vs.data():null;binding(m,r,meet,v);
   if(v.state==='CLOSED'){
    check(meet.latest_finalized_revision_id===r&&v.version===version+1&&v.lock_operation_id===lockOperationId&&v.close_operation_id===closeOperationId&&v.closed_by===u,'STALE_CLOSE');return;
   }
   check(v.state==='LOCKED_REVIEW'&&v.version===version&&v.lock_operation_id===lockOperationId&&meet.active_revision_id===r&&(v.revision_no===1?meet.latest_finalized_revision_id===null:meet.latest_finalized_revision_id===v.source_revision_id)&&meet.pending_revision_id===null,'STALE_CLOSE');
   if(activityGate){const gr=doc(db,'sparkSourceActivity','current'),gs=await tx.get(gr),g=gs.exists()?gs.data():null;check(g?.schema==='spark-source-activity-v1'&&g.active_meeting_id===m&&g.active_revision_id===r&&Number.isSafeInteger(g.version),'SOURCE_ACTIVITY_MISMATCH');guard(u);tx.update(gr,{active_meeting_id:null,active_revision_id:null,version:g.version+1});}
   guard(u);tx.update(vr,{state:'CLOSED',version:version+1,official_contract:'spark-locked-v1',closed_at:serverTimestamp(),closed_by:u,close_operation_id:closeOperationId,review_decision:decision});
   tx.update(mr,{latest_finalized_revision_id:r});
  });
  try{const out=await readClosed({meetingId:m,revisionId:r});check(out.version===version+1&&out.operationId===closeOperationId,'CLOSE_COMMIT_UNKNOWN');return out;}
  catch{throw Object.assign(Error('CLOSE_COMMIT_UNKNOWN'),{code:'CLOSE_COMMIT_UNKNOWN'});}
 }
 return Object.freeze({close,readClosed});
}
