// Improved B verification-only cursor. No CLOSED promotion or official summary.
import {lockReviewRulesCandidate} from './lock-review-rules-candidate.mjs';
export function lockProofRulesCandidate(){
 const rules=lockReviewRulesCandidate(),anchor="  match /attendanceMeetings/{m}{allow get,list: if master();";
 if(rules.indexOf(anchor)<0||rules.indexOf(anchor)!==rules.lastIndexOf(anchor))throw Error('PROOF_RULES_BASELINE_CHANGED');
 const helper=`  function proofRevision(m,r){
   return get(rv(m,r)).data;
  }
  function proofEligible(v,m,r){
   return master() && v.get('lock_contract','')=='spark-lock-v1' && v.state=='LOCKED_REVIEW' &&
    v.meeting_id==m && v.revision_id==r && v.version is int && v.version>0 &&
    safeId(v.lock_operation_id) && sha(v.source_sha256);
  }
  // Manifest is immutable in LOCKED_REVIEW; its full shape is checked on creation.
  function proofManifestShape(v){
   return v.selected_modes is list && v.selected_modes.size()>0 && v.selected_modes.size()<=3 &&
    v.selected_modes.hasOnly([1,2,3]) && v.selected_modes.toSet().size()==v.selected_modes.size() &&
    v.roster_ids is list && v.roster_ids.size()<=150 && v.roster_ids.toSet().size()==v.roster_ids.size() &&
    v.seat_ids is list && v.seat_ids.size()<=300 && v.seat_ids.toSet().size()==v.seat_ids.size();
  }
  function proofAggregateSteps(v){
   return (1 in v.selected_modes ? 1 : 0)+(2 in v.selected_modes ? 3 : 0)+(3 in v.selected_modes ? 3 : 0);
  }
  function proofLimit(v){
   return proofAggregateSteps(v) + ((2 in v.selected_modes || 3 in v.selected_modes) ? v.roster_ids.size() : 0);
  }
  function proofShape(x,v){
   return x.keys().hasAll(['version','lock_operation_id','source_sha256','next_index','updated_by','updated_at']) &&
    x.keys().hasOnly(['version','lock_operation_id','source_sha256','next_index','updated_by','updated_at']) &&
    x.version==v.version && x.lock_operation_id==v.lock_operation_id && x.source_sha256==v.source_sha256 &&
    x.next_index is int && x.next_index>=0 && x.next_index<=proofLimit(v) &&
    x.updated_by==request.auth.uid && x.updated_at==request.time;
  }
  function proofMeta(x,v){
   return x.source_sha256==v.source_sha256 && x.revision is int && x.revision>0 &&
    safeId(x.operation_id) && safeId(x.updated_by) && x.updated_at is timestamp;
  }
  function proofAggregate(m,r,n,v){
   let x=get(om(m,r,n)).data;
   return proofMeta(x,v) && x.counts is list &&
    ((n=='mode1' && x.counts.size()==6 && countOK(x.counts[2]) && countOK(x.counts[3]) && countOK(x.counts[4]) && countOK(x.counts[5]) && x.get('guest_counts',null)==null) ||
     (n in ['mode2','mode3'] && x.counts.size()==2 && x.get('guest_counts',null) is list && x.guest_counts.size()==12)) &&
    countOK(x.counts[0]) && countOK(x.counts[1]);
  }
  // Guest detail is split into one step per category half, with all six values
  // bounded and their exact sum checked against the frozen mode aggregate.
  function proofGuests(m,r,n,v,k){
   let x=get(om(m,r,n)).data;
   let g=x.guest_counts;
   let a=g[k];
   let b=g[k+2];
   let c=g[k+4];
   let d=g[k+6];
   let e=g[k+8];
   let f=g[k+10];
   return x.source_sha256==v.source_sha256 && g is list && g.size()==12 &&
    countOK(a) && countOK(b) && countOK(c) && countOK(d) && countOK(e) && countOK(f) &&
    a+b+c+d+e+f==x.counts[k];
  }
  function proofModeStep(m,r,n,v,i){
   return i==0 ? proofAggregate(m,r,n,v) : proofGuests(m,r,n,v,i-1);
  }
  function proofAggregateStep(m,r,v,i){
   let a=1 in v.selected_modes ? 1 : 0;
   let b=2 in v.selected_modes ? 3 : 0;
   return i<a ? proofAggregate(m,r,'mode1',v) :
    i<a+b ? proofModeStep(m,r,'mode2',v,i-a) :
    proofModeStep(m,r,'mode3',v,i-a-b);
  }
  function proofPerson(m,r,n,p,v){
   let x=get(oi(m,r,n,p)).data;
   return safeId(p) && proofMeta(x,v) && x.person_id==p && x.status in ['IN_PERSON','ZOOM','ABSENT'] &&
    ((n=='mode2' && x.position_id==null) ||
     (n=='mode3' && ((x.status!='IN_PERSON' && x.position_id==null) ||
      (x.status=='IN_PERSON' && safeId(x.position_id) && x.position_id in v.seat_ids &&
       proofSeat(m,r,p,x.position_id,v)))));
  }
  function proofSeat(m,r,p,s,v){
   let l=get(ol(m,r,s)).data;
   return l.person_id==p && l.position_id==s && l.source_sha256==v.source_sha256 &&
    safeId(l.updated_by) && l.updated_at is timestamp;
  }
  function proofRow(m,r,v,i){
   let p=v.roster_ids[i-proofAggregateSteps(v)];
   return (!(2 in v.selected_modes) || proofPerson(m,r,'mode2',p,v)) &&
    (!(3 in v.selected_modes) || proofPerson(m,r,'mode3',p,v));
  }
  function proofStep(m,r){
   let v=proofRevision(m,r);
   let a=resource.data;
   let x=request.resource.data;
   return proofEligible(v,m,r) && proofShape(x,v) &&
    a.version==v.version && a.lock_operation_id==v.lock_operation_id && a.source_sha256==v.source_sha256 &&
    a.next_index is int && a.next_index>=0 && a.next_index<proofLimit(v) && x.next_index==a.next_index+1 &&
    (a.next_index<proofAggregateSteps(v) ?
     proofAggregateStep(m,r,v,a.next_index) :
     proofRow(m,r,v,a.next_index));
  }
  match /attendanceMeetings/{m}/attendanceRevisions/{r}/reviewProof/progress {
   allow get: if proofEligible(proofRevision(m,r),m,r);
   allow create: if proofEligible(proofRevision(m,r),m,r) &&
    proofManifestShape(proofRevision(m,r)) &&
    proofShape(request.resource.data,proofRevision(m,r)) && request.resource.data.next_index==0;
   allow update: if proofStep(m,r);
   allow delete: if false;
  }
`;
 return rules.replace(anchor,helper+anchor);
}
