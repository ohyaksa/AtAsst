/* Existing COPY_IN_PROGRESS/job cursor contract, preparation only. No OPEN activation. */
import {selectClosed} from './closed-statistics.mjs';
const check=(ok,c)=>{if(!ok)throw Error(c);};
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(v);
export function planReopen({meeting,sourceRevision,sourceItems,targetRevisionId,jobId}){
 const closed=selectClosed(meeting,sourceRevision);check(closed&&meeting.active_revision_id===closed.revision_id&&!meeting.pending_revision_id,'CLOSED_ACTIVE_REQUIRED');
 check(id(targetRevisionId)&&targetRevisionId!==closed.revision_id&&id(jobId),'INVALID_REOPEN_ID');
 check(Array.isArray(sourceItems)&&Number.isSafeInteger(sourceRevision.item_document_count)&&sourceItems.length===sourceRevision.item_document_count&&sourceItems.length===(closed.finalized_summary.schema_version===2?(closed.finalized_summary.regular?.item_count??0):closed.finalized_summary.all.item_count),'REOPEN_MANIFEST_COUNT_MISMATCH');
 const keys=sourceItems.map(x=>x.participant_key);check(keys.every(id)&&new Set(keys).size===keys.length,'INVALID_REOPEN_MANIFEST');
 const sorted=[...keys].sort();
 return {meetingPatch:{pending_revision_id:targetRevisionId},target:{meeting_id:meeting.meeting_id,revision_id:targetRevisionId,revision_no:closed.revision_no+1,state:'COPY_IN_PROGRESS',version:0,item_document_count:0,reopen_job_id:jobId},job:{meeting_id:meeting.meeting_id,source_revision_id:closed.revision_id,target_revision_id:targetRevisionId,manifest_item_keys:sorted,manifest_count:sorted.length,next_index:0,copied_count:0,last_committed_item_key:null,status:'RUNNING'},activationAllowed:false};
}
export function nextReopenCopy({meeting,sourceRevision,targetRevision,job,expectedIndex,sourceItem,targetItem}){
 check(job?.status==='RUNNING'&&meeting?.meeting_id===job.meeting_id&&meeting.active_revision_id===job.source_revision_id&&meeting.latest_finalized_revision_id===job.source_revision_id&&meeting.pending_revision_id===job.target_revision_id,'REOPEN_POINTER_MISMATCH');
 check(sourceRevision?.state==='CLOSED'&&targetRevision?.state==='COPY_IN_PROGRESS'&&sourceRevision.revision_id===job.source_revision_id&&targetRevision.revision_id===job.target_revision_id,'REOPEN_STATE_MISMATCH');
 check(Array.isArray(job.manifest_item_keys)&&job.manifest_count===job.manifest_item_keys.length&&new Set(job.manifest_item_keys).size===job.manifest_count&&sourceRevision.item_document_count===job.manifest_count&&Number.isSafeInteger(job.next_index)&&job.next_index>=0&&job.next_index<=job.manifest_count&&job.copied_count===job.next_index,'REOPEN_CURSOR_INVALID');
 check(expectedIndex===job.next_index,'STALE_REOPEN_CURSOR');
 if(job.next_index===job.manifest_count)return {complete:true,activationAllowed:false};
 const key=job.manifest_item_keys[job.next_index];check(id(key)&&sourceItem?.participant_key===key&&targetItem==null,'REOPEN_ITEM_MISMATCH_OR_ALREADY_EXISTS');
 return {complete:false,key,item:{...sourceItem},jobPatch:{next_index:job.next_index+1,copied_count:job.copied_count+1,last_committed_item_key:key},activationAllowed:false};
}
