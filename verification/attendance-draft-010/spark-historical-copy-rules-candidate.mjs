// Isolated start/copy experiment on top of unified weekend Rules. No activation.
import {sparkWeekendCommitRulesCandidate} from './spark-weekend-commit-rules-candidate.mjs';
const once=(s,a,b)=>{if(s.indexOf(a)<0||s.indexOf(a)!==s.lastIndexOf(a))throw Error('REOPEN_RULES_BASELINE_CHANGED: '+a);return s.replace(a,()=>b);};
export function sparkHistoricalCopyRulesCandidate(){
 let s=sparkWeekendCommitRulesCandidate();
 const anchor="  match /attendanceMeetings/{m}{allow get,list: if master();";
 const add=`  function copyJob(m,r){return /databases/$(database)/documents/attendanceMeetings/$(m)/attendanceRevisions/$(r)/reopenCopy/current;}
  function copyTotal(v){return v.selected_modes.size()+v.roster_ids.size()*((2 in v.selected_modes?1:0)+(3 in v.selected_modes?1:0));}
  function copyOldClosed(m,meet,old){
   return old.state=='CLOSED' && old.official_contract=='spark-locked-v1' && old.lock_contract=='spark-lock-v1' &&
    old.meeting_id==m && old.revision_id==meet.active_revision_id && meet.active_revision_id==meet.latest_finalized_revision_id &&
    meet.get('pending_revision_id',null)==null && old.review_decision=='ACKNOWLEDGE_ALL_LOCKED_EVIDENCE' &&
    safeId(old.close_operation_id) && safeId(old.lock_operation_id) && old.revision_no is int && old.revision_no>=1;
  }
  function copyTargetShape(m,r,old,x){
   return r=='rev-'+string(old.revision_no+1) && safeId(x.reopen_operation_id) &&
    x=={'meeting_id':m,'revision_id':r,'revision_no':old.revision_no+1,'state':'COPY_IN_PROGRESS','version':0,'item_document_count':0,
     'source_sha256':old.source_sha256,'roster_ids':old.roster_ids,'seat_ids':old.seat_ids,'selected_modes':old.selected_modes,
     'lock_contract':'spark-lock-v1','approved_manifest_sha256':old.approved_manifest_sha256,'approved_manifest_day':old.approved_manifest_day,
     'reopen_operation_id':x.reopen_operation_id,'reopened_from_revision_id':old.revision_id,'pinned_source_sha256':old.source_sha256,
     'source_revision_id':old.revision_id,'reopen_job_id':x.reopen_operation_id};
  }
  function initialCopyJob(v,j){
   return j=={'schema':'spark-reopen-copy-v1','operation_id':v.reopen_operation_id,'source_revision_id':v.source_revision_id,
    'total':copyTotal(v),'next_index':0,'updated_by':request.auth.uid,'updated_at':request.time};
  }
  function startCopyTarget(m,r){
   let meet=get(mt(m)).data;let old=get(rv(m,meet.active_revision_id)).data;let x=request.resource.data;
   return master() && copyOldClosed(m,meet,old) && closeAnchor(m,old,meet) &&
    copyTargetShape(m,r,old,x) && getAfter(mt(m)).data.pending_revision_id==r &&
    acquireActivity(m,r) && !exists(copyJob(m,r)) && initialCopyJob(x,getAfter(copyJob(m,r)).data);
  }
  function startCopyMeeting(m){
   let a=resource.data;let b=request.resource.data;let r=b.pending_revision_id;
   return master() && safeId(r) && a.active_revision_id==a.latest_finalized_revision_id && a.get('pending_revision_id',null)==null &&
    b.diff(a).affectedKeys().hasOnly(['pending_revision_id']) && !exists(rv(m,r)) &&
    getAfter(rv(m,r)).data.state=='COPY_IN_PROGRESS' && getAfter(rv(m,r)).data.source_revision_id==a.active_revision_id && acquireActivity(m,r);
  }
  function activityAcquireCopy(g,n){
   let m=n.active_meeting_id;let r=n.active_revision_id;let a=get(mt(m)).data;
   return idle(g) && safeId(m) && safeId(r) && held(n,m,r) && a.get('pending_revision_id',null)==null &&
    a.active_revision_id==a.latest_finalized_revision_id && !exists(rv(m,r)) &&
    getAfter(mt(m)).data.pending_revision_id==r && getAfter(rv(m,r)).data.state=='COPY_IN_PROGRESS' && getAfter(rv(m,r)).data.source_revision_id==a.active_revision_id;
  }
  function copying(m,r,v,j){
   return master() && v.state=='COPY_IN_PROGRESS' && v.meeting_id==m && v.revision_id==r &&
    j.schema=='spark-reopen-copy-v1' && j.operation_id==v.reopen_operation_id && j.source_revision_id==v.source_revision_id &&
    j.total==copyTotal(v) && j.next_index is int && j.next_index>=0 && j.next_index<j.total;
  }
  function copyReadable(m,r,n){
   let v=get(rv(m,r)).data;return master() && v.state=='COPY_IN_PROGRESS' && v.meeting_id==m && v.revision_id==r && selectedMode(v.selected_modes,n);
  }
  function copyMode(v,i){
   return i<v.selected_modes.size()?'mode'+string(v.selected_modes[i]):
    (2 in v.selected_modes && i-v.selected_modes.size()<v.roster_ids.size()?'mode2':'mode3');
  }
  function copyPersonId(v,i){
   let k=i-v.selected_modes.size();
   return v.roster_ids[(2 in v.selected_modes && k>=v.roster_ids.size())?k-v.roster_ids.size():k];
  }
  function copyAdvanceShape(a,b){
   return b.diff(a).affectedKeys().hasOnly(['next_index','updated_by','updated_at']) && b.next_index==a.next_index+1 &&
    b.updated_by==request.auth.uid && b.updated_at==request.time;
  }
  function copyAdvance(m,r){
   let v=get(rv(m,r)).data;let a=resource.data;let i=a.next_index;let n=copyMode(v,i);
   return copying(m,r,v,a) && copyAdvanceShape(a,request.resource.data) &&
    (i<v.selected_modes.size()?copyAggregateVerified(m,r,n,v):copyPersonVerified(m,r,n,copyPersonId(v,i),v));
  }
  function copyAggregateVerified(m,r,n,v){
   return !exists(om(m,r,n)) && getAfter(om(m,r,n)).data==get(om(m,v.source_revision_id,n)).data;
  }
  function copyPersonVerified(m,r,n,p,v){
   let x=get(oi(m,v.source_revision_id,n,p)).data;
   return !exists(oi(m,r,n,p)) && getAfter(oi(m,r,n,p)).data==x &&
    (n!='mode3'||x.position_id==null||copySeatVerified(m,r,p,x.position_id,v));
  }
  function copySeatVerified(m,r,p,pos,v){
   return !exists(ol(m,r,pos)) && getAfter(ol(m,r,pos)).data==get(ol(m,v.source_revision_id,pos)).data &&
    getAfter(ol(m,r,pos)).data.person_id==p;
  }
  function copyAggregateCreate(m,r,n){
   let v=get(rv(m,r)).data;let j=get(copyJob(m,r)).data;
   return copying(m,r,v,j) && j.next_index<v.selected_modes.size() && copyMode(v,j.next_index)==n &&
    request.resource.data==get(om(m,v.source_revision_id,n)).data && copyAdvanceShape(j,getAfter(copyJob(m,r)).data);
  }
  function copyPersonCreate(m,r,n,p){
   let v=get(rv(m,r)).data;let j=get(copyJob(m,r)).data;
   return copying(m,r,v,j) && j.next_index>=v.selected_modes.size() && copyMode(v,j.next_index)==n && copyPersonId(v,j.next_index)==p &&
    request.resource.data==get(oi(m,v.source_revision_id,n,p)).data && copyAdvanceShape(j,getAfter(copyJob(m,r)).data);
  }
  function copySeatCreate(m,r,n,pos){
   let v=get(rv(m,r)).data;let j=get(copyJob(m,r)).data;let p=copyPersonId(v,j.next_index);
   return copying(m,r,v,j) && j.next_index>=v.selected_modes.size() && n=='mode3' && copyMode(v,j.next_index)==n &&
    get(oi(m,v.source_revision_id,n,p)).data.position_id==pos && request.resource.data==get(ol(m,v.source_revision_id,pos)).data &&
    request.resource.data.person_id==p && copyAdvanceShape(j,getAfter(copyJob(m,r)).data);
  }
  match /attendanceMeetings/{m}/attendanceRevisions/{r}/reopenCopy/current {
   allow get: if master();
   allow create: if master() && !exists(rv(m,r)) && getAfter(rv(m,r)).data.state=='COPY_IN_PROGRESS' &&
    getAfter(mt(m)).data.pending_revision_id==r && initialCopyJob(getAfter(rv(m,r)).data,request.resource.data);
   allow update: if copyAdvance(m,r);
   allow list,delete: if false;
  }
`;
 s=once(s,anchor,add+anchor);
 s=once(s,"allow update: if closePointerTransition(m) && releaseActivity(m,resource.data.active_revision_id);","allow update: if (closePointerTransition(m) && releaseActivity(m,resource.data.active_revision_id)) || startCopyMeeting(m);");
 s=once(s,"allow create: if r=='rev-1' && m=='meeting-'+request.resource.data.approved_manifest_day && provisionBundle(request.resource.data.approved_manifest_day,'revision');","allow create: if (r=='rev-1' && m=='meeting-'+request.resource.data.approved_manifest_day && provisionBundle(request.resource.data.approved_manifest_day,'revision')) || startCopyTarget(m,r);");
 s=once(s,"(activityAcquire(resource.data,request.resource.data) || activityRelease(resource.data,request.resource.data))","(activityAcquire(resource.data,request.resource.data) || activityRelease(resource.data,request.resource.data) || activityAcquireCopy(resource.data,request.resource.data))");
 s=once(s,"(observationOpen(m,r,n) || lockReviewReadable(m,r,n)) && n in ['mode1','mode2','mode3']","(observationOpen(m,r,n) || lockReviewReadable(m,r,n) || copyReadable(m,r,n)) && n in ['mode1','mode2','mode3']");
 s=once(s,"(observationOpen(m,r,n) || lockReviewReadable(m,r,n)) && n in ['mode2','mode3']","(observationOpen(m,r,n) || lockReviewReadable(m,r,n) || copyReadable(m,r,n)) && n in ['mode2','mode3']");
 s=once(s,"(observationOpen(m,r,n) || lockReviewReadable(m,r,n)) && n=='mode3'","(observationOpen(m,r,n) || lockReviewReadable(m,r,n) || copyReadable(m,r,n)) && n=='mode3'");
 s=once(s,"allow create: if observationOpen(m,r,n) && sourceStillCurrent(m,r) && countsShape(request.resource.data,m,r,n) && request.resource.data.revision==1;","allow create: if (observationOpen(m,r,n) && sourceStillCurrent(m,r) && countsShape(request.resource.data,m,r,n) && request.resource.data.revision==1) || copyAggregateCreate(m,r,n);");
 s=once(s,"allow create: if observationOpen(m,r,n) && sourceStillCurrent(m,r) && obsPerson(request.resource.data,m,r,n,p) && request.resource.data.revision==1 && obsLockAfter(m,r,p,request.resource.data.position_id);","allow create: if (observationOpen(m,r,n) && sourceStillCurrent(m,r) && obsPerson(request.resource.data,m,r,n,p) && request.resource.data.revision==1 && obsLockAfter(m,r,p,request.resource.data.position_id)) || copyPersonCreate(m,r,n,p);");
 s=once(s,"allow create: if observationOpen(m,r,n) && sourceStillCurrent(m,r) && n=='mode3' && safeId(s) && s in observationRevision(m,r).seat_ids","allow create: if copySeatCreate(m,r,n,s) || (observationOpen(m,r,n) && sourceStillCurrent(m,r) && n=='mode3' && safeId(s) && s in observationRevision(m,r).seat_ids");
 s=once(s,"&& getAfter(oi(m,r,n,request.resource.data.person_id)).data.updated_by==request.auth.uid;","&& getAfter(oi(m,r,n,request.resource.data.person_id)).data.updated_by==request.auth.uid);");
 return s;
}
