import {requireCurrentSession} from './account-session.mjs';
/* Trusted server-only reopen copy. Explicit release gates; no automatic activation.
 * readClosedItems must return all canonical rows within the SAME transaction. */
import {createHash} from 'node:crypto';
import {verifyObservationInventory} from './canonical-inventory.mjs';
import {planReopen,nextReopenCopy} from './attendance-reopen-plan.mjs';
import {bindingFromSource,validateBinding,normalizeObservation,guestTotals} from '../attendance-mode-store.mjs';
const check=(ok,c)=>{if(!ok)throw Error(c);};
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
const int=x=>Number.isSafeInteger(x)&&x>=0;
const stable=x=>Array.isArray(x)?x.map(stable):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
const digest=x=>createHash('sha256').update(JSON.stringify(stable(x))).digest('hex');
const rp=(m,r)=>'attendanceMeetings/'+m+'/attendanceRevisions/'+r;
export function createReopenExecutor({repository,verifyToken,readClosedItems,clock=()=>new Date(),enabled=false,allowActivate=false,verifyLegacyInventory=null,strictObservationInventory=false,sourceSummaryVersion=null,pinHistoricalSource=false}){
 check(typeof repository?.transaction==='function'&&typeof verifyToken==='function','TRUSTED_ADAPTER_REQUIRED');
 async function actor(req){check(enabled===true,'REOPEN_NOT_ENABLED');const v=await verifyToken(req.token);check(id(v?.uid)&&v.firebase?.sign_in_provider==='google.com','MASTER_REQUIRED');return v;}
 async function auth(tx,uid,authTime){const a=await tx.get('userAccounts/'+uid);check(a?.role==='MASTER_ADMIN'&&a.account_status==='ACTIVE'&&id(a.person_id),'MASTER_REQUIRED');requireCurrentSession(a,authTime);const p=await tx.get('people/'+a.person_id);check(p?.is_active===true&&p.user_account_uid===uid,'MASTER_LINK_INVALID');}
 async function start(req){
  const {uid,auth_time:authTime}=await actor(req),{meetingId,sourceRevisionId,targetRevisionId,jobId,expectedVersion}=req,reason=typeof req.reason==='string'?req.reason.trim():'';
  check([meetingId,sourceRevisionId,targetRevisionId,jobId].every(id)&&int(expectedVersion)&&reason.length>0&&reason.length<=300,'INVALID_REOPEN_REQUEST');
  check(typeof readClosedItems==='function','CANONICAL_READER_REQUIRED');
  return repository.transaction(async tx=>{
   await auth(tx,uid,authTime);const mp='attendanceMeetings/'+meetingId,sp=rp(meetingId,sourceRevisionId),tp=rp(meetingId,targetRevisionId),jp='attendanceReopenJobs/'+jobId;
   const [m,s,t,j]=await tx.getMany([mp,sp,tp,jp]);
   check(m?.meeting_id===meetingId&&s?.revision_id===sourceRevisionId&&s.version===expectedVersion,'STALE_REOPEN_SOURCE');
   if(sourceSummaryVersion!==null)check(s?.finalized_summary?.schema_version===sourceSummaryVersion,'REOPEN_SCHEMA_MISMATCH');
   if(j){check(j.meeting_id===meetingId&&j.source_revision_id===sourceRevisionId&&j.target_revision_id===targetRevisionId&&j.source_version===expectedVersion&&j.created_by===uid&&j.reason===reason&&m.pending_revision_id===targetRevisionId&&t?.reopen_job_id===jobId,'REOPEN_JOB_CONFLICT');return {jobId,status:j.status,copied:j.copied_count,replayed:true};}
   check(!t,'REOPEN_TARGET_EXISTS');const items=await readClosedItems(tx,{meetingId,revisionId:sourceRevisionId});
   const plan=planReopen({meeting:m,sourceRevision:s,sourceItems:items,targetRevisionId,jobId});
   const byKey=new Map(items.map(i=>[i.participant_key,i])),hashes=plan.job.manifest_item_keys.map(k=>digest(byKey.get(k)));
   let pin={};
   if(pinHistoricalSource && s.finalized_summary?.schema_version===2){
    const snap=s.finalization_candidate?.snapshot,hash=s.source_sha256;
    check(/^[a-f0-9]{64}$/.test(hash)&&snap?.source_sha256===hash&&snap.meeting_id===meetingId&&snap.revision_id===sourceRevisionId&&snap.meeting_date===m.meeting_date&&snap.meeting_type===m.meeting_type&&s.finalization_candidate.digest===s.finalization_digest&&digest(snap)===s.finalization_digest,'FROZEN_EVIDENCE_REQUIRED');
    const [batch,day]=await tx.getMany(['sourceImportBatches/'+hash,'attendanceMeetingDays/'+m.meeting_date]);
    check(batch?.schema==='atasst-private-source-v1'&&batch.sha256===hash&&typeof batch.payload_json==='string'&&createHash('sha256').update(batch.payload_json).digest('hex')===hash,'SOURCE_PAYLOAD_INVALID');
    validateBinding(bindingFromSource(JSON.parse(batch.payload_json),hash,s.selected_modes),s);
    check(day?.date===m.meeting_date&&day.meeting_type===m.meeting_type&&day.meeting_id===meetingId&&day.revision_id===sourceRevisionId&&day.source_sha256===hash,'REOPEN_DATE_POINTER_MISMATCH');
    pin={pinned_source_sha256:hash};
   }
   const now=clock().toISOString();
   tx.create(tp,{...plan.target,...pin,source_revision_id:sourceRevisionId});
   tx.create(jp,{...plan.job,...pin,source_version:expectedVersion,manifest_item_digests:hashes,created_by:uid,created_at:now,reason});
   tx.update(mp,plan.meetingPatch);return {jobId,status:'RUNNING',copied:0,total:hashes.length,activationAllowed:false};
  });
 }
 async function copy(req){
  const {uid,auth_time:authTime}=await actor(req),{jobId,expectedIndex}=req;check(id(jobId)&&int(expectedIndex),'INVALID_REOPEN_REQUEST');
  return repository.transaction(async tx=>{
   await auth(tx,uid,authTime);const jp='attendanceReopenJobs/'+jobId,j=await tx.get(jp);check(j&&[j.meeting_id,j.source_revision_id,j.target_revision_id].every(id),'REOPEN_JOB_MISSING');
   const mp='attendanceMeetings/'+j.meeting_id,sp=rp(j.meeting_id,j.source_revision_id),tp=rp(j.meeting_id,j.target_revision_id);
   const [m,s,t]=await tx.getMany([mp,sp,tp]);check(s?.version===j.source_version&&t?.reopen_job_id===jobId&&Array.isArray(j.manifest_item_digests)&&j.manifest_item_digests.length===j.manifest_count,'REOPEN_SOURCE_CHANGED');
   if(expectedIndex===j.next_index-1&&j.last_committed_item_key===j.manifest_item_keys[expectedIndex]){
    check(m?.pending_revision_id===j.target_revision_id&&m.latest_finalized_revision_id===j.source_revision_id&&s.state==='CLOSED'&&t.state==='COPY_IN_PROGRESS','REOPEN_STATE_MISMATCH');
    const key=j.last_committed_item_key,row=await tx.get(tp+'/items/'+key);check(row&&digest(row)===j.manifest_item_digests[expectedIndex],'REOPEN_REPLAY_MISMATCH');return {copied:j.copied_count,replayed:true,complete:j.next_index===j.manifest_count,activationAllowed:false};
   }
   check(expectedIndex===j.next_index,'STALE_REOPEN_CURSOR');const key=j.manifest_item_keys[j.next_index];
   const [sourceItem,targetItem]=key?await tx.getMany([sp+'/items/'+key,tp+'/items/'+key]):[null,null];
   const plan=nextReopenCopy({meeting:m,sourceRevision:s,targetRevision:t,job:j,expectedIndex,sourceItem,targetItem});
   if(plan.complete)return {copied:j.copied_count,complete:true,activationAllowed:false};
   check(digest(sourceItem)===j.manifest_item_digests[j.next_index],'REOPEN_SOURCE_CHANGED');
   tx.create(tp+'/items/'+key,plan.item);tx.update(jp,plan.jobPatch);
   return {copied:plan.jobPatch.copied_count,complete:plan.jobPatch.copied_count===j.manifest_count,activationAllowed:false};
  });
 }
 // Atomic observation copy + activation candidate. Requires an independently reviewed legacy
 // inventory verifier (canonical rows and meeting-level occupancy); never infer unknown legacy data.
 async function activate(req){
  const {uid,auth_time:authTime}=await actor(req),{jobId}=req;
  check(allowActivate===true&&typeof verifyLegacyInventory==='function','REOPEN_ACTIVATION_NOT_ENABLED');check(id(jobId),'INVALID_REOPEN_REQUEST');
  return repository.transaction(async tx=>{
   await auth(tx,uid,authTime);const jp='attendanceReopenJobs/'+jobId,j=await tx.get(jp);check(j&&[j.meeting_id,j.source_revision_id,j.target_revision_id].every(id),'REOPEN_JOB_MISSING');
   const mp='attendanceMeetings/'+j.meeting_id,sp=rp(j.meeting_id,j.source_revision_id),tp=rp(j.meeting_id,j.target_revision_id);
   const [m,s,t,current]=await tx.getMany([mp,sp,tp,'sourceImportState/current']);
   if(j.status==='COMPLETED'){check(m?.active_revision_id===j.target_revision_id&&m.latest_finalized_revision_id===j.source_revision_id&&!m.pending_revision_id&&t?.state==='OPEN'&&t.reopen_job_id===jobId,'REOPEN_REPLAY_MISMATCH');return {state:'OPEN',revisionId:j.target_revision_id,replayed:true};}
   check(j.status==='RUNNING'&&m?.active_revision_id===j.source_revision_id&&m.latest_finalized_revision_id===j.source_revision_id&&m.pending_revision_id===j.target_revision_id&&s?.state==='CLOSED'&&s.version===j.source_version&&t?.state==='COPY_IN_PROGRESS'&&t.reopen_job_id===jobId,'REOPEN_STATE_MISMATCH');
   check(Array.isArray(j.manifest_item_keys)&&Array.isArray(j.manifest_item_digests)&&j.manifest_count===j.manifest_item_keys.length&&j.manifest_count===j.manifest_item_digests.length&&new Set(j.manifest_item_keys).size===j.manifest_count&&j.copied_count===j.manifest_count&&j.next_index===j.manifest_count&&s.item_document_count===j.manifest_count&&j.manifest_count<=10149,'REOPEN_COPY_INCOMPLETE');
   const frozen=s.finalization_candidate,snap=frozen?.snapshot;check(frozen?.digest===s.finalization_digest&&snap&&digest(snap)===frozen.digest&&snap.meeting_id===j.meeting_id&&snap.revision_id===j.source_revision_id&&snap.meeting_date===m.meeting_date&&snap.meeting_type===m.meeting_type,'FROZEN_EVIDENCE_REQUIRED');
   check(j.pinned_source_sha256===t.pinned_source_sha256,'REOPEN_SOURCE_CHANGED');
   const p=j.pinned_source_sha256?{sha256:j.pinned_source_sha256}:current;
   check(p?.sha256===s.source_sha256&&snap.source_sha256===p.sha256,'SOURCE_POINTER_CHANGED');
   const batch=await tx.get('sourceImportBatches/'+p.sha256);check(batch?.schema==='atasst-private-source-v1'&&batch.sha256===p.sha256&&typeof batch.payload_json==='string'&&createHash('sha256').update(batch.payload_json).digest('hex')===p.sha256,'SOURCE_PAYLOAD_INVALID');
   const binding=bindingFromSource(JSON.parse(batch.payload_json),p.sha256,s.selected_modes);validateBinding(binding,s);
   const modes=s.selected_modes;check(Array.isArray(modes)&&modes.length>0&&modes.length<=3&&new Set(modes).size===modes.length&&modes.every(x=>[1,2,3].includes(x))&&JSON.stringify([...modes].sort())===JSON.stringify(snap.selected_modes)&&Array.isArray(snap.evidence)&&snap.evidence.length===modes.length,'MODE_MANIFEST_MISMATCH');
   check(typeof m.meeting_date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(m.meeting_date),'INVALID_MEETING_DATE');
   const dp='attendanceMeetingDays/'+m.meeting_date,day=await tx.get(dp);check(day?.date===m.meeting_date&&day.meeting_id===j.meeting_id&&day.revision_id===j.source_revision_id&&day.meeting_type===m.meeting_type&&day.source_sha256===p.sha256,'REOPEN_DATE_POINTER_MISMATCH');
   const keys=j.manifest_item_keys;check(keys.every(id),'INVALID_REOPEN_MANIFEST');
   const canon=await tx.getMany(keys.flatMap(k=>[sp+'/items/'+k,tp+'/items/'+k]));for(let i=0;i<keys.length;i++){check(canon[i*2]&&canon[i*2+1]&&digest(canon[i*2])===j.manifest_item_digests[i]&&digest(canon[i*2+1])===j.manifest_item_digests[i],'REOPEN_CANONICAL_COPY_MISMATCH');}
   // Verifier must check complete inventories, including unexpected documents, old canonical
   // seatOccupancies compatibility, and the target item revision ownership. No writes.
   check(await verifyLegacyInventory(tx,{meeting:m,sourceRevision:s,targetRevision:t,job:j,binding})===true,'LEGACY_INVENTORY_UNVERIFIED');
   if(strictObservationInventory){await verifyObservationInventory(tx,{meetingId:j.meeting_id,revisionId:j.source_revision_id,modes,binding});await verifyObservationInventory(tx,{meetingId:j.meeting_id,revisionId:j.target_revision_id,modes,binding,empty:true});}
   const people=[...binding.personIds].sort(),seats=[...binding.seatIds].sort(),writes=[];
   for(const n of [...modes].sort()){
    const e=snap.evidence.find(x=>x.mode===n),root='/modeObservations/mode'+n;check(e&&e.aggregate&&Array.isArray(e.items)&&Array.isArray(e.locks),'FROZEN_MODE_MISSING');
    const expectedItems=n===1?[]:people,expectedLocks=n===3?seats:[];
    check(JSON.stringify(e.items.map(x=>x.person_id))===JSON.stringify(expectedItems)&&JSON.stringify(e.locks.map(x=>x.seat_id))===JSON.stringify(expectedLocks),'FROZEN_MANIFEST_MISMATCH');
    const refs=[root,...expectedItems.map(k=>root+'/items/'+k),...expectedLocks.map(k=>root+'/seatLocks/'+k)],docs=await tx.getMany(refs.flatMap(k=>[sp+k,tp+k]));
    const occupied=new Map();
    for(let i=0;i<refs.length;i++){
     const x=docs[i*2],target=docs[i*2+1];check(target==null,'REOPEN_OBSERVATION_TARGET_EXISTS');
     if(i===0){check(x&&x.source_sha256===p.sha256&&digest({revision:x.revision,operation_id:x.operation_id,counts:x.counts,guest_counts:x.guest_counts??null})===digest(e.aggregate),'FROZEN_AGGREGATE_MISMATCH');check(Array.isArray(x.counts)&&x.counts.length===(n===1?6:2)&&x.counts.every(v=>int(v)&&v<=9999),'INVALID_COUNTS');if(x.guest_counts!=null)check(n!==1&&JSON.stringify(guestTotals(x.guest_counts))===JSON.stringify(x.counts),'GUEST_TOTAL_MISMATCH');else check(n!==3,'MODE3_GUEST_DETAILS_REQUIRED');}
     else if(i<=expectedItems.length){const pid=expectedItems[i-1],obs=e.items[i-1].observation;check(!!x===!!obs,'FROZEN_OBSERVATION_MISMATCH');if(x){check(x.person_id===pid&&x.source_sha256===p.sha256&&digest({revision:x.revision,operation_id:x.operation_id,status:x.status,position_id:x.position_id})===digest(obs),'FROZEN_OBSERVATION_MISMATCH');const normal=normalizeObservation(n,pid,x.status==='UNSELECTED'?null:n===3&&x.status==='IN_PERSON'?x.position_id:x.status,binding);check(normal.status===x.status&&normal.position_id===x.position_id,'INVALID_OBSERVATION');if(x.position_id){check(!occupied.has(x.position_id),'DUPLICATE_SEAT');occupied.set(x.position_id,pid);}}}
     else{const k=i-1-expectedItems.length,sid=expectedLocks[k],pid=e.locks[k].person_id;check((x?.person_id??null)===pid&&(occupied.get(sid)??null)===pid&&(!x||x.position_id===sid&&x.source_sha256===p.sha256),'FROZEN_LOCK_MISMATCH');}
     if(x)writes.push({path:tp+refs[i],value:x});
    }
   }
   // At most 150 persons, 150 occupied locks, and 3 aggregates => 453 + 4 control writes.
   check(writes.length<=470&&Buffer.byteLength(JSON.stringify(writes),'utf8')<5000000,'REOPEN_TRANSACTION_LIMIT');
   for(const x of writes)tx.create(x.path,x.value);
   tx.update(tp,{state:'OPEN',version:1,item_document_count:j.manifest_count,source_sha256:p.sha256,roster_ids:[...binding.personIds],seat_ids:[...binding.seatIds],selected_modes:[...modes],reopened_at:clock().toISOString()});
   tx.update(mp,{active_revision_id:j.target_revision_id,pending_revision_id:null});tx.update(dp,{revision_id:j.target_revision_id});tx.update(jp,{status:'COMPLETED',completed_by:uid,completed_at:clock().toISOString()});
   return {state:'OPEN',revisionId:j.target_revision_id,copiedObservations:writes.length,replayed:false};
  });
 }
 return Object.freeze({start,copy,activate});
}
