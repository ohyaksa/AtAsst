import {requireCurrentSession} from './account-session.mjs';
/* Server-only candidate, deliberately not imported by web UI. No canonical CLOSED writer.
 * Adapter contract: trusted server transaction get/getMany/update; verified token and master account
 * inside transaction. No production deployment configuration is supplied.
 */
import {createHash} from 'node:crypto';
import {buildModeItems,modeSummary} from './mode-summary.mjs';
import {verifyObservationInventory} from './canonical-inventory.mjs';
import {validateCanonicalClose,buildInitialMode3Items,buildCorrectedMode3Items} from './canonical-close.mjs';
import {bindingFromSource,validateBinding,normalizeObservation,guestTotals} from '../attendance-mode-store.mjs';
import {compareSavedModes,resolvePriorityPreview} from '../attendance-comparison.mjs';
const check=(ok,code)=>{if(!ok)throw Object.assign(new Error(code),{code});};
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
const sha=x=>createHash('sha256').update(x).digest('hex');
const json=x=>JSON.stringify(x);
const stable=x=>Array.isArray(x)?x.map(stable):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
const digestOf=x=>sha(json(stable(x)));
const unique=a=>new Set(a).size===a.length;
const int=x=>Number.isSafeInteger(x)&&x>=0;
const sorted=a=>[...a].sort((x,y)=>x[0].localeCompare(y[0],'en'));
const date=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&!Number.isNaN(Date.parse(x))&&new Date(x+'T00:00:00Z').toISOString().slice(0,10)===x;
const kst=now=>new Date(now.getTime()+9*3600000).toISOString().slice(0,10);
function meta(x,hash){check(x&&x.source_sha256===hash&&int(x.revision)&&x.revision>0&&id(x.operation_id)&&id(x.updated_by),'INVALID_OBSERVATION');}
// Fixed roster/seat manifests make missing documents part of the transaction read set.
export async function readPlan(tx,{meetingId,revisionId,expectedVersion,uid,authTime,now,state='OPEN',strictObservationInventory=false}){
 const mp='attendanceMeetings/'+meetingId,rp=mp+'/attendanceRevisions/'+revisionId;
 const [account,m,v,current]=await tx.getMany(['userAccounts/'+uid,mp,rp,'sourceImportState/current']);
 check(account?.role==='MASTER_ADMIN'&&account.account_status==='ACTIVE'&&id(account.person_id),'MASTER_REQUIRED');requireCurrentSession(account,authTime);
 const owner=await tx.get('people/'+account.person_id);check(owner?.is_active===true&&owner.user_account_uid===uid,'MASTER_LINK_INVALID');
 check(m?.meeting_id===meetingId&&m.active_revision_id===revisionId&&!m.pending_revision_id&&v?.meeting_id===meetingId&&v.revision_id===revisionId&&v.state===state,state==='OPEN'?'REVISION_NOT_OPEN':'REVISION_NOT_FINALIZING');
 check(int(v.version)&&v.version===expectedVersion&&int(v.revision_no)&&v.revision_no>0,'STALE_REVISION_VERSION');
 check(date(m.meeting_date)&&m.meeting_date<=kst(now),'FUTURE_OR_INVALID_MEETING');
 const modes=v.selected_modes;check(Array.isArray(modes)&&modes.length>0&&modes.length<=3&&unique(modes)&&modes.every(x=>[1,2,3].includes(x)),'TRUSTED_MODE_SELECTION_REQUIRED');
 let p=current;
 if(v.pinned_source_sha256){
  check(id(v.source_revision_id)&&id(v.reopen_job_id)&&m.latest_finalized_revision_id===v.source_revision_id,'CORRECTION_JOB_MISMATCH');
  const [old,job]=await tx.getMany([mp+'/attendanceRevisions/'+v.source_revision_id,'attendanceReopenJobs/'+v.reopen_job_id]);
  check(old?.state==='CLOSED'&&old.finalized_summary?.schema_version===2&&old.source_sha256===v.pinned_source_sha256&&job?.status==='COMPLETED'&&job.source_version===old.version&&job.meeting_id===meetingId&&job.source_revision_id===v.source_revision_id&&job.target_revision_id===revisionId&&job.pinned_source_sha256===old.source_sha256,'CORRECTION_JOB_MISMATCH');
  p={sha256:old.source_sha256};
 }
 check(p?.sha256===v.source_sha256&&/^[a-f0-9]{64}$/.test(v.source_sha256),'SOURCE_POINTER_CHANGED');
 const day=await tx.get('attendanceMeetingDays/'+m.meeting_date);
 check(day?.date===m.meeting_date&&day.meeting_type===m.meeting_type&&day.meeting_id===meetingId&&day.revision_id===revisionId&&day.source_sha256===p.sha256,'FINALIZATION_DATE_POINTER_MISMATCH');
 const batch=await tx.get('sourceImportBatches/'+p.sha256);check(batch?.schema==='atasst-private-source-v1'&&batch.sha256===p.sha256&&typeof batch.payload_json==='string'&&sha(batch.payload_json)===p.sha256,'SOURCE_PAYLOAD_INVALID');
 const source=JSON.parse(batch.payload_json),binding=bindingFromSource(source,p.sha256,modes);validateBinding(binding,v);
 if(strictObservationInventory)await verifyObservationInventory(tx,{meetingId,revisionId,modes,binding});
 const people=[...binding.personIds].sort(),seatIds=[...binding.seatIds].sort(),records={},evidence=[];
 for(const n of [...modes].sort()){
  const root=rp+'/modeObservations/mode'+n;
  const refs=[root,...(n===1?[]:people.map(id=>root+'/items/'+id)),...(n===3?seatIds.map(id=>root+'/seatLocks/'+id):[])];
  const rows=await tx.getMany(refs);check(rows.length===refs.length,'INCOMPLETE_TRANSACTION_READ');
  const a=rows[0],values=new Map(),revisions=new Map(),locks=new Map();
  if(a){meta(a,p.sha256);check(Array.isArray(a.counts)&&a.counts.length===(n===1?6:2)&&a.counts.every(x=>int(x)&&x<=9999),'INVALID_AGGREGATE');
   if(a.guest_counts!=null)check(n!==1&&json(guestTotals(a.guest_counts))===json(a.counts),'GUEST_TOTAL_MISMATCH');else check(n!==3,'MODE3_GUEST_DETAILS_REQUIRED');}
  if(n!==1){for(const [i,pid] of people.entries()){
   const x=rows[1+i];if(!x)continue;meta(x,p.sha256);check(x.person_id===pid,'PERSON_KEY_MISMATCH');
   const value=x.status==='UNSELECTED'?null:n===3&&x.status==='IN_PERSON'?x.position_id:x.status;
   const normal=normalizeObservation(n,pid,value,binding);check(normal.status===x.status&&normal.position_id===x.position_id,'INVALID_OBSERVATION');
   if(value!==null)values.set(pid,value);revisions.set(pid,x.revision);
   if(x.position_id){check(!locks.has(x.position_id),'DUPLICATE_SEAT');locks.set(x.position_id,pid);}
  }}
  if(n===3)for(const [i,sid] of seatIds.entries()){const lock=rows[1+people.length+i];check(lock?lock.person_id===locks.get(sid)&&lock.position_id===sid&&lock.source_sha256===p.sha256:!locks.has(sid),'SEAT_LOCK_MISMATCH');}
  records[n]={mode:n,values,revisions,counts:a?.counts??Array(n===1?6:2).fill(0),countRevision:a?.revision??0,guestCounts:a?.guest_counts??null};
  // Include absent docs, revisions, operation ids and every value/lock; not wall-clock or client-supplied totals.
  evidence.push({mode:n,aggregate:a?{revision:a.revision,operation_id:a.operation_id,counts:a.counts,guest_counts:a.guest_counts??null}:null,items:n===1?[]:people.map((pid,i)=>{const x=rows[1+i];return {person_id:pid,observation:x?{revision:x.revision,operation_id:x.operation_id,status:x.status,position_id:x.position_id}:null};}),locks:n===3?seatIds.map((sid,i)=>({seat_id:sid,person_id:rows[1+people.length+i]?.person_id??null})):[]});
 }
 const comparison=compareSavedModes(modes,records,source),priority=resolvePriorityPreview(modes,records,source);
 const blockers=[];if(!priority.totals)blockers.push('TOTALS_UNCONFIRMED');
 if(priority.unselected.length)blockers.push('UNSELECTED_PERSONS');
 if(priority.pendingSeats.length)blockers.push('SEAT_ASSIGNMENT_PENDING');
 if(modes.includes(3)&&priority.guestSource!==3)blockers.push('MODE3_GUEST_UNCONFIRMED');
 if(modes.includes(2)&&records[2].countRevision===0)blockers.push('MODE2_GUEST_UNCONFIRMED');
 if(modes.includes(1)&&records[1].countRevision===0)blockers.push('MODE1_NOT_SAVED');
 // A mismatch is reviewable under the approved priority. Missing independent observations are not silently completed.
 for(const n of modes)if(!comparison.summaries[n].ready)blockers.push('MODE_'+n+'_INCOMPLETE');
 const discrepancies=comparison.checks.filter(x=>x.state!=='MATCH');
 const snapshot={schema_version:1,meeting_id:meetingId,revision_id:revisionId,revision_no:v.revision_no,version:state==='FINALIZING'?v.version-1:v.version,meeting_date:m.meeting_date,meeting_type:m.meeting_type,source_sha256:p.sha256,selected_modes:[...modes].sort(),evidence};
 const digest=digestOf(snapshot);
 const candidate={digest,snapshot,preferred_mode:priority.preferredMode,totals:priority.totals,regular:priority.regular,guest:priority.guest,person_statuses:sorted(priority.people).map(([person_id,v])=>({person_id,...v})),conflicts:priority.conflicts,discrepancies,blockers,official:false};
 // The historical canonical schema needs individual guest rows and membership-at-meeting snapshots;
 // this aggregate observation candidate must not fabricate either.
 const canonicalBlockers=['CANONICAL_MAPPING_NOT_APPROVED','MEMBERSHIP_AT_MEETING_NOT_VERIFIED'];
 if(priority.guest&&(priority.guest.inPerson||priority.guest.zoom))canonicalBlockers.push('GUEST_IDENTITY_MAPPING_NOT_APPROVED');
 if(priority.preferredMode===1)canonicalBlockers.push('AGGREGATE_ONLY_CANONICAL_CONTRACT_PENDING');
 return {mp,rp,m,v,source,candidate:{...candidate,canonicalBlockers}};
}
export function createFinalizationCandidate({repository,verifyToken,clock=()=>new Date(),allowFreeze=false,allowRecovery=false,allowClose=false,readCanonicalInputs=null,allowInitialMaterialization=false,allowCorrectionMaterialization=false,modeSummaryV2=false,strictObservationInventory=false}){
 check(typeof repository?.transaction==='function'&&typeof verifyToken==='function','TRUSTED_ADAPTER_REQUIRED');
 async function actor(token){const x=await verifyToken(token);check(id(x?.uid)&&x.firebase?.sign_in_provider==='google.com','MASTER_REQUIRED');return x;}
 async function execute(request,freeze){const {meetingId,revisionId,expectedVersion}=request;
  check(id(meetingId)&&id(revisionId)&&int(expectedVersion),'INVALID_REQUEST');const {uid,auth_time:authTime}=await actor(request.token),now=clock();check(now instanceof Date&&!Number.isNaN(now.getTime()),'INVALID_CLOCK');
  return repository.transaction(async tx=>{
   const plan=await readPlan(tx,{meetingId,revisionId,expectedVersion,uid,authTime,now,strictObservationInventory});
   if(modeSummaryV2)plan.candidate.canonicalBlockers=['MEMBERSHIP_AND_INVENTORY_CHECK_AT_CLOSE'].filter(()=>plan.candidate.preferred_mode!==1);
   if(modeSummaryV2&&plan.candidate.snapshot.evidence.some(e=>e.mode===2&&!Array.isArray(e.aggregate?.guest_counts)))plan.candidate.blockers.push('MODE2_GUEST_CATEGORIES_UNCOLLECTED');
   if(!freeze)return plan.candidate;
   check(allowFreeze===true,'FREEZE_NOT_ENABLED');check(id(request.attemptId),'INVALID_ATTEMPT');
   check(request.expectedDigest===plan.candidate.digest,'STALE_FINALIZATION_SNAPSHOT');
   check(plan.candidate.blockers.length===0,'INCOMPLETE_FINALIZATION_INPUT');
   check(!plan.candidate.discrepancies.length||request.acceptDiscrepancies===true,'DISCREPANCIES_REQUIRE_REVIEW');
   const frozen={...plan.candidate,...(modeSummaryV2?{target_summary_schema:2}:{}),attempt_id:request.attemptId,actor_uid:uid,started_at:now.toISOString(),version:expectedVersion+1};
   check(Buffer.byteLength(json(frozen),'utf8')<700000,'SNAPSHOT_TOO_LARGE');
   tx.update(plan.rp,{state:'FINALIZING',version:expectedVersion+1,finalization_attempt_id:request.attemptId,finalization_started_at:now.toISOString(),finalization_candidate:frozen});
   return frozen; // never CLOSED; canonical mapping/release approval remains a separate gate.
  });
 }
 async function recover(request){
  const {meetingId,revisionId,expectedVersion,attemptId,expectedDigest}=request;
  check(allowRecovery===true,'RECOVERY_NOT_ENABLED');check(id(meetingId)&&id(revisionId)&&int(expectedVersion)&&id(attemptId),'INVALID_REQUEST');
  const reason=typeof request.reason==='string'?request.reason.trim():'';check(reason.length>0&&reason.length<=300,'RECOVERY_REASON_REQUIRED');
  const {uid,auth_time:authTime}=await actor(request.token),now=clock();check(now instanceof Date&&!Number.isNaN(now.getTime()),'INVALID_CLOCK');
  return repository.transaction(async tx=>{
   const mp='attendanceMeetings/'+meetingId,rp=mp+'/attendanceRevisions/'+revisionId;
   const [a,m,v]=await tx.getMany(['userAccounts/'+uid,mp,rp]);
   check(a?.role==='MASTER_ADMIN'&&a.account_status==='ACTIVE'&&id(a.person_id),'MASTER_REQUIRED');requireCurrentSession(a,authTime);
   const owner=await tx.get('people/'+a.person_id);check(owner?.is_active===true&&owner.user_account_uid===uid,'MASTER_LINK_INVALID');
   check(m?.meeting_id===meetingId&&m.active_revision_id===revisionId&&!m.pending_revision_id&&v?.meeting_id===meetingId&&v.revision_id===revisionId&&v.state==='FINALIZING','REVISION_NOT_FINALIZING');
   check(v.version===expectedVersion&&v.finalization_attempt_id===attemptId&&v.finalization_candidate?.digest===expectedDigest,'STALE_FINALIZATION_ATTEMPT');
   const history=v.recovery_events??[];check(Array.isArray(history)&&history.length<100&&!history.some(x=>x.attempt_id===attemptId),'RECOVERY_HISTORY_LIMIT_OR_DUPLICATE');
   const event={attempt_id:attemptId,digest:expectedDigest,reason,actor:uid,at:now.toISOString()};
   tx.update(rp,{state:'OPEN',version:expectedVersion+1,finalization_attempt_id:null,finalization_started_at:null,finalization_candidate:null,recovery_events:[...history,event]});
   return {state:'OPEN',version:expectedVersion+1,event,official:false};
  });
 }
 // This writer is disabled unless a trusted, transaction-bound legacy canonical reader is configured.
 async function complete(request){
  const {meetingId,revisionId,expectedVersion,attemptId,expectedDigest}=request;
  check(allowClose===true&&typeof readCanonicalInputs==='function','CANONICAL_CLOSE_NOT_ENABLED');
  check(id(meetingId)&&id(revisionId)&&int(expectedVersion)&&id(attemptId),'INVALID_REQUEST');
  const {uid,auth_time:authTime}=await actor(request.token),now=clock();check(now instanceof Date&&!Number.isNaN(now.getTime()),'INVALID_CLOCK');
  return repository.transaction(async tx=>{
   const plan=await readPlan(tx,{meetingId,revisionId,expectedVersion,uid,authTime,now,state:'FINALIZING',strictObservationInventory});
   const {m,v,mp,rp,source,candidate}=plan;
   check((v.finalization_candidate?.target_summary_schema??1)===(modeSummaryV2?2:1),'FROZEN_SCHEMA_MISMATCH');
   check(v.finalization_attempt_id===attemptId&&v.finalization_candidate?.digest===expectedDigest&&candidate.digest===expectedDigest,'STALE_FINALIZATION_ATTEMPT');
   check(candidate.blockers.length===0,'INCOMPLETE_FINALIZATION_INPUT');
   if(m.latest_finalized_revision_id!=null){check(id(m.latest_finalized_revision_id)&&m.latest_finalized_revision_id!==revisionId,'INVALID_FINALIZED_POINTER');const previous=await tx.get(mp+'/attendanceRevisions/'+m.latest_finalized_revision_id);check(previous?.state==='CLOSED'&&previous.meeting_id===meetingId&&int(previous.revision_no)&&previous.revision_no<v.revision_no,'INVALID_FINALIZED_POINTER');}
   const data=await readCanonicalInputs(tx,{meetingId,revisionId,meetingDate:m.meeting_date,sourceSha:candidate.snapshot.source_sha256,personIds:candidate.person_statuses.map(p=>p.person_id)});
   let items=data?.items,createItems=false,correctionPatches=[];
   if(modeSummaryV2){
    check(data?.inventoryVerified===true&&Array.isArray(items)&&((m.latest_finalized_revision_id==null&&v.revision_no===1&&items.length===0&&v.item_document_count===0)||(m.latest_finalized_revision_id!=null&&id(v.reopen_job_id))),'V2_REVISION_PROVENANCE_REQUIRED');
   }
   if(allowInitialMaterialization===true&&Array.isArray(items)&&items.length===0&&(!modeSummaryV2||m.latest_finalized_revision_id==null)){
    check(m.latest_finalized_revision_id==null&&v.revision_no===1&&v.item_document_count===0&&data.inventoryVerified===true,'INITIAL_CANONICAL_INVENTORY_REQUIRED');
    items=modeSummaryV2?buildModeItems(candidate,{...data,source,meetingDate:m.meeting_date},false):buildInitialMode3Items(candidate,{...data,source,meetingDate:m.meeting_date});
    check(typeof tx.create==='function','CANONICAL_CREATE_REQUIRED');
    const existing=await tx.getMany(items.map(i=>rp+'/items/'+i.participant_key));
    check(existing.length===items.length&&existing.every(x=>x===null),'CANONICAL_TARGET_EXISTS');
    createItems=true;
   }
   if(allowCorrectionMaterialization===true&&m.latest_finalized_revision_id!=null&&v.reopen_job_id){
    check(data.inventoryVerified===true&&id(v.reopen_job_id)&&v.source_revision_id===m.latest_finalized_revision_id&&v.revision_no>1,'CORRECTION_INVENTORY_REQUIRED');
    const oldPath=mp+'/attendanceRevisions/'+m.latest_finalized_revision_id;
    const [job,old]=await tx.getMany(['attendanceReopenJobs/'+v.reopen_job_id,oldPath]);
    check(job?.status==='COMPLETED'&&job.meeting_id===meetingId&&job.source_revision_id===m.latest_finalized_revision_id&&job.target_revision_id===revisionId&&job.source_version===old?.version&&old?.state==='CLOSED'&&old.source_sha256===v.source_sha256&&old.revision_no+1===v.revision_no,'CORRECTION_JOB_MISMATCH');
    const keys=job.manifest_item_keys,hashes=job.manifest_item_digests;
    check(Array.isArray(items)&&Array.isArray(keys)&&Array.isArray(hashes)&&keys.length===hashes.length&&keys.length===items.length&&keys.length<=150&&new Set(keys).size===keys.length&&keys.every(id)&&job.manifest_count===keys.length&&job.copied_count===keys.length&&job.next_index===keys.length&&old.item_document_count===keys.length&&v.item_document_count===keys.length,'CORRECTION_MANIFEST_MISMATCH');
    const oldAndCopy=await tx.getMany(keys.flatMap(k=>[oldPath+'/items/'+k,rp+'/items/'+k])),byKey=new Map(items.map(x=>[x.participant_key,x]));
    check(byKey.size===keys.length&&oldAndCopy.length===keys.length*2,'CORRECTION_MANIFEST_MISMATCH');
    for(let i=0;i<keys.length;i++){const row=oldAndCopy[i*2],copy=oldAndCopy[i*2+1];check(row&&copy&&byKey.has(keys[i])&&row.participant_key===keys[i]&&copy.participant_key===keys[i]&&digestOf(row)===hashes[i]&&digestOf(copy)===hashes[i]&&digestOf(byKey.get(keys[i]))===hashes[i],'CORRECTION_COPY_CHANGED');}
    check(modeSummaryV2?old.finalized_summary?.schema_version===2:old.finalized_summary?.schema_version!==2,'CORRECTION_SCHEMA_MISMATCH');
    const next=modeSummaryV2?buildModeItems(candidate,{...data,items,source,meetingDate:m.meeting_date},true):buildCorrectedMode3Items(candidate,{...data,items,source,meetingDate:m.meeting_date});
    correctionPatches=next.filter(x=>{const y=byKey.get(x.participant_key);return ['attendance_status','space','seat_id'].some(k=>x[k]!==y[k]);}).map(x=>({path:rp+'/items/'+x.participant_key,patch:{attendance_status:x.attendance_status,space:x.space,seat_id:x.seat_id}}));
    items=next;
   }
   const summary=modeSummaryV2?modeSummary(candidate,items):validateCanonicalClose(candidate,{...data,items,source,meetingDate:m.meeting_date});
   if(createItems)for(const item of items)tx.create(rp+'/items/'+item.participant_key,item);
   for(const x of correctionPatches)tx.update(x.path,x.patch);
   const finalized_summary={schema_version:1,calculated_at:now.toISOString(),...summary};
   tx.update(rp,{state:'CLOSED',version:expectedVersion+1,closed_at:now.toISOString(),finalized_summary,item_document_count:items.length,finalization_attempt_id:attemptId,finalization_digest:expectedDigest});
   tx.update(mp,{latest_finalized_revision_id:revisionId});
   return {state:'CLOSED',version:expectedVersion+1,finalized_summary,official:true};
  });
 }
 // Read-only confirmation after an ambiguous network response; never replay a write.
 async function inspectAttempt(request){
  const {meetingId,revisionId,expectedVersion,attemptId,expectedDigest}=request;
  check(id(meetingId)&&id(revisionId)&&int(expectedVersion)&&id(attemptId)&&typeof expectedDigest==='string'&&/^[a-f0-9]{64}$/.test(expectedDigest),'INVALID_REQUEST');
  const {uid,auth_time:authTime}=await actor(request.token);
  return repository.transaction(async tx=>{
   const mp='attendanceMeetings/'+meetingId,rp=mp+'/attendanceRevisions/'+revisionId;
   const [a,m,v]=await tx.getMany(['userAccounts/'+uid,mp,rp]);
   check(a?.role==='MASTER_ADMIN'&&a.account_status==='ACTIVE'&&id(a.person_id),'MASTER_REQUIRED');requireCurrentSession(a,authTime);
   const owner=await tx.get('people/'+a.person_id);check(owner?.is_active===true&&owner.user_account_uid===uid,'MASTER_LINK_INVALID');
   check(m?.meeting_id===meetingId&&v?.meeting_id===meetingId&&v.revision_id===revisionId&&int(v.version),'ATTEMPT_REVISION_MISSING');
   const f=v.finalization_candidate,snap=f?.snapshot;
   const exact=f?.attempt_id===attemptId&&f.digest===expectedDigest&&snap?.meeting_id===meetingId&&snap.revision_id===revisionId&&snap.version===expectedVersion&&digestOf(snap)===expectedDigest&&f.version===expectedVersion+1&&v.finalization_attempt_id===attemptId;
   const base={revisionId,version:v.version,latest:m.latest_finalized_revision_id===revisionId,readOnly:true};
   if(exact&&v.state==='CLOSED'&&v.version===expectedVersion+2&&v.finalization_digest===expectedDigest&&[1,2].includes(v.finalized_summary?.schema_version))return {...base,state:'CLOSED_CONFIRMED',official:true};
   if(exact&&v.state==='FINALIZING'&&v.version===expectedVersion+1&&m.active_revision_id===revisionId&&!m.pending_revision_id)return {...base,state:'FROZEN_CONFIRMED',official:false};
   if(Array.isArray(v.recovery_events)&&v.recovery_events.some(e=>e.attempt_id===attemptId&&e.digest===expectedDigest)&&v.version>=expectedVersion+2)return {...base,state:'RECOVERY_RECORDED',official:false};
   return {...base,state:'UNCONFIRMED',official:false};
  });
 }
 return Object.freeze({preview:request=>execute(request,false),freeze:request=>execute(request,true),recover,complete,inspectAttempt});
}
