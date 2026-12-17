// Isolated historical activation/reclose, based on verified copy cursor.
import {sparkHistoricalCopyRulesCandidate} from './spark-historical-copy-rules-candidate.mjs';
const once=(s,a,b)=>{if(s.indexOf(a)<0||s.indexOf(a)!==s.lastIndexOf(a))throw Error('RECLOSE_RULES_BASELINE_CHANGED: '+a);return s.replace(a,()=>b);};
const twice=(s,a,b)=>{if(s.split(a).length!==3)throw Error('RECLOSE_RULES_BASELINE_COUNT: '+a);return s.split(a).join(b)};
export function sparkHistoricalRecloseRulesCandidate(){
 let s=sparkHistoricalCopyRulesCandidate(),anchor="  match /attendanceMeetings/{m}{allow get,list: if master();";
 const add=`  function correctionContext(meet,v,m,r){
   return v.revision_no is int && v.revision_no>=2 && v.get('pinned_source_sha256','')==v.source_sha256 &&
    safeId(v.get('source_revision_id','')) && safeId(v.get('reopen_job_id','')) && meet.latest_finalized_revision_id==v.source_revision_id &&
    safeId(v.get('activation_operation_id','')) && safeId(v.get('activated_by','')) && v.activated_at is timestamp &&
    held(get(activityPath()).data,m,r);
  }
  function activationShape(v,x){
   return v.state=='COPY_IN_PROGRESS' && v.version==0 &&
    x.diff(v).affectedKeys().hasOnly(['state','version','activation_operation_id','activated_by','activated_at']) &&
    x.state=='OPEN' && x.version==1 && safeId(x.activation_operation_id) && x.activated_by==request.auth.uid && x.activated_at==request.time;
  }
  function activationMeetingShape(a,b,m,r,v){
   return a.meeting_id==m && a.pending_revision_id==r && a.active_revision_id==a.latest_finalized_revision_id && a.latest_finalized_revision_id==v.source_revision_id &&
    b.diff(a).affectedKeys().hasOnly(['active_revision_id','pending_revision_id']) && b.active_revision_id==r && b.pending_revision_id==null;
  }
  function activationDayShape(a,b,meet,v,m,r){
   return a.date==meet.meeting_date && a.meeting_id==m && a.meeting_type==meet.meeting_type && a.revision_id==v.source_revision_id && a.source_sha256==v.source_sha256 &&
    b.diff(a).affectedKeys().hasOnly(['revision_id']) && b.revision_id==r;
  }
  function copyReady(v,j){
   return j.schema=='spark-reopen-copy-v1' && j.operation_id==v.reopen_operation_id && j.source_revision_id==v.source_revision_id &&
    j.total==copyTotal(v) && j.next_index==j.total;
  }
  function activateCopyTarget(m,r){
   let v=resource.data;let x=request.resource.data;let meet=get(mt(m)).data;let g=get(activityPath()).data;let d=dayPath(meet.meeting_date);
   return master() && activationShape(v,x) && v.meeting_id==m && v.revision_id==r &&
    copyReady(v,get(copyJob(m,r)).data) && held(g,m,r) && getAfter(activityPath()).data==g &&
    activationMeetingShape(meet,getAfter(mt(m)).data,m,r,v) && activationDayShape(get(d).data,getAfter(d).data,meet,v,m,r);
  }
  function activateCopyMeeting(m){
   let a=resource.data;let b=request.resource.data;let r=a.get('pending_revision_id',null);
   return master() && safeId(r) && activationMeetingShape(a,b,m,r,get(rv(m,r)).data) &&
    activationShape(get(rv(m,r)).data,getAfter(rv(m,r)).data);
  }
  function activateCopyDay(date){
   let a=resource.data;let b=request.resource.data;let m=a.meeting_id;let r=b.revision_id;let meet=get(mt(m)).data;let v=get(rv(m,r)).data;
   return master() && date==a.date && safeId(r) && activationDayShape(a,b,meet,v,m,r) &&
    activationMeetingShape(meet,getAfter(mt(m)).data,m,r,v) && activationShape(v,getAfter(rv(m,r)).data);
  }
`;
 s=once(s,anchor,add+anchor);
 s=once(s,"allow update: if resource.data.state=='OPEN' ? lockReviewTransition(m,r) : (request.resource.data.state=='OPEN' ? abortTransition(m,r) : closeTransition(m,r));","allow update: if resource.data.state=='COPY_IN_PROGRESS' ? activateCopyTarget(m,r) : (resource.data.state=='OPEN' ? lockReviewTransition(m,r) : (request.resource.data.state=='OPEN' ? abortTransition(m,r) : closeTransition(m,r)));");
 s=once(s,"|| startCopyMeeting(m);","|| startCopyMeeting(m) || activateCopyMeeting(m);");
 s=once(s,"allow create: if provisionBundle(date,'day'); allow list,update,delete: if false;","allow create: if provisionBundle(date,'day'); allow update: if activateCopyDay(date); allow list,delete: if false;");
 s=once(s,"v.state=='OPEN' && v.revision_no==1 &&","v.state=='OPEN' && (v.revision_no==1 || correctionContext(meet,v,m,r)) &&");
 s=twice(s,"meet.get('latest_finalized_revision_id',null)==null &&","(meet.get('latest_finalized_revision_id',null)==null || correctionContext(meet,v,m,r)) &&");
 s=twice(s,"get(statePath()).data.sha256==v.source_sha256 && getAfter(statePath()).data==get(statePath()).data","(get(statePath()).data.sha256==v.source_sha256 || correctionContext(meet,v,m,r)) && getAfter(statePath()).data==get(statePath()).data");
 s=twice(s,"v.revision_no==1 && v.item_document_count==0","v.revision_no is int && v.revision_no>=1 && v.item_document_count==0");
 s=once(s,"a.get('latest_finalized_revision_id',null)==null &&","(a.get('latest_finalized_revision_id',null)==null || correctionContext(a,get(rv(m,r)).data,m,r)) &&");
 return s;
}
