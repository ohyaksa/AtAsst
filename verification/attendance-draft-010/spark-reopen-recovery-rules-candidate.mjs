// Candidate only: nonofficial historical correction abandonment is append-only.
import {sparkReferenceRebindRulesCandidate} from './spark-reference-rebind-rules-candidate.mjs';
const once=(s,a,b)=>{if(s.indexOf(a)<0||s.indexOf(a)!==s.lastIndexOf(a))throw Error('ABANDON_BASELINE_CHANGED '+a);return s.replace(a,()=>b)};
export function sparkReopenRecoveryRulesCandidate(){
 let s=sparkReferenceRebindRulesCandidate(),anchor="  match /attendanceMeetings/{m}{allow get,list: if master();";
 const add=`  function nextAttemptNo(m,meet,old){
   let last=meet.get('latest_attempt_revision_id',old.revision_id);
   return last==old.revision_id?old.revision_no+1:abandonedAttemptNo(m,last,old);
  }
  function abandonedAttemptNo(m,last,old){
   let a=get(rv(m,last)).data;
   return a.state=='ABANDONED' && a.meeting_id==m && a.source_revision_id==old.revision_id && a.revision_no is int && a.revision_no>old.revision_no && a.revision_id==last && last=='rev-'+string(a.revision_no)?a.revision_no+1:-1;
  }
  function abandonShape(v,x){
   return v.revision_no is int && v.revision_no>=2 && v.state in ['COPY_IN_PROGRESS','OPEN','LOCKED_REVIEW'] &&
    v.get('pinned_source_sha256','')==v.source_sha256 && safeId(v.source_revision_id) && safeId(v.reopen_operation_id) &&
    x.diff(v).affectedKeys().hasOnly(['state','version','abandon_operation_id','abandoned_by','abandoned_at','abandon_reason']) &&
    x.state=='ABANDONED' && x.version==v.version+1 && safeId(x.abandon_operation_id) &&
    x.abandoned_by==request.auth.uid && x.abandoned_at==request.time && x.abandon_reason in ['USER_CANCELLED','RECOVERY_REQUIRED'];
  }
  function abandonMeetingShape(a,b,m,r,v){
   return a.meeting_id==m && a.get('latest_attempt_revision_id','')==r && a.latest_finalized_revision_id==v.source_revision_id &&
    (v.state=='COPY_IN_PROGRESS'?(a.pending_revision_id==r && a.active_revision_id==v.source_revision_id):(a.pending_revision_id==null && a.active_revision_id==r)) &&
    b.diff(a).affectedKeys().hasOnly(['active_revision_id','pending_revision_id']) && b.active_revision_id==v.source_revision_id && b.pending_revision_id==null;
  }
  function abandonDayShape(a,b,meet,v,m,r){
   return a.date==meet.meeting_date && a.meeting_id==m && a.meeting_type==meet.meeting_type && a.source_sha256==v.source_sha256 &&
    a.revision_id==(v.state=='COPY_IN_PROGRESS'?v.source_revision_id:r) && b.diff(a).affectedKeys().hasOnly(['revision_id']) && b.revision_id==v.source_revision_id;
  }
  function abandonTarget(m,r){
   let v=resource.data;let meet=get(mt(m)).data;let d=dayPath(meet.meeting_date);let old=get(rv(m,v.source_revision_id)).data;
   return master() && v.meeting_id==m && v.revision_id==r && abandonShape(v,request.resource.data) &&
    old.state=='CLOSED' && old.official_contract=='spark-locked-v1' && old.source_sha256==v.source_sha256 &&
    abandonMeetingShape(meet,getAfter(mt(m)).data,m,r,v) && abandonDayShape(get(d).data,getAfter(d).data,meet,v,m,r) &&
    releaseActivity(m,r);
  }
  // Each supporting write requires a before/after target transition. The
  // target's independently mandatory rule checks the entire abandon bundle.
  function abandoning(m,r,v){
   return v.state in ['COPY_IN_PROGRESS','OPEN','LOCKED_REVIEW'] && getAfter(rv(m,r)).data.state=='ABANDONED' &&
    getAfter(rv(m,r)).data.version==v.version+1;
  }
  function abandonMeeting(m){
   let a=resource.data;let r=a.get('latest_attempt_revision_id','');let v=get(rv(m,r)).data;
   return master() && safeId(r) && abandoning(m,r,v) && abandonMeetingShape(a,request.resource.data,m,r,v);
  }
  function abandonDay(date){
   let a=resource.data;let m=a.meeting_id;let r=a.revision_id;let meet=get(mt(m)).data;let v=get(rv(m,r)).data;
   return master() && date==a.date && v.state in ['OPEN','LOCKED_REVIEW'] && abandonDayShape(a,request.resource.data,meet,v,m,r) &&
    abandoning(m,r,v);
  }
  function activityAbandon(g,n){
   let m=g.active_meeting_id;let r=g.active_revision_id;let v=get(rv(m,r)).data;
   return safeId(m) && safeId(r) && held(g,m,r) && idle(n) && abandoning(m,r,v);
  }
  function recoveryActivityTransition(g,n){
   return idle(g)?(n.active_revision_id=='rev-1'?activityAcquire(g,n):activityAcquireCopy(g,n)):
    (safeId(g.active_meeting_id) && safeId(g.active_revision_id) && getAfter(rv(g.active_meeting_id,g.active_revision_id)).data.state=='ABANDONED'?activityAbandon(g,n):activityRelease(g,n));
  }
  function recoveryMeetingTransition(m){
   let a=resource.data;let b=request.resource.data;
   return a.get('latest_finalized_revision_id',null)!=b.get('latest_finalized_revision_id',null)?
    (closePointerTransition(m) && releaseActivity(m,a.active_revision_id)):
    (a.get('pending_revision_id',null)==null && b.get('pending_revision_id',null)!=null?startCopyMeeting(m):
     (a.get('pending_revision_id',null)!=null && b.active_revision_id==a.pending_revision_id?activateCopyMeeting(m):abandonMeeting(m)));
  }
  function recoveryDayTransition(date){
   let a=resource.data;let b=request.resource.data;let v=get(rv(a.meeting_id,a.revision_id)).data;
   return getAfter(rv(a.meeting_id,a.revision_id)).data.state=='ABANDONED'?abandonDay(date):activateCopyDay(date);
  }
`;
 s=once(s,anchor,add+anchor);
 s=once(s,"function copyTargetShape(m,r,old,x){","function copyTargetShape(m,r,old,x,nextNo){");
 s=once(s,"return r=='rev-'+string(old.revision_no+1) && safeId(x.reopen_operation_id)","return nextNo>old.revision_no && r=='rev-'+string(nextNo) && safeId(x.reopen_operation_id)");
 s=once(s,"'revision_no':old.revision_no+1,'state':'COPY_IN_PROGRESS'","'revision_no':nextNo,'state':'COPY_IN_PROGRESS'");
 s=once(s,"copyTargetShape(m,r,old,x) && getAfter(mt(m)).data.pending_revision_id==r","copyTargetShape(m,r,old,x,nextAttemptNo(m,meet,old)) && getAfter(mt(m)).data.pending_revision_id==r && getAfter(mt(m)).data.latest_attempt_revision_id==r");
 s=once(s,"b.diff(a).affectedKeys().hasOnly(['pending_revision_id']) && !exists(rv(m,r))","b.diff(a).affectedKeys().hasOnly(['pending_revision_id','latest_attempt_revision_id']) && b.latest_attempt_revision_id==r && !exists(rv(m,r))");
 s=once(s,"return master() && v.state=='COPY_IN_PROGRESS' && v.meeting_id==m && v.revision_id==r &&\n    j.schema","return master() && v.state=='COPY_IN_PROGRESS' && getAfter(rv(m,r)).data.state=='COPY_IN_PROGRESS' && v.meeting_id==m && v.revision_id==r &&\n    j.schema");
 s=once(s,"allow update: if resource.data.state=='COPY_IN_PROGRESS' ? activateCopyTarget(m,r) : (resource.data.state=='OPEN' ? lockReviewTransition(m,r) : (request.resource.data.state=='OPEN' ? abortTransition(m,r) : closeTransition(m,r)));","allow update: if request.resource.data.state=='ABANDONED' ? abandonTarget(m,r) : (resource.data.state=='COPY_IN_PROGRESS' ? activateCopyTarget(m,r) : (resource.data.state=='OPEN' ? lockReviewTransition(m,r) : (request.resource.data.state=='OPEN' ? abortTransition(m,r) : closeTransition(m,r))));");
 s=once(s,"allow update: if (closePointerTransition(m) && releaseActivity(m,resource.data.active_revision_id)) || startCopyMeeting(m) || activateCopyMeeting(m);","allow update: if recoveryMeetingTransition(m);");
 s=once(s,"allow update: if activateCopyDay(date);","allow update: if recoveryDayTransition(date);");
 s=once(s,"(activityAcquire(resource.data,request.resource.data) || activityRelease(resource.data,request.resource.data) || activityAcquireCopy(resource.data,request.resource.data))","recoveryActivityTransition(resource.data,request.resource.data)");
 return s;
}
