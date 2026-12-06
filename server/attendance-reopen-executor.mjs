/* Trusted server-only reopen copy. Explicit release gates; no automatic activation.
 * readClosedItems must return all canonical rows within the SAME transaction. */
import {createHash} from 'node:crypto';
import {planReopen,nextReopenCopy} from './attendance-reopen-plan.mjs';
const check=(ok,c)=>{if(!ok)throw Error(c);};
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
const int=x=>Number.isSafeInteger(x)&&x>=0;
const stable=x=>Array.isArray(x)?x.map(stable):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
const digest=x=>createHash('sha256').update(JSON.stringify(stable(x))).digest('hex');
const rp=(m,r)=>'attendanceMeetings/'+m+'/attendanceRevisions/'+r;
export function createReopenExecutor({repository,verifyToken,readClosedItems,clock=()=>new Date(),enabled=false}){
 check(typeof repository?.transaction==='function'&&typeof verifyToken==='function','TRUSTED_ADAPTER_REQUIRED');
 async function actor(req){check(enabled===true,'REOPEN_NOT_ENABLED');const v=await verifyToken(req.token);check(id(v?.uid)&&v.firebase?.sign_in_provider==='google.com','MASTER_REQUIRED');return v.uid;}
 async function auth(tx,uid){const a=await tx.get('userAccounts/'+uid);check(a?.role==='MASTER_ADMIN'&&a.account_status==='ACTIVE'&&id(a.person_id),'MASTER_REQUIRED');const p=await tx.get('people/'+a.person_id);check(p?.is_active===true&&p.user_account_uid===uid,'MASTER_LINK_INVALID');}
 async function start(req){
  const uid=await actor(req),{meetingId,sourceRevisionId,targetRevisionId,jobId,expectedVersion}=req,reason=typeof req.reason==='string'?req.reason.trim():'';
  check([meetingId,sourceRevisionId,targetRevisionId,jobId].every(id)&&int(expectedVersion)&&reason.length>0&&reason.length<=300,'INVALID_REOPEN_REQUEST');
  check(typeof readClosedItems==='function','CANONICAL_READER_REQUIRED');
  return repository.transaction(async tx=>{
   await auth(tx,uid);const mp='attendanceMeetings/'+meetingId,sp=rp(meetingId,sourceRevisionId),tp=rp(meetingId,targetRevisionId),jp='attendanceReopenJobs/'+jobId;
   const [m,s,t,j]=await tx.getMany([mp,sp,tp,jp]);
   check(m?.meeting_id===meetingId&&s?.revision_id===sourceRevisionId&&s.version===expectedVersion,'STALE_REOPEN_SOURCE');
   if(j){check(j.meeting_id===meetingId&&j.source_revision_id===sourceRevisionId&&j.target_revision_id===targetRevisionId&&j.source_version===expectedVersion&&j.created_by===uid&&j.reason===reason&&m.pending_revision_id===targetRevisionId&&t?.reopen_job_id===jobId,'REOPEN_JOB_CONFLICT');return {jobId,status:j.status,copied:j.copied_count,replayed:true};}
   check(!t,'REOPEN_TARGET_EXISTS');const items=await readClosedItems(tx,{meetingId,revisionId:sourceRevisionId});
   const plan=planReopen({meeting:m,sourceRevision:s,sourceItems:items,targetRevisionId,jobId});
   const byKey=new Map(items.map(i=>[i.participant_key,i])),hashes=plan.job.manifest_item_keys.map(k=>digest(byKey.get(k)));
   const now=clock().toISOString();
   tx.create(tp,{...plan.target,source_revision_id:sourceRevisionId});
   tx.create(jp,{...plan.job,source_version:expectedVersion,manifest_item_digests:hashes,created_by:uid,created_at:now,reason});
   tx.update(mp,plan.meetingPatch);return {jobId,status:'RUNNING',copied:0,total:hashes.length,activationAllowed:false};
  });
 }
 async function copy(req){
  const uid=await actor(req),{jobId,expectedIndex}=req;check(id(jobId)&&int(expectedIndex),'INVALID_REOPEN_REQUEST');
  return repository.transaction(async tx=>{
   await auth(tx,uid);const jp='attendanceReopenJobs/'+jobId,j=await tx.get(jp);check(j&&[j.meeting_id,j.source_revision_id,j.target_revision_id].every(id),'REOPEN_JOB_MISSING');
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
 return Object.freeze({start,copy});
}
