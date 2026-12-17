// ADMIN's previously approved attendance input, limited here to today's
// mode-1 aggregate. Existing demo policy documents are extended only in this
// isolated composition; no new role, account identifier or production grant.
import {registeredDayPublicationRules} from './registered-day-publication-rules.mjs';
export function adminMode2Rules(){
 let s=registeredDayPublicationRules(),anchor='  function mfAuthority(){';
 const old="exact(g,['attendance_read']) && exact(o,['attendance_read'])";
 if(s.split(old).length!==2||s.split(anchor).length!==2)throw Error('ADMIN_MODE1_RULES_ANCHOR');
 s=s.replace(old,"g.keys().hasAll(['attendance_read']) && g.keys().hasOnly(['attendance_read','attendance_input']) && o.keys().hasAll(['attendance_read']) && o.keys().hasOnly(['attendance_read','attendance_input']) && policyValue(g.get('attendance_input','UNSET')) && policyValue(o.get('attendance_input','UNSET'))");
 return s.replace(anchor,()=>`
  function aiAccount(){return get(/databases/$(database)/documents/userAccounts/$(request.auth.uid)).data;}
  function aiSession(a){return request.auth.token.firebase.sign_in_provider=='password' && a.role=='ADMIN' && a.account_status=='ACTIVE' && safeId(a.person_id) && a.must_change_password==false && a.auth_not_before is int && a.auth_not_before>0 && request.auth.token.auth_time>a.auth_not_before && get(personPath(a.person_id)).data.user_account_uid==request.auth.uid && get(personPath(a.person_id)).data.is_active==true;}
  function aiPolicy(a){
   let g=get(/databases/$(database)/documents/demoAdminGroupPolicies/$(a.demo_policy_group_id)).data;
   let o=get(/databases/$(database)/documents/demoAdminPersonalPolicies/$(request.auth.uid)).data;
   return g.keys().hasAll(['attendance_read','attendance_input']) && g.keys().hasOnly(['attendance_read','attendance_input']) && o.keys().hasAll(['attendance_read','attendance_input']) && o.keys().hasOnly(['attendance_read','attendance_input']) &&
    g.attendance_read in ['ALLOW','DENY','UNSET'] && o.attendance_read in ['ALLOW','DENY','UNSET'] && g.attendance_input in ['ALLOW','DENY','UNSET'] && o.attendance_input in ['ALLOW','DENY','UNSET'] &&
    o.attendance_read!='DENY' && (o.attendance_read=='ALLOW'||g.attendance_read=='ALLOW') && o.attendance_input!='DENY' && (o.attendance_input=='ALLOW'||g.attendance_input=='ALLOW');
  }
  function aiAuthorized(){return request.auth!=null && request.auth.token.firebase.sign_in_provider=='password' && aiSession(aiAccount()) && aiPolicy(aiAccount());}
  function aiDayCurrent(day,d){
   let g=get(ppGate()).data;
   return d.date==day && d.meeting_id=='meeting-'+day && d.meeting_id==g.active_meeting_id && d.revision_id==g.active_revision_id && sha(d.source_sha256);
  }
  function aiOpen(m,r,n){
   let v=get(rv(m,r)).data;let g=get(ppGate()).data;
   // Only the current registered-projection first revision; historical
   // correction remains MASTER-only. Date is bound to the reviewed manifest.
   let a=get(rdEnvelope(v.approved_manifest_day)).data;
   return g.active_meeting_id==m && g.active_revision_id==r &&
    v.meeting_id==m && v.revision_id==r && v.revision_no==1 && v.state=='OPEN' && v.lock_contract=='spark-lock-v1' &&
    selectedMode(v.selected_modes,n) && a.sourceMode=='MASTER_REGISTERED' && a.binding.meetingId==m && a.binding.revisionId==r &&
    a.binding.projectionSha==v.source_sha256 && a.binding.receiptId==v.projected_source_receipt_id &&
    request.time>=a.binding.dayStart && request.time<a.binding.dayStart+duration.value(1,'d');
  }
  match /attendanceMeetingDays/{day}{allow get: if mfNormalRead() && aiAuthorized() && aiDayCurrent(day,resource.data);}
  match /attendanceMeetings/{m}/attendanceRevisions/{r}/modeObservations/mode2{
   allow get: if mfNormalRead() && aiAuthorized() && aiOpen(m,r,'mode2');
   allow create: if mfNormalWrite() && aiAuthorized() && aiOpen(m,r,'mode2') && countsShape(request.resource.data,m,r,'mode2') && request.resource.data.revision==1;
   allow update: if mfNormalWrite() && aiAuthorized() && aiOpen(m,r,'mode2') && countsShape(request.resource.data,m,r,'mode2') && obsNext(request.resource.data) && (resource.data.get('guest_counts',null)==null || request.resource.data.get('guest_counts',null)!=null);
   match /items/{p}{
    allow get,list: if mfNormalRead() && aiAuthorized() && aiOpen(m,r,'mode2');
    allow create: if mfNormalWrite() && aiAuthorized() && aiOpen(m,r,'mode2') && obsPerson(request.resource.data,m,r,'mode2',p) && request.resource.data.revision==1;
    allow update: if mfNormalWrite() && aiAuthorized() && aiOpen(m,r,'mode2') && obsPerson(request.resource.data,m,r,'mode2',p) && obsNext(request.resource.data);
   }
  }
  match /attendanceMeetings/{m}/attendanceRevisions/{r}/modeObservations/mode1{
   allow get: if mfNormalRead() && aiAuthorized() && aiOpen(m,r,'mode1');
   allow create: if mfNormalWrite() && aiAuthorized() && aiOpen(m,r,'mode1') && countsShape(request.resource.data,m,r,'mode1') && request.resource.data.revision==1;
   allow update: if mfNormalWrite() && aiAuthorized() && aiOpen(m,r,'mode1') && countsShape(request.resource.data,m,r,'mode1') && obsNext(request.resource.data);
  }
 `+anchor);
}
