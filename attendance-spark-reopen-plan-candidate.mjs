// Historical reopen preparation only; no write or activation.
import {verifyPinnedHistoricalManifestCandidate} from './attendance-historical-manifest-candidate.mjs';
const check=(v,c)=>{if(!v)throw Error(c)};
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export async function planSparkHistoricalReopen({meeting,closed,anchor,batch,activity,targetRevisionId,operationId,proof,previousAttempt=null,attemptTracking=false,confirmed=false}){
 check(confirmed&&id(operationId)&&id(targetRevisionId)&&meeting?.meeting_id===closed?.meeting_id&&meeting.active_revision_id===closed.revision_id&&meeting.latest_finalized_revision_id===closed.revision_id&&meeting.pending_revision_id==null,'OFFICIAL_CLOSED_REQUIRED');
 check(closed.state==='CLOSED'&&closed.official_contract==='spark-locked-v1'&&closed.lock_contract==='spark-lock-v1'&&Number.isSafeInteger(closed.revision_no)&&closed.revision_no>=1&&Number.isSafeInteger(closed.version)&&closed.version>=2&&id(closed.lock_operation_id)&&id(closed.close_operation_id),'INVALID_REOPEN_REVISION');
 check(attemptTracking===true||meeting.latest_attempt_revision_id==null,'ATTEMPT_TRACKING_REQUIRED');
 const latestAttempt=meeting.latest_attempt_revision_id??closed.revision_id;
 let nextNo=closed.revision_no+1;
 if(latestAttempt!==closed.revision_id){
  check(previousAttempt?.state==='ABANDONED'&&previousAttempt.meeting_id===meeting.meeting_id&&previousAttempt.revision_id===latestAttempt&&previousAttempt.source_revision_id===closed.revision_id&&Number.isSafeInteger(previousAttempt.revision_no)&&previousAttempt.revision_no>closed.revision_no&&latestAttempt==='rev-'+previousAttempt.revision_no,'INVALID_ABANDONED_PREDECESSOR');
  nextNo=previousAttempt.revision_no+1;
 }
 check(Number.isSafeInteger(nextNo)&&targetRevisionId==='rev-'+nextNo,'INVALID_REOPEN_REVISION');
 check(activity?.schema==='spark-source-activity-v1'&&activity.active_meeting_id===null&&activity.active_revision_id===null&&Number.isSafeInteger(activity.version)&&activity.version>=0,'SOURCE_ACTIVITY_BUSY');
 check(anchor?.schema==='spark-approved-day-lab-v1'&&anchor.date===meeting.meeting_date&&closed.approved_manifest_day===anchor.date&&anchor.manifest_sha256===closed.approved_manifest_sha256&&batch?.sha256===closed.source_sha256,'HISTORICAL_ANCHOR_REQUIRED');
 const h=(await verifyPinnedHistoricalManifestCandidate({batch,meetingDate:meeting.meeting_date,meetingType:meeting.meeting_type,manifest:anchor.manifest,pinnedSha:closed.approved_manifest_sha256})).manifest;
 check(same(h.roster_ids,closed.roster_ids)&&same(h.seat_ids,closed.seat_ids),'HISTORICAL_INVENTORY_MISMATCH');
 const modes=closed.selected_modes;check(Array.isArray(modes)&&modes.length>0&&new Set(modes).size===modes.length&&modes.every(n=>[1,2,3].includes(n)),'INVALID_MODES');
 const limit=modes.reduce((n,m)=>n+(m===1?1:3),0)+(modes.some(m=>m!==1)?h.roster_ids.length:0);
 check(proof?.lock_operation_id===closed.lock_operation_id&&proof.version===closed.version-1&&proof.source_sha256===closed.source_sha256&&proof.next_index===limit,'OFFICIAL_PROOF_REQUIRED');
 const m=meeting.meeting_id,r=targetRevisionId,old=closed.revision_id;
 return {schema:'atasst-spark-reopen-plan-v1',official:false,activationAllowed:false,sourceRevisionId:old,expected:{activeRevisionId:old,latestFinalizedRevisionId:old,sourceVersion:closed.version,activityVersion:activity.version},activityPatch:{active_meeting_id:m,active_revision_id:r,version:activity.version+1},meetingPatch:{pending_revision_id:r,...(attemptTracking===true?{latest_attempt_revision_id:r}:{})},target:{meeting_id:m,revision_id:r,revision_no:nextNo,state:'COPY_IN_PROGRESS',version:0,item_document_count:0,source_sha256:closed.source_sha256,roster_ids:[...h.roster_ids],seat_ids:[...h.seat_ids],selected_modes:[...modes],lock_contract:'spark-lock-v1',approved_manifest_sha256:closed.approved_manifest_sha256,approved_manifest_day:anchor.date,reopen_operation_id:operationId,reopened_from_revision_id:old,pinned_source_sha256:closed.source_sha256,source_revision_id:old,reopen_job_id:operationId},copy:{sourceRevisionId:old,targetRevisionId:r,sourceSha:closed.source_sha256,manifestSha:closed.approved_manifest_sha256,selectedModes:[...modes],expectedRosterIds:[...h.roster_ids],expectedSeatIds:[...h.seat_ids],requiresVerifiedRawObservations:true},preserved:{officialRevisionId:old,memberships:h.memberships.map(x=>({...x})),sourceSha:closed.source_sha256,manifestSha:closed.approved_manifest_sha256}};
}
