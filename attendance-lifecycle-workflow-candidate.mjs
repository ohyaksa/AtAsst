import {readPinnedAttendanceSource} from './attendance-pinned-source-candidate.mjs';
import {createProjectedDayProvisionCandidate} from './attendance-projected-day-provision-candidate.mjs';
// Disabled orchestration for smartphone attendance lifecycle. Not a new Rules
// authority. A UI must supply a live session guard and unsaved-input guard.
import './real-source-103.js';
import {createSparkProvisionCandidate} from './attendance-spark-provision-candidate.mjs';
import {createLockedReviewCandidate} from './attendance-locked-review-candidate.mjs';
import {createLockProofCandidate} from './attendance-lock-proof-candidate.mjs';
import {createSparkCloseCandidate} from './attendance-spark-close-candidate.mjs';
import {createLockRecoveryCandidate} from './attendance-lock-recovery-candidate.mjs';
import {createSparkHistoricalCopyCandidate} from './attendance-spark-historical-copy-candidate.mjs';
import {bindingFromSource,validateBinding} from './attendance-mode-store.mjs';
const check=(x,c)=>{if(!x)throw Error(c)};
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
const date=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
const integer=x=>Number.isSafeInteger(x)&&x>=0;
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export function createAttendanceLifecycleWorkflow({db,sdk,session,canMutate,enabled=false,registeredSource=false,operationId=()=>crypto.randomUUID(),notify=()=>{}}={}){
 let generation=0,busy=false,reviewToken=null,uncertain=false;
 const current=()=>({busy,uncertain});
 function emit(){notify(current());}
 function clear(){generation++;reviewToken=null;uncertain=busy;emit();}
 const guard=(g,n)=>check(enabled===true&&id(g?.uid)&&g.same()&&generation===n,'LIFECYCLE_SESSION_INVALID');
 const read=async(g,n,...parts)=>{guard(g,n);const s=await sdk.getDocFromServer(sdk.doc(db,...parts));guard(g,n);check(s.metadata?.fromCache===false&&!s.metadata.hasPendingWrites,'LIFECYCLE_UNVERIFIED_READ');return s.exists()?s.data():null;};
 function apis(g,n,write){
  const o={db,sdk,enabled:true,getUid:()=>g.uid,sessionValid:u=>u===g.uid&&g.same()&&generation===n&&enabled===true&&(!write||canMutate?.()===true)};
  return {projected:createProjectedDayProvisionCandidate({...o,registeredSource}),provision:createSparkProvisionCandidate({...o,activityGate:true,versionedAnchors:true,requireMembershipEpoch:true}),review:createLockedReviewCandidate(o),proof:createLockProofCandidate({...o,attemptScoped:true}),close:createSparkCloseCandidate({...o,activityGate:true,historicalCorrection:true,versionedAnchors:true}),recovery:createLockRecoveryCandidate(o),copy:createSparkHistoricalCopyCandidate({...o,attemptTracking:true,versionedAnchors:true})};
 }
 async function run(fn,{write=false,recover=false}={}){
  const g=session?.(),n=generation;guard(g,n);check(!busy,'LIFECYCLE_BUSY');
  if(write)check(!uncertain&&canMutate?.()===true,'LIFECYCLE_REFRESH_OR_SAVE_REQUIRED');
  busy=true;emit();
  const verify=()=>{guard(g,n);if(write)check(canMutate?.()===true,'LIFECYCLE_UNSAVED_INPUT');};
  try{const result=await fn(g,n,apis(g,n,write),verify);guard(g,n);if(recover)uncertain=false;return result;}
  catch(e){if(write&&n===generation){uncertain=true;reviewToken=null;}throw e;}
  finally{busy=false;emit();}
 }
 // Coherent read of a single selected day. Recheck pointers to reject races.
 async function snapshot(g,n,day){
  check(date(day),'INVALID_MEETING_DATE');
  const d=await read(g,n,'attendanceMeetingDays',day);
  if(!d)return {day,state:'MISSING',officialRevisionId:null};
  check(d.date===day&&id(d.meeting_id)&&id(d.revision_id)&&sha(d.source_sha256),'LIFECYCLE_DAY_POINTER_INVALID');
  const m=await read(g,n,'attendanceMeetings',d.meeting_id);
  check(m?.meeting_id===d.meeting_id&&m.meeting_date===day&&m.meeting_type===d.meeting_type&&m.active_revision_id===d.revision_id,'LIFECYCLE_MEETING_POINTER_INVALID');
  const r=m.pending_revision_id??m.active_revision_id;
  check(id(r),'LIFECYCLE_REVISION_POINTER_INVALID');
  const v=await read(g,n,'attendanceMeetings',d.meeting_id,'attendanceRevisions',r);
  check(v?.meeting_id===d.meeting_id&&v.revision_id===r&&v.source_sha256===d.source_sha256&&integer(v.version)&&['COPY_IN_PROGRESS','OPEN','LOCKED_REVIEW','CLOSED'].includes(v.state)&&v.lock_contract==='spark-lock-v1','LIFECYCLE_REVISION_INVALID');
  check(integer(v.revision_no)&&v.revision_no>=1&&Array.isArray(v.selected_modes)&&v.selected_modes.length>=1&&v.selected_modes.length<=3&&new Set(v.selected_modes).size===v.selected_modes.length&&v.selected_modes.every(x=>[1,2,3].includes(x)),'LIFECYCLE_MANIFEST_INVALID');
  check((v.state==='COPY_IN_PROGRESS')===(m.pending_revision_id===r),'LIFECYCLE_PENDING_INVALID');
  if(v.state==='CLOSED')check(m.latest_finalized_revision_id===r&&v.official_contract==='spark-locked-v1','LIFECYCLE_OFFICIAL_INVALID');
  else{
   const gate=await read(g,n,'sparkSourceActivity','current');
   check(gate?.schema==='spark-source-activity-v1'&&gate.active_meeting_id===d.meeting_id&&gate.active_revision_id===r,'LIFECYCLE_ACTIVITY_MISMATCH');
  }
  const [da,ma,va]=await Promise.all([read(g,n,'attendanceMeetingDays',day),read(g,n,'attendanceMeetings',d.meeting_id),read(g,n,'attendanceMeetings',d.meeting_id,'attendanceRevisions',r)]);
  check(same(da,d)&&same(ma,m)&&va?.version===v.version&&va.state===v.state&&va.lock_operation_id===v.lock_operation_id,'LIFECYCLE_STATE_CHANGED');
  return {day,meetingType:m.meeting_type,meetingId:m.meeting_id,revisionId:r,revisionNo:v.revision_no,state:v.state,version:v.version,sourceSha:v.source_sha256,selectedModes:[...v.selected_modes],officialRevisionId:m.latest_finalized_revision_id??null,latestAttemptId:m.latest_attempt_revision_id??m.latest_finalized_revision_id??null,lockOperationId:v.lock_operation_id??null,reopenOperationId:v.reopen_operation_id??null};
 }
 const expected=(s,x,state)=>check(s.state===state&&s.meetingId===x?.meetingId&&s.revisionId===x?.revisionId&&s.version===x?.version,'LIFECYCLE_STALE_SELECTION');
 const req=s=>({meetingId:s.meetingId,revisionId:s.revisionId});
 const proofReq=s=>({...req(s),version:s.version,operationId:s.lockOperationId});
 const copyReq=s=>({...req(s),operationId:s.reopenOperationId});
 async function inspect(day){return run((g,n)=>snapshot(g,n,day),{recover:true});}
 async function inspectProjectedApproval(day){return run((g,n,a)=>a.projected.inspect(day));}
 async function provision(input,{confirmed=false}={}){
  check(confirmed===true,'LIFECYCLE_CONFIRMATION_REQUIRED');
  return run(async(g,n,a,verify)=>{reviewToken=null;const s=await snapshot(g,n,input.meetingDate);check(s.state==='MISSING','LIFECYCLE_MEETING_EXISTS');verify();if(input.projectedApproval===true)await a.projected.provision(input);else {check(!registeredSource,'REGISTERED_DAY_REVIEW_REQUIRED');await a.provision.provision(input);}return snapshot(g,n,input.meetingDate);},{write:true});
 }
 async function pinnedInput(selection){
  return run(async(g,n)=>{const s=await snapshot(g,n,selection.day);expected(s,selection,'OPEN');
   const raw=await readPinnedAttendanceSource({db,doc:sdk.doc,digest:s.sourceSha,read:async ref=>{guard(g,n);const snap=await sdk.getDocFromServer(ref);guard(g,n);check(snap.metadata?.fromCache===false&&!snap.metadata.hasPendingWrites,'LIFECYCLE_UNVERIFIED_READ');return snap.exists()?snap.data():null;}});check(raw?.sha256===s.sourceSha,'LIFECYCLE_PINNED_SOURCE_MISSING');
   const source=await globalThis.AtRealSource103.decode(raw),binding=bindingFromSource(source,s.sourceSha,s.selectedModes);
   const v=await read(g,n,'attendanceMeetings',s.meetingId,'attendanceRevisions',s.revisionId);validateBinding(binding,v);
   const after=await snapshot(g,n,s.day);expected(after,s,'OPEN');return {source,sourceSha:s.sourceSha,selection:after};
  });
 }
 async function lock(selection,{confirmed=false}={}){
  check(confirmed===true,'LIFECYCLE_CONFIRMATION_REQUIRED');
  return run(async(g,n,a,verify)=>{reviewToken=null;const s=await snapshot(g,n,selection.day);expected(s,selection,'OPEN');verify();await a.review.lock({...req(s),expectedVersion:s.version,operationId:operationId()});return snapshot(g,n,s.day);},{write:true});
 }
 async function review(selection){
  return run(async(g,n,a)=>{reviewToken=null;const s=await snapshot(g,n,selection.day);expected(s,selection,'LOCKED_REVIEW');
   const evidence=await a.review.readLocked(req(s)),progress=await a.proof.inspect(proofReq(s)),after=await snapshot(g,n,s.day);expected(after,s,'LOCKED_REVIEW');
   check(evidence.version===s.version&&evidence.operationId===s.lockOperationId,'LIFECYCLE_REVIEW_CHANGED');
   const token=operationId();reviewToken={token,uid:g.uid,generation:n,selection:s,ready:evidence.observationReady===true};
   return {selection:after,evidence,progress,token,official:false};
  });
 }
 // Bounded user-initiated steps. No automatic retries after an ambiguous result.
 async function advanceProof(selection,{steps=12}={}){
  check(integer(steps)&&steps>=1&&steps<=12,'LIFECYCLE_STEP_LIMIT');
  return run(async(g,n,a,verify)=>{const s=await snapshot(g,n,selection.day);expected(s,selection,'LOCKED_REVIEW');
   const evidence=await a.review.readLocked(req(s));check(evidence.observationReady===true,'LIFECYCLE_REVIEW_INCOMPLETE');
   let p=await a.proof.inspect(proofReq(s));for(let i=0;i<steps&&!p.observationProofComplete;i++){verify();p=await a.proof.advance({...proofReq(s),expectedIndex:p.nextIndex});}return p;
  },{write:true});
 }
 async function close(selection,{token,confirmed=false}={}){
  check(confirmed===true,'LIFECYCLE_CONFIRMATION_REQUIRED');
  return run(async(g,n,a,verify)=>{const s=await snapshot(g,n,selection.day);expected(s,selection,'LOCKED_REVIEW');
   const t=reviewToken;check(t?.token===token&&t.uid===g.uid&&t.generation===n&&t.ready&&same(t.selection,s),'LIFECYCLE_REVIEW_REQUIRED');
   const p=await a.proof.inspect(proofReq(s));check(p.observationProofComplete,'LIFECYCLE_PROOF_INCOMPLETE');
   verify();reviewToken=null;const out=await a.close.close({...req(s),version:s.version,lockOperationId:s.lockOperationId,closeOperationId:operationId(),acknowledgeAll:true});
   check(out.official===true&&out.state==='CLOSED','LIFECYCLE_CLOSE_UNVERIFIED');return out;
  },{write:true});
 }
 async function readOfficial(day){
  return run(async(g,n,a)=>{const s=await snapshot(g,n,day);check(id(s.officialRevisionId),'LIFECYCLE_NO_OFFICIAL_RECORD');return a.close.readClosed({meetingId:s.meetingId,revisionId:s.officialRevisionId});});
 }
 async function abortReview(selection,{confirmed=false,reason='REVIEW_CANCELLED'}={}){
  check(confirmed===true,'LIFECYCLE_CONFIRMATION_REQUIRED');
  return run(async(g,n,a,verify)=>{reviewToken=null;const s=await snapshot(g,n,selection.day);expected(s,selection,'LOCKED_REVIEW');verify();await a.recovery.abort({...proofReq(s),reason});return snapshot(g,n,s.day);},{write:true});
 }
 async function beginReopen(selection,{confirmed=false}={}){
  check(confirmed===true,'LIFECYCLE_CONFIRMATION_REQUIRED');
  return run(async(g,n,a,verify)=>{reviewToken=null;const s=await snapshot(g,n,selection.day);expected(s,selection,'CLOSED');
   const last=s.latestAttemptId;check(/^rev-[1-9]\d*$/.test(last),'LIFECYCLE_ATTEMPT_INVALID');const next=Number(last.slice(4))+1;check(Number.isSafeInteger(next),'LIFECYCLE_ATTEMPT_INVALID');
   verify();await a.copy.begin({meetingId:s.meetingId,sourceRevisionId:s.revisionId,targetRevisionId:'rev-'+next,operationId:operationId(),confirmed:true});return snapshot(g,n,s.day);
  },{write:true});
 }
 async function advanceCopy(selection,{steps=12}={}){
  check(integer(steps)&&steps>=1&&steps<=12,'LIFECYCLE_STEP_LIMIT');
  return run(async(g,n,a,verify)=>{const s=await snapshot(g,n,selection.day);expected(s,selection,'COPY_IN_PROGRESS');
   let p=await a.copy.inspect(copyReq(s));for(let i=0;i<steps&&!p.copyComplete;i++){verify();p=await a.copy.advance({...copyReq(s),expectedIndex:p.nextIndex});}return p;
  },{write:true});
 }
 async function activateCopy(selection,{confirmed=false}={}){
  check(confirmed===true,'LIFECYCLE_CONFIRMATION_REQUIRED');
  return run(async(g,n,a,verify)=>{const s=await snapshot(g,n,selection.day);expected(s,selection,'COPY_IN_PROGRESS');verify();await a.copy.activate({...copyReq(s),activationId:operationId(),confirmed:true});return snapshot(g,n,s.day);},{write:true});
 }
 async function abandon(selection,{confirmed=false,reason='USER_CANCELLED'}={}){
  check(confirmed===true,'LIFECYCLE_CONFIRMATION_REQUIRED');
  return run(async(g,n,a,verify)=>{reviewToken=null;const s=await snapshot(g,n,selection.day);check(['COPY_IN_PROGRESS','OPEN','LOCKED_REVIEW'].includes(s.state)&&s.revisionNo>=2,'LIFECYCLE_NOT_CORRECTION');expected(s,selection,s.state);verify();await a.copy.abandon({...copyReq(s),abandonId:operationId(),expectedVersion:s.version,reason,confirmed:true});return snapshot(g,n,s.day);},{write:true});
 }
 return Object.freeze({current,clear,inspect,inspectProjectedApproval,provision,pinnedInput,lock,review,advanceProof,close,readOfficial,abortReview,beginReopen,advanceCopy,activateCopy,abandon});
}
