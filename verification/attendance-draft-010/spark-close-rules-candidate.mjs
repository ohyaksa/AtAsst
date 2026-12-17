// Isolated candidate: first official locked-evidence revision only. NOT deployable.
// No arbitrary client-written summary and no mutation of legacy CLOSED revisions.
import {sparkProvisionRulesCandidate} from './spark-provision-rules-candidate.mjs';
const once=(s,a,b)=>{if(s.indexOf(a)<0||s.indexOf(a)!==s.lastIndexOf(a))throw Error('CLOSE_BASELINE_CHANGED: '+a);return s.replace(a,b);};
export function sparkCloseRulesCandidate(){
 let rules=sparkProvisionRulesCandidate();
 const anchor="  match /attendanceMeetings/{m}{allow get,list: if master();";
 const helper=`  function sparkCloseShape(v,x){
   return v.get('lock_contract','')=='spark-lock-v1' && v.state=='LOCKED_REVIEW' &&
    v.revision_no==1 && v.item_document_count==0 && v.version is int && v.version>0 &&
    safeId(v.lock_operation_id) && sha(v.get('approved_manifest_sha256','')) &&
    !v.keys().hasAny(['finalized_summary','finalization_digest','official_contract','closed_at','closed_by','close_operation_id','review_decision']) &&
    x.diff(v).affectedKeys().hasOnly(['state','version','official_contract','closed_at','closed_by','close_operation_id','review_decision']) &&
    x.state=='CLOSED' && x.version==v.version+1 && x.official_contract=='spark-locked-v1' &&
    x.closed_by==request.auth.uid && x.closed_at==request.time && safeId(x.close_operation_id) &&
    x.review_decision=='ACKNOWLEDGE_ALL_LOCKED_EVIDENCE';
  }
  function closeAnchor(m,v,meet){
   let a=get(approvedDayPath(meet.meeting_date)).data;
   let h=a.manifest;
   return a.schema=='spark-approved-day-lab-v1' && a.date==meet.meeting_date &&
    v.approved_manifest_day==a.date && v.approved_manifest_sha256==a.manifest_sha256 &&
    h.meeting_date==a.date && h.meeting_type==meet.meeting_type && h.source_sha256==v.source_sha256 &&
    h.roster_ids==v.roster_ids && h.seat_ids==v.seat_ids && h.memberships.size()==v.roster_ids.size() &&
    m=='meeting-'+a.date;
  }
  function closeProof(m,r,v){
   let p=get(proofPath(m,r,v.lock_operation_id)).data;
   return p.version==v.version && p.lock_operation_id==v.lock_operation_id &&
    p.source_sha256==v.source_sha256 && p.next_index==proofLimit(v);
  }
  function closePointerShape(m,r,a,b){
   return a.meeting_id==m && a.active_revision_id==r && a.get('pending_revision_id',null)==null &&
    a.get('latest_finalized_revision_id',null)==null &&
    b.diff(a).affectedKeys().hasOnly(['latest_finalized_revision_id']) && b.latest_finalized_revision_id==r;
  }
  function closeTransition(m,r){
   let v=resource.data;
   let x=request.resource.data;
   let meet=get(mt(m)).data;
   return master() && v.meeting_id==m && v.revision_id==r && sparkCloseShape(v,x) &&
    closePointerShape(m,r,meet,getAfter(mt(m)).data) && validObservationDay(meet,v,m,r) &&
    closeAnchor(m,v,meet) && closeProof(m,r,v);
  }
  function closePointerTransition(m){
   let a=resource.data;
   let b=request.resource.data;
   let r=a.active_revision_id;
   let old=get(rv(m,r)).data;
   let next=getAfter(rv(m,r)).data;
   return master() && safeId(r) && closePointerShape(m,r,a,b) &&
    old.meeting_id==m && old.revision_id==r && sparkCloseShape(old,next);
  }
  function officialLockedReadable(m,r){
   let v=get(rv(m,r)).data;
   return master() && v.state=='CLOSED' && v.get('official_contract','')=='spark-locked-v1' &&
    v.meeting_id==m && v.revision_id==r && get(mt(m)).data.latest_finalized_revision_id==r;
  }
`;
 rules=once(rules,anchor,helper+anchor);
 rules=once(rules,"allow update: if lockReviewTransition(m,r) || abortTransition(m,r);","allow update: if resource.data.state=='OPEN' ? lockReviewTransition(m,r) : (request.resource.data.state=='OPEN' ? abortTransition(m,r) : closeTransition(m,r));");
 rules=once(rules,"provisionBundle(request.resource.data.meeting_date,'meeting'); allow update,delete: if false;","provisionBundle(request.resource.data.meeting_date,'meeting'); allow update: if closePointerTransition(m); allow delete: if false;");
 rules=once(rules,"v.revision_id==r && v.state=='LOCKED_REVIEW' && selectedMode(v.selected_modes,n);","v.revision_id==r && (v.state=='LOCKED_REVIEW' || officialLockedReadable(m,r)) && selectedMode(v.selected_modes,n);");
 rules=once(rules,"allow get: if proofEligible(proofRevision(m,r),m,r) && a==proofRevision(m,r).lock_operation_id;","allow get: if (proofEligible(proofRevision(m,r),m,r) || officialLockedReadable(m,r)) && a==proofRevision(m,r).lock_operation_id;");
 return rules;
}
