// Improved B: isolated first-step lock experiment, NOT deployable Rules.
import {sparkRulesCandidate} from './spark-rules-candidate.mjs';
function replaceOnce(s,a,b){if(s.indexOf(a)<0||s.indexOf(a)!==s.lastIndexOf(a))throw Error('LOCK_RULES_BASELINE_CHANGED');return s.replace(a,b);}
export function lockReviewRulesCandidate(){
 let rules=sparkRulesCandidate();
 // A marker supplied only by the synthetic trusted provisioning fixture is required.
 // Neither legacy OPEN revisions nor canonical CLOSED data are writable here.
 const helper=`  function lockReviewTransition(m,r){
   let v=resource.data;
   let x=request.resource.data;
   let meet=get(mt(m)).data;
   return master() && v.get('lock_contract','')=='spark-lock-v1' &&
    v.meeting_id==m && v.revision_id==r && v.state=='OPEN' && v.revision_no==1 &&
    v.version is int && v.version>=0 && v.item_document_count==0 &&
    meet.meeting_id==m && meet.active_revision_id==r && meet.get('pending_revision_id',null)==null &&
    meet.get('latest_finalized_revision_id',null)==null && sha(v.source_sha256) &&
    get(statePath()).data.sha256==v.source_sha256 && getAfter(statePath()).data==get(statePath()).data &&
    validObservationDay(meet,v,m,r) &&
    v.selected_modes is list && v.selected_modes.size()>0 && v.selected_modes.size()<=3 &&
    v.selected_modes.hasOnly([1,2,3]) && v.selected_modes.toSet().size()==v.selected_modes.size() &&
    v.roster_ids is list && v.roster_ids.size()<=150 && v.roster_ids.toSet().size()==v.roster_ids.size() &&
    v.seat_ids is list && v.seat_ids.size()<=300 && v.seat_ids.toSet().size()==v.seat_ids.size() &&
    x.diff(v).affectedKeys().hasOnly(['state','version','lock_operation_id','locked_by','locked_at']) &&
    x.state=='LOCKED_REVIEW' && x.version==v.version+1 &&
    safeId(x.lock_operation_id) && x.locked_by==request.auth.uid && x.locked_at==request.time &&
    !v.keys().hasAny(['lock_operation_id','locked_by','locked_at','finalized_summary','finalization_digest']);
  }
  function lockReviewReadable(m,r,n){
   let v=get(rv(m,r)).data;
   return master() && v.get('lock_contract','')=='spark-lock-v1' && v.meeting_id==m &&
    v.revision_id==r && v.state=='LOCKED_REVIEW' && selectedMode(v.selected_modes,n);
  }
`;
 rules=replaceOnce(rules,"  match /attendanceMeetings/{m}{allow get,list: if master();",helper+"  match /attendanceMeetings/{m}{allow get,list: if master();");
 rules=replaceOnce(rules,"match /attendanceRevisions/{r}{allow get: if master(); allow list,create,update,delete: if false;","match /attendanceRevisions/{r}{allow get: if master(); allow update: if lockReviewTransition(m,r); allow list,create,delete: if false;");
 // Every observation write (including lock creation/deletion) must see OPEN
 // both before and after the commit. This closes the same-batch loophole.
 rules=replaceOnce(rules,"function sourceStillCurrent(m,r){return getAfter(statePath()).data==get(statePath()).data;}","function sourceStillCurrent(m,r){return getAfter(statePath()).data==get(statePath()).data && getAfter(rv(m,r)).data.state=='OPEN';}");
 rules=replaceOnce(rules,"allow get: if observationOpen(m,r,n) && n in ['mode1','mode2','mode3'];","allow get: if (observationOpen(m,r,n) || lockReviewReadable(m,r,n)) && n in ['mode1','mode2','mode3'];");
 rules=replaceOnce(rules,"allow get,list: if observationOpen(m,r,n) && n in ['mode2','mode3'];","allow get,list: if (observationOpen(m,r,n) || lockReviewReadable(m,r,n)) && n in ['mode2','mode3'];");
 rules=replaceOnce(rules,"allow get: if observationOpen(m,r,n) && n=='mode3';","allow get: if (observationOpen(m,r,n) || lockReviewReadable(m,r,n)) && n=='mode3';");
 rules=replaceOnce(rules,"allow list,update: if false;","allow list: if lockReviewReadable(m,r,n) && n=='mode3'; allow update: if false;");
 return rules;
}
