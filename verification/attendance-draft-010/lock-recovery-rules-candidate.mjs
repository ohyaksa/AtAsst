// Isolated improved-B recovery experiment. Never deploy generated Rules.
import {lockProofRulesCandidate} from './lock-proof-rules-candidate.mjs';
const once=(s,a,b)=>{if(s.indexOf(a)<0||s.indexOf(a)!==s.lastIndexOf(a))throw Error('RECOVERY_BASELINE_CHANGED');return s.replace(a,b);};
export function lockRecoveryRulesCandidate(){
 let rules=lockProofRulesCandidate();
 const anchor="  match /attendanceMeetings/{m}{allow get,list: if master();";
 const helper=`  function abortPath(m,r,a){return /databases/$(database)/documents/attendanceMeetings/$(m)/attendanceRevisions/$(r)/reviewAborts/$(a);}
  function proofPath(m,r,a){return /databases/$(database)/documents/attendanceMeetings/$(m)/attendanceRevisions/$(r)/reviewProof/$(a);}
  function abortShape(a,v,m,r){
   let k=['meeting_id','revision_id','lock_operation_id','locked_version','open_version','source_sha256','aborted_by','aborted_at','reason'];
   return a.keys().hasAll(k) && a.keys().hasOnly(k) && a.meeting_id==m && a.revision_id==r &&
    a.lock_operation_id==v.lock_operation_id && a.locked_version==v.version && a.open_version==v.version+1 &&
    a.source_sha256==v.source_sha256 && a.aborted_by==request.auth.uid && a.aborted_at==request.time &&
    a.reason in ['INCOMPLETE_INPUT','REVIEW_CANCELLED'];
  }
  function abortRevisionShape(v,x){
   return v.get('lock_contract','')=='spark-lock-v1' && v.state=='LOCKED_REVIEW' &&
    v.revision_no==1 && v.item_document_count==0 && safeId(v.lock_operation_id) &&
    v.version is int && v.version>0 &&
    !v.keys().hasAny(['finalized_summary','finalization_digest']) &&
    x.diff(v).affectedKeys().hasOnly(['state','version','lock_operation_id','locked_by','locked_at']) &&
    x.state=='OPEN' && x.version==v.version+1 &&
    !x.keys().hasAny(['lock_operation_id','locked_by','locked_at']);
  }
  function abortTransition(m,r){
   let v=resource.data;
   let x=request.resource.data;
   let meet=get(mt(m)).data;
   return master() && v.meeting_id==m && v.revision_id==r && abortRevisionShape(v,x) &&
    meet.meeting_id==m && meet.active_revision_id==r && meet.get('pending_revision_id',null)==null &&
    meet.get('latest_finalized_revision_id',null)==null &&
    get(statePath()).data.sha256==v.source_sha256 && getAfter(statePath()).data==get(statePath()).data &&
    validObservationDay(meet,v,m,r) &&
    !exists(abortPath(m,r,v.lock_operation_id)) &&
    abortShape(getAfter(abortPath(m,r,v.lock_operation_id)).data,v,m,r);
  }
  function abortReceiptCreate(m,r,a){
   let v=get(rv(m,r)).data;
   let x=getAfter(rv(m,r)).data;
   return master() && v.meeting_id==m && v.revision_id==r && a==v.lock_operation_id &&
    abortRevisionShape(v,x) && abortShape(request.resource.data,v,m,r);
  }
  match /attendanceMeetings/{m}/attendanceRevisions/{r}/reviewAborts/{a}{
   allow get: if master() && safeId(a);
   allow create: if abortReceiptCreate(m,r,a);
   allow list,update,delete: if false;
  }
`;
 rules=once(rules,anchor,helper+anchor);
 rules=once(rules,"allow update: if lockReviewTransition(m,r);","allow update: if lockReviewTransition(m,r) || abortTransition(m,r);");
 rules=once(rules,"safeId(x.lock_operation_id) && x.locked_by==request.auth.uid","safeId(x.lock_operation_id) && !exists(abortPath(m,r,x.lock_operation_id)) && x.locked_by==request.auth.uid");
 // Attempt-scoped proof receipts persist across cancellation. Neither an old
 // cursor nor a cancelled operation can become authoritative for a new lock.
 rules=once(rules,"match /attendanceMeetings/{m}/attendanceRevisions/{r}/reviewProof/progress {","match /attendanceMeetings/{m}/attendanceRevisions/{r}/reviewProof/{a} {");
 rules=once(rules,"allow get: if proofEligible(proofRevision(m,r),m,r);","allow get: if proofEligible(proofRevision(m,r),m,r) && a==proofRevision(m,r).lock_operation_id;");
 rules=once(rules,"allow create: if proofEligible(proofRevision(m,r),m,r) &&","allow create: if proofEligible(proofRevision(m,r),m,r) && a==proofRevision(m,r).lock_operation_id && getAfter(rv(m,r)).data.state=='LOCKED_REVIEW' &&");
 rules=once(rules,"allow update: if proofStep(m,r);","allow update: if a==proofRevision(m,r).lock_operation_id && getAfter(rv(m,r)).data.state=='LOCKED_REVIEW' && proofStep(m,r);");
 return rules;
}
