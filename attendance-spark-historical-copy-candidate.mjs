import {readPinnedAttendanceSource} from './attendance-pinned-source-candidate.mjs';
// Disabled Spark historical copy experiment. Begin and copy only.
// Activation is isolated; it never replaces the old official pointer.
import {planSparkHistoricalReopen} from './attendance-spark-reopen-plan-candidate.mjs';
import {readApprovedAnchor} from './attendance-manifest-version-candidate.mjs';
const check=(v,c)=>{if(!v)throw Object.assign(Error(c),{code:c})};
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
const integer=x=>Number.isSafeInteger(x)&&x>=0;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function steps(v){
 const modes=v.selected_modes,ids=v.roster_ids;
 return [...modes.map(n=>({kind:'aggregate',mode:'mode'+n})),...[2,3].filter(n=>modes.includes(n)).flatMap(n=>ids.map(person=>({kind:'person',mode:'mode'+n,person})))];
}
export function createSparkHistoricalCopyCandidate({db,sdk,getUid,sessionValid,enabled=false,attemptTracking=false,versionedAnchors=false}={}){
 const {doc,runTransaction,getDocFromServer,serverTimestamp}=sdk??{};
 const guard=u=>check(enabled===true&&id(u)&&getUid()===u&&sessionValid(u),'REOPEN_NOT_AUTHORIZED');
 const verified=s=>{check(s.metadata?.fromCache===false&&s.metadata.hasPendingWrites===false,'REOPEN_UNVERIFIED_READ');return s.exists()?s.data():null};
 const root=(m,r)=>['attendanceMeetings',m,'attendanceRevisions',r];
 const refs=(m,r)=>({meeting:doc(db,'attendanceMeetings',m),target:doc(db,...root(m,r)),job:doc(db,...root(m,r),'reopenCopy','current'),gate:doc(db,'sparkSourceActivity','current')});
 const obs=(m,r,step)=>doc(db,...root(m,r),'modeObservations',step.mode,...(step.kind==='person'?['items',step.person]:[]));
 const lock=(m,r,s)=>doc(db,...root(m,r),'modeObservations','mode3','seatLocks',s);
 const read=async(u,r)=>{guard(u);const d=verified(await getDocFromServer(r));guard(u);return d;};
 function validate(m,r,op,meet,target,job,gate){
  check(meet?.meeting_id===m&&meet.pending_revision_id===r&&meet.active_revision_id===meet.latest_finalized_revision_id&&meet.latest_finalized_revision_id===target?.source_revision_id&&target?.meeting_id===m&&target.revision_id===r&&target.state==='COPY_IN_PROGRESS'&&target.reopen_operation_id===op&&target.reopen_job_id===op,'REOPEN_POINTER_CHANGED');
  check(gate?.schema==='spark-source-activity-v1'&&gate.active_meeting_id===m&&gate.active_revision_id===r,'REOPEN_ACTIVITY_CHANGED');
  check(job?.schema==='spark-reopen-copy-v1'&&job.operation_id===op&&job.source_revision_id===target.source_revision_id&&job.total===steps(target).length&&integer(job.next_index)&&job.next_index<=job.total,'REOPEN_CURSOR_INVALID');
  return steps(target);
 }
 async function inspect({meetingId:m,revisionId:r,operationId:op}){
  const u=getUid?.();guard(u);check(id(m)&&id(r)&&id(op),'INVALID_REOPEN_REQUEST');
  const x=refs(m,r),[meet,v,j,g]=await Promise.all([x.meeting,x.target,x.job,x.gate].map(ref=>read(u,ref)));
  validate(m,r,op,meet,v,j,g);return {state:'COPY_IN_PROGRESS',nextIndex:j.next_index,total:j.total,copyComplete:j.next_index===j.total,sourceRevisionId:j.source_revision_id,activationAllowed:false};
 }
 async function begin({meetingId:m,sourceRevisionId:old,targetRevisionId:r,operationId:op,confirmed=false}){
  const u=getUid?.();guard(u);check(confirmed===true&&id(m)&&id(old)&&id(r)&&id(op),'REOPEN_CONFIRMATION_REQUIRED');
  const x=refs(m,r),oldRef=doc(db,...root(m,old));
  await runTransaction(db,async tx=>{
   guard(u);const [ms,vs,js,gs,os]=await Promise.all([x.meeting,x.target,x.job,x.gate,oldRef].map(ref=>tx.get(ref)));
   const meet=ms.data(),closed=os.data(),gate=gs.data();
   if(vs.exists()||js.exists()){validate(m,r,op,meet,vs.data(),js.data(),gate);check(vs.data().source_revision_id===old,'REOPEN_REPLAY_CONFLICT');return;}
   check(closed?.revision_id===old&&closed.state==='CLOSED','OFFICIAL_CLOSED_REQUIRED');
   const [as,bs,ps]=await Promise.all([readApprovedAnchor({db,doc,day:meet.meeting_date,pinnedSha:closed.approved_manifest_sha256,versioned:versionedAnchors,read:async ref=>{const s=await tx.get(ref);return s.exists()?s.data():null;}}),readPinnedAttendanceSource({db,doc,digest:closed.source_sha256,read:async ref=>{const s=await tx.get(ref);return s.exists()?s.data():null;}}),tx.get(doc(db,...root(m,old),'reviewProof',closed.lock_operation_id))]);
   const previousId=meet.latest_attempt_revision_id??old,previousAttempt=previousId===old?null:(await tx.get(doc(db,...root(m,previousId)))).data();
   const plan=await planSparkHistoricalReopen({meeting:meet,closed,anchor:as.anchor,batch:bs,proof:ps.data(),activity:gate,targetRevisionId:r,operationId:op,previousAttempt,attemptTracking,confirmed:true});
   guard(u);tx.update(x.meeting,plan.meetingPatch);tx.update(x.gate,plan.activityPatch);tx.set(x.target,plan.target);
   tx.set(x.job,{schema:'spark-reopen-copy-v1',operation_id:op,source_revision_id:old,total:steps(plan.target).length,next_index:0,updated_by:u,updated_at:serverTimestamp()});
  });
  try{return await inspect({meetingId:m,revisionId:r,operationId:op})}catch{throw Error('REOPEN_BEGIN_COMMIT_UNKNOWN')}
 }
 async function advance({meetingId:m,revisionId:r,operationId:op,expectedIndex}){
  const u=getUid?.();guard(u);check(id(m)&&id(r)&&id(op)&&integer(expectedIndex),'INVALID_REOPEN_COPY_REQUEST');
  const x=refs(m,r);
  const result=await runTransaction(db,async tx=>{
   guard(u);const [ms,vs,js,gs]=await Promise.all([x.meeting,x.target,x.job,x.gate].map(ref=>tx.get(ref)));
   const v=vs.data(),j=js.data(),list=validate(m,r,op,ms.data(),v,j,gs.data());
   check(j.next_index===expectedIndex,'STALE_REOPEN_CURSOR');if(expectedIndex===j.total)return expectedIndex;
   const step=list[expectedIndex],old=j.source_revision_id,src=obs(m,old,step),dest=obs(m,r,step),[ss,ds]=await Promise.all([tx.get(src),tx.get(dest)]);
   check(ss.exists()&&!ds.exists(),'REOPEN_COPY_OBSERVATION_MISSING_OR_EXISTS');const data=ss.data();
   check(data.source_sha256===v.source_sha256,'REOPEN_COPY_SOURCE_MISMATCH');
   let seat=null,seatData=null;
   if(step.kind==='person'&&step.mode==='mode3'&&data.position_id!==null){
    seat=lock(m,r,data.position_id);const [ls,ld]=await Promise.all([tx.get(lock(m,old,data.position_id)),tx.get(seat)]);
    check(ls.exists()&&!ld.exists()&&ls.data().person_id===step.person&&ls.data().position_id===data.position_id&&ls.data().source_sha256===v.source_sha256,'REOPEN_COPY_SEAT_MISMATCH');seatData=ls.data();
   }
   guard(u);tx.set(dest,data);if(seat)tx.set(seat,seatData);
   tx.update(x.job,{next_index:expectedIndex+1,updated_by:u,updated_at:serverTimestamp()});return expectedIndex+1;
  });
  try{const fresh=await inspect({meetingId:m,revisionId:r,operationId:op});check(fresh.nextIndex===result,'REOPEN_COPY_COMMIT_UNKNOWN');return fresh;}catch{throw Error('REOPEN_COPY_COMMIT_UNKNOWN')}
 }
 async function activate({meetingId:m,revisionId:r,operationId:op,activationId,confirmed=false}){
  const u=getUid?.();guard(u);check(confirmed===true&&id(m)&&id(r)&&id(op)&&id(activationId),'REOPEN_ACTIVATION_CONFIRMATION');
  const x=refs(m,r);
  const result=await runTransaction(db,async tx=>{
   guard(u);const [ms,vs,js,gs]=await Promise.all([x.meeting,x.target,x.job,x.gate].map(ref=>tx.get(ref)));
   const meet=ms.data(),v=vs.data(),j=js.data(),g=gs.data(),dayRef=doc(db,'attendanceMeetingDays',meet.meeting_date),ds=await tx.get(dayRef),day=ds.data();
   const exact=v?.state==='OPEN'&&v.version===1&&v.reopen_operation_id===op&&v.activation_operation_id===activationId&&v.activated_by===u&&meet.active_revision_id===r&&meet.pending_revision_id===null&&meet.latest_finalized_revision_id===v.source_revision_id&&day?.revision_id===r&&day.source_sha256===v.source_sha256&&g.active_meeting_id===m&&g.active_revision_id===r;
   if(exact)return {old:v.source_revision_id,date:meet.meeting_date,replayed:true};
   validate(m,r,op,meet,v,j,g);check(j.next_index===j.total,'REOPEN_COPY_INCOMPLETE');
   check(day?.date===meet.meeting_date&&day.meeting_id===m&&day.meeting_type===meet.meeting_type&&day.revision_id===v.source_revision_id&&day.source_sha256===v.source_sha256,'REOPEN_DATE_POINTER_CHANGED');
   guard(u);tx.update(x.target,{state:'OPEN',version:1,activation_operation_id:activationId,activated_by:u,activated_at:serverTimestamp()});
   tx.update(x.meeting,{active_revision_id:r,pending_revision_id:null});tx.update(dayRef,{revision_id:r});
   return {old:v.source_revision_id,date:meet.meeting_date,replayed:false};
  });
  try{const [meet,v,j,g,day]=await Promise.all([x.meeting,x.target,x.job,x.gate,doc(db,'attendanceMeetingDays',result.date)].map(ref=>read(u,ref)));
   check(meet.active_revision_id===r&&meet.pending_revision_id===null&&meet.latest_finalized_revision_id===result.old&&v.state==='OPEN'&&v.version===1&&v.activation_operation_id===activationId&&j.next_index===j.total&&g.active_meeting_id===m&&g.active_revision_id===r&&day.revision_id===r&&day.source_sha256===v.source_sha256,'REOPEN_ACTIVATION_READBACK');
  }catch{throw Error('REOPEN_ACTIVATION_COMMIT_UNKNOWN')}
  return {state:'OPEN',version:1,revisionId:r,sourceRevisionId:result.old,replayed:result.replayed,official:false};
 }
 // Cancel a nonofficial correction without deleting any copied or edited
 // evidence. The next attempt has a new revision ID; never reuse a draft.
 async function abandon({meetingId:m,revisionId:r,operationId:op,abandonId,expectedVersion,reason,confirmed=false}){
  const u=getUid?.();guard(u);check(attemptTracking===true&&confirmed===true&&id(m)&&id(r)&&id(op)&&id(abandonId)&&integer(expectedVersion)&&['USER_CANCELLED','RECOVERY_REQUIRED'].includes(reason),'ABANDON_CONFIRMATION_REQUIRED');
  const x=refs(m,r);
  const exact=(v,meet,g,day)=>v?.state==='ABANDONED'&&v.version===expectedVersion+1&&v.reopen_operation_id===op&&v.abandon_operation_id===abandonId&&v.abandoned_by===u&&v.abandon_reason===reason&&meet.active_revision_id===v.source_revision_id&&meet.latest_finalized_revision_id===v.source_revision_id&&meet.latest_attempt_revision_id===r&&meet.pending_revision_id===null&&g.active_meeting_id===null&&g.active_revision_id===null&&day.revision_id===v.source_revision_id;
  const result=await runTransaction(db,async tx=>{
   guard(u);const [ms,vs,gs]=await Promise.all([x.meeting,x.target,x.gate].map(ref=>tx.get(ref)));
   const meet=ms.data(),v=vs.data(),g=gs.data(),dayRef=doc(db,'attendanceMeetingDays',meet.meeting_date),ds=await tx.get(dayRef),day=ds.data();
   if(exact(v,meet,g,day))return {date:meet.meeting_date,old:v.source_revision_id,replayed:true};
   check(v?.meeting_id===m&&v.revision_id===r&&v.revision_no>=2&&v.reopen_operation_id===op&&v.version===expectedVersion&&['COPY_IN_PROGRESS','OPEN','LOCKED_REVIEW'].includes(v.state)&&meet.latest_attempt_revision_id===r&&meet.latest_finalized_revision_id===v.source_revision_id,'ABANDON_STALE');
   const pending=v.state==='COPY_IN_PROGRESS';
   check(pending?meet.pending_revision_id===r&&meet.active_revision_id===v.source_revision_id:meet.pending_revision_id===null&&meet.active_revision_id===r,'ABANDON_POINTER_INVALID');
   check(g?.schema==='spark-source-activity-v1'&&g.active_meeting_id===m&&g.active_revision_id===r&&integer(g.version),'ABANDON_ACTIVITY_INVALID');
   check(day?.meeting_id===m&&day.date===meet.meeting_date&&day.source_sha256===v.source_sha256&&day.revision_id===(pending?v.source_revision_id:r),'ABANDON_DAY_INVALID');
   const old=(await tx.get(doc(db,...root(m,v.source_revision_id)))).data();check(old?.state==='CLOSED'&&old.official_contract==='spark-locked-v1'&&old.source_sha256===v.source_sha256,'ABANDON_OFFICIAL_MISSING');
   guard(u);tx.update(x.target,{state:'ABANDONED',version:expectedVersion+1,abandon_operation_id:abandonId,abandoned_by:u,abandoned_at:serverTimestamp(),abandon_reason:reason});
   tx.update(x.meeting,{active_revision_id:v.source_revision_id,pending_revision_id:null});
   if(!pending)tx.update(dayRef,{revision_id:v.source_revision_id});
   tx.update(x.gate,{active_meeting_id:null,active_revision_id:null,version:g.version+1});
   return {date:meet.meeting_date,old:v.source_revision_id,replayed:false};
  });
  try{const [meet,v,g,day]=await Promise.all([x.meeting,x.target,x.gate,doc(db,'attendanceMeetingDays',result.date)].map(ref=>read(u,ref)));check(exact(v,meet,g,day),'ABANDON_READBACK');}catch{throw Error('ABANDON_COMMIT_UNKNOWN')}
  return {state:'ABANDONED',officialRevisionId:result.old,revisionId:r,replayed:result.replayed,official:false};
 }
 return Object.freeze({begin,inspect,advance,activate,abandon});
}
