// Isolated improved-B provisioning experiment. Protected synthetic anchors only.
// No client can create/update an anchor or authorize an alternate roster.
import {lockRecoveryRulesCandidate} from './lock-recovery-rules-candidate.mjs';
const once=(s,a,b)=>{if(s.indexOf(a)<0||s.indexOf(a)!==s.lastIndexOf(a))throw Error('PROVISION_BASELINE_CHANGED: '+a);return s.replace(a,()=>b);};
export function sparkProvisionRulesCandidate(){
 let rules=lockRecoveryRulesCandidate();
 const anchor="  match /attendanceMeetings/{m}{allow get,list: if master();";
 const helper=`  function approvedDayPath(day){return /databases/$(database)/documents/sparkDayManifests/$(day);}
  function approvedDay(day){
   let a=get(approvedDayPath(day)).data;
   let h=a.manifest;
   return a.schema=='spark-approved-day-lab-v1' && a.date==day && day.matches('^[0-9]{4}-[0-9]{2}-[0-9]{2}$') &&
    a.day_start is timestamp && a.day_start.hours()==15 && a.day_start.minutes()==0 && a.day_start.seconds()==0 && a.day_start.nanos()==0 &&
    request.time>=a.day_start && request.time<a.day_start+duration.value(1,'d') &&
    sha(a.manifest_sha256) && a.source_revision is int && a.source_revision>=1 &&
    h.schema=='atasst-spark-historical-manifest-v1' && h.meeting_date==day &&
    h.meeting_type is string && h.meeting_type.size()>0 && h.meeting_type.size()<=100 &&
    sha(h.source_sha256) && h.roster_ids is list && h.roster_ids.size()>0 && h.roster_ids.size()<=150 &&
    h.roster_ids.toSet().size()==h.roster_ids.size() && h.seat_ids is list && h.seat_ids.size()<=300 &&
    h.seat_ids.toSet().size()==h.seat_ids.size() && h.memberships is list && h.memberships.size()==h.roster_ids.size() &&
    get(statePath()).data.sha256==h.source_sha256 && get(statePath()).data.revision==a.source_revision &&
    getAfter(statePath()).data==get(statePath()).data;
  }
  function initialMeeting(day,m,h,x){
   return x=={'meeting_id':m,'meeting_date':day,'meeting_type':h.meeting_type,'active_revision_id':'rev-1','pending_revision_id':null,'latest_finalized_revision_id':null};
  }
  function initialRevision(m,r,a,x){
   let h=a.manifest;
   let s=x.selected_modes;
   return s is list && s.size()>0 && s.size()<=3 && s.hasOnly([1,2,3]) && s.toSet().size()==s.size() &&
    x=={'meeting_id':m,'revision_id':r,'revision_no':1,'state':'OPEN','version':0,'item_document_count':0,
     'source_sha256':h.source_sha256,'roster_ids':h.roster_ids,'seat_ids':h.seat_ids,'selected_modes':s,
     'lock_contract':'spark-lock-v1','approved_manifest_sha256':a.manifest_sha256,'approved_manifest_day':a.date};
  }
  function initialDay(day,m,h,x){
   return x=={'date':day,'meeting_type':h.meeting_type,'source_sha256':h.source_sha256,'meeting_id':m,'revision_id':'rev-1'};
  }
  // All three create rules must authorize their own exact shape. The other
  // two paths must be absent before and present after this atomic commit.
  function provisionBundle(day,part){
   let m='meeting-'+day;
   let a=get(approvedDayPath(day)).data;
   return master() && approvedDay(day) &&
    (part=='meeting' || (!exists(mt(m)) && existsAfter(mt(m)))) &&
    (part=='revision' || (!exists(rv(m,'rev-1')) && existsAfter(rv(m,'rev-1')))) &&
    (part=='day' || (!exists(dayPath(day)) && existsAfter(dayPath(day)))) &&
    (part=='meeting' ? initialMeeting(day,m,a.manifest,request.resource.data) :
     part=='revision' ? initialRevision(m,'rev-1',a,request.resource.data) :
      initialDay(day,m,a.manifest,request.resource.data));
  }
  match /sparkDayManifests/{day}{
   allow get: if master() && day.matches('^[0-9]{4}-[0-9]{2}-[0-9]{2}$');
   allow list,create,update,delete: if false;
  }
`;
 rules=once(rules,anchor,helper+anchor);
 rules=once(rules,"match /attendanceMeetings/{m}{allow get,list: if master(); allow create,update,delete: if false;","match /attendanceMeetings/{m}{allow get,list: if master(); allow create: if m=='meeting-'+request.resource.data.meeting_date && provisionBundle(request.resource.data.meeting_date,'meeting'); allow update,delete: if false;");
 rules=once(rules,"allow update: if lockReviewTransition(m,r) || abortTransition(m,r); allow list,create,delete: if false;","allow update: if lockReviewTransition(m,r) || abortTransition(m,r); allow create: if r=='rev-1' && m=='meeting-'+request.resource.data.approved_manifest_day && provisionBundle(request.resource.data.approved_manifest_day,'revision'); allow list,delete: if false;");
 rules=once(rules,"match /attendanceMeetingDays/{date} {allow get: if master(); allow list,create,update,delete: if false;}","match /attendanceMeetingDays/{date} {allow get: if master(); allow create: if provisionBundle(date,'day'); allow list,update,delete: if false;}");
 return rules;
}
