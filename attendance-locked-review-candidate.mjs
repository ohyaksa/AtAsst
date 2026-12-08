import {readPinnedAttendanceSource} from './attendance-pinned-source-candidate.mjs';
/* Improved Plan B: first-stage immutable review candidate. No production imports.
 * LOCKED_REVIEW is deliberately NOT CLOSED and never writes an official summary.
 */
import {bindingFromSource,validateBinding,normalizeObservation,guestTotals} from './attendance-mode-store.mjs';
import {compareSavedModes,resolvePriorityPreview} from './attendance-comparison.mjs';
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
const check=(ok,code)=>{if(!ok)throw Object.assign(Error(code),{code});};
const int=x=>Number.isSafeInteger(x)&&x>=0;
const count=x=>int(x)&&x<=9999;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export function createLockedReviewCandidate({db,sdk,getUid,sessionValid,enabled=false}={}){
 const {doc,collection,runTransaction,getDocFromServer,getDocsFromServer,serverTimestamp}=sdk??{};
 const guard=uid=>check(enabled===true&&id(uid)&&getUid()===uid&&sessionValid(uid),'LOCK_REVIEW_NOT_AUTHORIZED');
 const verified=s=>{check(s?.metadata?.fromCache===false&&s.metadata.hasPendingWrites===false,'UNVERIFIED_READ');return s.exists()?s.data():null;};
 const revision=(m,r)=>doc(db,'attendanceMeetings',m,'attendanceRevisions',r);
 async function lock({meetingId:m,revisionId:r,expectedVersion,operationId}){
  const uid=getUid?.();guard(uid);
  check(id(m)&&id(r)&&id(operationId)&&int(expectedVersion),'INVALID_LOCK_REQUEST');
  const ref=revision(m,r);
  const result=await runTransaction(db,async tx=>{
   guard(uid);const s=await tx.get(ref),v=s.exists()?s.data():null;
   check(v?.lock_contract==='spark-lock-v1'&&v.meeting_id===m&&v.revision_id===r,'LOCK_CONTRACT_REQUIRED');
   if(v.state==='LOCKED_REVIEW'){
    check(v.version===expectedVersion+1&&v.lock_operation_id===operationId&&v.locked_by===uid,'LOCK_ALREADY_ACQUIRED');
    return v.version;
   }
   check(v.state==='OPEN'&&v.version===expectedVersion,'STALE_LOCK_VERSION');
   guard(uid);tx.update(ref,{state:'LOCKED_REVIEW',version:expectedVersion+1,lock_operation_id:operationId,locked_by:uid,locked_at:serverTimestamp()});return expectedVersion+1;
  });
  try{
   guard(uid);const v=verified(await getDocFromServer(ref));guard(uid);
   check(v?.state==='LOCKED_REVIEW'&&v.version===result&&v.lock_operation_id===operationId&&v.locked_by===uid,'LOCK_COMMIT_UNKNOWN');
  }catch{throw Object.assign(Error('LOCK_COMMIT_UNKNOWN'),{code:'LOCK_COMMIT_UNKNOWN'});}
  return {state:'LOCKED_REVIEW',version:result,operationId,official:false};
 }
 async function readEvidence({meetingId:m,revisionId:r},closed=false){
  const uid=getUid?.();guard(uid);check(id(m)&&id(r),'INVALID_LOCK_REQUEST');
  const ref=revision(m,r),v=verified(await getDocFromServer(ref));guard(uid);
  check(v?.state===(closed?'CLOSED':'LOCKED_REVIEW')&&(!closed||v.official_contract==='spark-locked-v1')&&v.lock_contract==='spark-lock-v1'&&v.meeting_id===m&&v.revision_id===r&&int(v.version)&&id(v.lock_operation_id),'LOCK_REQUIRED');
  if(closed){
   const meet=verified(await getDocFromServer(doc(db,'attendanceMeetings',m)));guard(uid);
   check(meet?.meeting_id===m&&meet.latest_finalized_revision_id===r,'NOT_LATEST_CLOSED');
  }
  const raw=await readPinnedAttendanceSource({db,doc,digest:v.source_sha256,read:async ref=>verified(await getDocFromServer(ref))});guard(uid);
  check(raw?.schema==='atasst-private-source-v1'&&raw.sha256===v.source_sha256&&typeof raw.payload_json==='string','SOURCE_BATCH_MISSING');
  const bytes=new TextEncoder().encode(raw.payload_json);
  const digest=Array.from(new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
  check(digest===v.source_sha256,'SOURCE_PAYLOAD_INVALID');
  const source=JSON.parse(raw.payload_json);
  check(source.schema==='atasst-private-source-v1','SOURCE_SCHEMA_INVALID');
  const modes=v.selected_modes,binding=bindingFromSource(source,digest,modes);validateBinding(binding,v);
  check(Array.isArray(modes)&&modes.length>0&&modes.length<=3&&new Set(modes).size===modes.length&&modes.every(n=>[1,2,3].includes(n)),'INVALID_SELECTED_MODES');
  const records={};
  const meta=x=>check(x.source_sha256===digest&&int(x.revision)&&x.revision>0&&id(x.operation_id)&&id(x.updated_by),'INVALID_OBSERVATION');
  const query=async(...parts)=>{
   guard(uid);const q=await getDocsFromServer(collection(db,...parts));guard(uid);
   check(q.metadata.fromCache===false&&q.metadata.hasPendingWrites===false,'UNVERIFIED_READ');return q.docs;
  };
  for(const n of modes){
   const path=['attendanceMeetings',m,'attendanceRevisions',r,'modeObservations','mode'+n];
   const a=verified(await getDocFromServer(doc(db,...path)));guard(uid);
   if(a){meta(a);check(Array.isArray(a.counts)&&a.counts.length===(n===1?6:2)&&a.counts.every(count),'INVALID_AGGREGATE');if(a.guest_counts!=null)check(n!==1&&same(guestTotals(a.guest_counts),a.counts),'GUEST_TOTAL_MISMATCH');}
   const values=new Map(),revisions=new Map(),occupied=new Map();
   if(n!==1)for(const snap of await query(...path,'items')){
    const x=verified(snap);meta(x);check(x.person_id===snap.id&&!revisions.has(snap.id),'PERSON_KEY_MISMATCH');
    const value=x.status==='UNSELECTED'?null:n===3&&x.status==='IN_PERSON'?x.position_id:x.status;
    const normal=normalizeObservation(n,snap.id,value,binding);check(normal.status===x.status&&normal.position_id===x.position_id,'INVALID_OBSERVATION');
    if(value!==null)values.set(snap.id,value);revisions.set(snap.id,x.revision);
    if(x.position_id){check(!occupied.has(x.position_id),'DUPLICATE_SEAT');occupied.set(x.position_id,snap.id);}
   }
   if(n===3){
    const locks=await query(...path,'seatLocks');check(locks.length===occupied.size,'SEAT_LOCK_MISMATCH');
    for(const snap of locks){const x=verified(snap);check(x.position_id===snap.id&&x.source_sha256===digest&&occupied.get(snap.id)===x.person_id,'SEAT_LOCK_MISMATCH');}
   }
   records[n]={mode:n,values,revisions,counts:a?.counts??Array(n===1?6:2).fill(0),countRevision:a?.revision??0,guestCounts:a?.guest_counts??null};
  }
  const after=verified(await getDocFromServer(ref));guard(uid);
  check(after?.state===(closed?'CLOSED':'LOCKED_REVIEW')&&after.version===v.version&&after.lock_operation_id===v.lock_operation_id&&same(after.roster_ids,v.roster_ids)&&same(after.seat_ids,v.seat_ids)&&same(after.selected_modes,modes)&&after.source_sha256===digest,'LOCK_CHANGED');
  const comparison=compareSavedModes(modes,records,source),preview=resolvePriorityPreview(modes,records,source),blockers=[];
  for(const n of modes){if(!comparison.summaries[n].ready)blockers.push('MODE_'+n+'_INCOMPLETE');if(n!==1&&records[n].guestCounts==null)blockers.push('MODE_'+n+'_GUEST_CATEGORIES_MISSING');}
  if(!preview.totals)blockers.push('TOTALS_UNCONFIRMED');
  if(preview.pendingSeats.length)blockers.push('SEAT_ASSIGNMENT_PENDING');
  if(preview.unselected.length)blockers.push('UNSELECTED_PERSONS');
  // Independent calculation is reproducible, but this experiment has no trusted
  // completeness certification, membership snapshot, or promotion to CLOSED.
  if(closed){
   const meet=verified(await getDocFromServer(doc(db,'attendanceMeetings',m)));guard(uid);
   check(meet?.meeting_id===m&&meet.latest_finalized_revision_id===r,'NOT_LATEST_CLOSED');
  }
  return {state:closed?'CLOSED':'LOCKED_REVIEW',official:false,operationId:v.lock_operation_id,version:v.version,
   observationReady:blockers.length===0,blockers,discrepancies:comparison.checks.filter(x=>x.state!=='MATCH'),preferredMode:preview.preferredMode,totals:preview.totals,regular:preview.regular,guest:preview.guest,zones:preview.zones,...(closed?{people:preview.people}: {})};
 }
 return Object.freeze({lock,readLocked:req=>readEvidence(req),readClosedEvidence:req=>readEvidence(req,true)});
}
