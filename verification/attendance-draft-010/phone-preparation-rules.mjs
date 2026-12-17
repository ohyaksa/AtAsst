// Additional grants for a demo-only Rules composition. Reviewed instructions,
// source pointers are not writable here; initial approval has a separate reviewer grant.
import {phoneRowFields,phoneEnd} from '../../attendance-phone-plan-format.mjs';
import {attendanceMembershipAuthorityRulesCandidate} from './attendance-membership-authority-rules-candidate.mjs';

export function phonePreparationRules({registrationBaseline=null}={}){
 let baseline=registrationBaseline??attendanceMembershipAuthorityRulesCandidate();
 // Pin creation is a mandatory companion write of projected OPEN.
 // Bind it to the independent review, not just the latest mutable typed day.
 const pin='appointmentPinShape(day,get(projectedDayPath(day)).data,get(typedDayPath(appointmentTypedKey(get(projectedDayPath(day)).data))).data,request.resource.data);';
 const legacy='return master() && approvedDay(day) &&';
 if(registrationBaseline===null)for(const [before,after] of [[pin,pin.slice(0,-1)+' && (!exists(ppRoot()) || ppOpeningPin(day,request.resource.data));'],[legacy,'return master() && !exists(ppRoot()) && approvedDay(day) &&']]){
  if(baseline.split(before).length!==2)throw Error('PHONE_OPEN_RULES_ANCHOR');
  baseline=baseline.replace(before,after);
 }
 const pos=baseline.indexOf('match /databases/{database}/documents {');
 if(pos<0)throw Error('RULES_SCOPE_CHANGED');
 const open=baseline.indexOf('{',baseline.indexOf('/documents',pos))+1;
 // Generate type checks and ordered digests from the same closed field list as
 // the offline encoder. The emulator independently evaluates the generated Rules.
 const checks=[],digests=[];
 for(const [kind,fields] of Object.entries(phoneRowFields)){
  const types=[],atoms=[];
  for(const [k,t] of Object.entries(fields)){
   const v='r.'+k;
   const stamp=v+' is timestamp && '+v+'==timestamp.value('+v+'.toMillis())';
   types.push({s:v+' is string',i:v+' is int',b:v+' is bool',n:v+'==null',t:stamp,'?':'('+v+'==null || ('+stamp+'))'}[t]);
   atoms.push('ppHash('+{s:"'s'+"+v,i:"'i'+string("+v+")",b:v+"?'b1':'b0'",n:"'n'",t:"'t'+string("+v+".toMillis())",'?':v+"==null?'n':'t'+string("+v+".toMillis())"}[t]+')');
  }
  checks.push('function ppType'+kind+'(r){return r.keys().hasOnly('+JSON.stringify(Object.keys(fields))+') && '+types.join(' && ')+';}');
  digests.push('function ppAtoms'+kind+'(r){return '+atoms.join('+')+';}');
 }
 const choose=(prefix,fallback)=>Object.keys(phoneRowFields).reduceRight((rest,k)=>"d.kind=='"+k+"' ? pp"+prefix+k+"(d.row) : "+rest,fallback);
 let extra=`
 function ppRoot(){return /databases/$(database)/documents/phonePreparationAuthority/current;}
 function ppCursor(){return /databases/$(database)/documents/phonePreparationState/bootstrap;}
 function ppEpoch(){return /databases/$(database)/documents/sparkMembershipEpoch/current;}
 function ppGate(){return /databases/$(database)/documents/sparkSourceActivity/current;}
 function ppMaster(){
  let a=get(/databases/$(database)/documents/userAccounts/$(request.auth.uid)).data;
  return master() && a.get('must_change_password',false)==false &&
   (!('auth_not_before' in a) || request.auth.token.auth_time>a.auth_not_before);
 }
 function ppBound(){
  let a=get(ppRoot()).data;
  let s=getAfter(/databases/$(database)/documents/sourceImportState/current).data;
  return request.auth.uid==a.actorUid && a.job is string && a.count is int && a.count>0 && a.count<=4600 &&
   s.sha256==a.sourceSha && s.revision==a.sourceRevision;
 }
 function ppStep(n){
  let job=get(ppRoot()).data.job;
  return get(/databases/$(database)/documents/phonePreparationPlans/$(job)/steps/$(string(n))).data;
 }
 function ppAdvance(){
  let a=get(ppRoot()).data;
  let c=get(ppCursor()).data;
  return c.job==a.job && c.next>=0 && c.next<a.count && !exists(ppEpoch()) && !exists(ppGate()) &&
   getAfter(ppCursor()).data=={'job':a.job,'next':c.next+1,'ready':false};
 }
 function ppRow(kind,key,parent){
  let i=ppStep(get(ppCursor()).data.next);
  return ppMaster() && ppBound() && ppAdvance() &&
   i.kind==kind && i.key==key && i.parent==parent && request.resource.data==i.row;
 }
 function ppMaterialized(n){
  let i=ppStep(n);
  let path=i.kind=='projection'
   ? /databases/$(database)/documents/attendanceParticipants/$(i.parent)/groupMemberships/$(i.key)
   : /databases/$(database)/documents/$(i.kind)/$(i.key);
  return i.kind in ['people','groups','personMembershipControls','attendanceParticipants','personGroupMemberships','projection'] &&
    !exists(path) && getAfter(path).data==i.row;
 }
 function ppFinish(){
  let a=get(ppRoot()).data;
  return get(ppCursor()).data=={'job':a.job,'next':a.count,'ready':false} &&
   getAfter(ppCursor()).data=={'job':a.job,'next':a.count,'ready':true} &&
   !exists(ppEpoch()) && !exists(ppGate()) &&
   getAfter(ppEpoch()).data=={'schema':'spark-membership-epoch-v1','version':0,'last_correction_id':null} &&
   getAfter(ppGate()).data=={'schema':'spark-source-activity-v1','version':0,'active_meeting_id':null,'active_revision_id':null};
 }
 // Independently designated reviewer, not the applying actor. This protected
 // designation is provisioned ONLY by the isolated test fixture.
 function ppApproval(a){
  let reviewer=get(/databases/$(database)/documents/userAccounts/$(request.auth.uid)).data;
  let designation=get(/databases/$(database)/documents/phonePreparationReviewers/$(request.auth.uid)).data;
  let actor=get(/databases/$(database)/documents/userAccounts/$(a.actorUid)).data;
  let person=get(/databases/$(database)/documents/people/$(actor.person_id)).data;
  let source=get(/databases/$(database)/documents/sourceImportState/current).data;
  return ppMaster() && designation.enabled==true && designation.personId==reviewer.person_id &&
   a.keys().hasOnly(['job','actorUid','count','rootHash','sourceSha','sourceRevision','reviewerUid','approvedAt']) &&
   a.reviewerUid==request.auth.uid && a.actorUid!=request.auth.uid && actor.person_id!=reviewer.person_id &&
   safeId(a.actorUid) && safeId(a.job) && actor.role=='MASTER_ADMIN' && actor.account_status=='ACTIVE' &&
   actor.get('must_change_password',false)==false && person.is_active==true && person.user_account_uid==a.actorUid &&
   a.count is int && a.count>0 && a.count<=4600 && sha(a.rootHash) && sha(a.sourceSha) &&
   a.sourceRevision is int && a.sourceRevision>0 && a.sourceSha==source.sha256 && a.sourceRevision==source.revision &&
   getAfter(/databases/$(database)/documents/sourceImportState/current).data==source &&
   a.approvedAt==request.time && !exists(ppCursor()) && !exists(ppEpoch()) && !exists(ppGate()) &&
   !existsAfter(/databases/$(database)/documents/membershipBootstrapLab/current);
 }
 match /phonePreparationAuthority/current {
  allow get: if ppMaster();
  allow create: if ppApproval(request.resource.data);
  allow update,delete,list: if false;
 }
 match /phonePreparationReviewers/{uid}{allow get: if ppMaster() && request.auth.uid==uid;allow list,create,update,delete: if false;}
 function ppDesignatedReviewer(){let a=get(/databases/$(database)/documents/userAccounts/$(request.auth.uid)).data;let d=get(/databases/$(database)/documents/phonePreparationReviewers/$(request.auth.uid)).data;return ppMaster() && d.enabled==true && d.personId==a.person_id;}
 match /people/{p}{allow get: if ppDesignatedReviewer();}
 function ppHash(s){return hashing.sha256(s.toUtf8()).toHexString().lower();}
 ${checks.join('\n')}
 ${digests.join('\n')}
 function ppDigest(d){
  return ppHash(ppHash('phone-row-v1')+ppHash('i'+string(d.index))+ppHash('s'+d.kind)+ppHash('s'+d.key)+
   ppHash('s'+d.parent)+ppHash(d.nextHash)+(${choose('Atoms',"''")}));
 }
 function ppTicket(d,a,n,job){
  let expected=d.index==0?a.rootHash:getAfter(/databases/$(database)/documents/phonePreparationPlans/$(job)/steps/$(string(d.index-1))).data.nextHash;
  return a.job==job && d.keys().hasOnly(['kind','key','parent','index','row','nextHash']) && d.index is int && d.index>=0 &&
   string(d.index)==n && d.index<a.count && d.nextHash.matches('^[a-f0-9]{64}$') &&
   (d.index!=a.count-1 || d.nextHash=='${phoneEnd}') && (${choose('Type','false')}) && ppDigest(d)==expected;
 }
 match /phonePreparationPlans/{job}/steps/{n}{
  allow get: if ppMaster() && job==get(ppRoot()).data.job;
  allow create: if ppMaster() && ppBound() && ppTicket(request.resource.data,get(ppRoot()).data,n,job);
 }
 match /phonePreparationState/bootstrap{
  allow get: if ppMaster();
  allow create: if ppMaster() && ppBound() && !exists(ppEpoch()) && !exists(ppGate()) &&
   request.resource.data=={'job':get(ppRoot()).data.job,'next':0,'ready':false};
  allow update: if ppMaster() && ppBound() && (ppAdvance() && ppMaterialized(resource.data.next) || ppFinish());
 }
 match /sparkSourceActivity/current {allow create: if ppMaster() && ppBound() && ppFinish();}
 match /sparkMembershipEpoch/current {allow create: if ppMaster() && ppBound() && ppFinish();}
 match /attendanceParticipants/{p}/groupMemberships/{m}{allow create: if ppRow('projection',m,p);}
 `+['people','groups','personMembershipControls','attendanceParticipants','personGroupMemberships'].map(k=>
  'match /'+k+'/{key}{allow create: if ppRow("'+k+'",key,"");}').join('\n')+`
 match /phonePreparationDays/{day}{allow get: if ppMaster();}
 function ppDayReviewKey(a){return a.binding.receiptId+'_'+string(a.appointmentRevision)+'_'+string(a.binding.activityVersion);}
 function ppDayReviewPath(day,a){return /databases/$(database)/documents/phonePreparationDayReviews/$(day)/versions/$(ppDayReviewKey(a));}
 function ppIssueDayReview(day,key,v){
  let reviewer=get(/databases/$(database)/documents/userAccounts/$(request.auth.uid)).data;
  let designation=get(/databases/$(database)/documents/phonePreparationReviewers/$(request.auth.uid)).data;
  let actor=get(/databases/$(database)/documents/userAccounts/$(v.actorUid)).data;
  let person=get(/databases/$(database)/documents/people/$(actor.person_id)).data;
  let a=get(/databases/$(database)/documents/phonePreparationDays/$(day)).data;
  return ppMaster() && designation.enabled==true && designation.personId==reviewer.person_id &&
   v.keys().hasOnly(['envelope','actorUid','reviewerUid','approvedAt']) && v.reviewerUid==request.auth.uid &&
   safeId(v.actorUid) && v.actorUid!=request.auth.uid && actor.person_id!=reviewer.person_id &&
   actor.role=='MASTER_ADMIN' && actor.account_status=='ACTIVE' && actor.get('must_change_password',false)==false &&
   person.is_active==true && person.user_account_uid==v.actorUid &&
   v.envelope==a && key==ppDayReviewKey(a) && a.binding.day==day &&
   a.binding.preparedOnly==true && a.binding.independentAppointmentsRequired==true &&
   request.time<a.binding.dayStart+duration.value(1,'d') &&
   !exists(/databases/$(database)/documents/attendanceMeetingDays/$(day)) && v.approvedAt==request.time;
 }
 match /phonePreparationDayReviews/{day}/versions/{key}{
  allow get: if ppMaster();
  allow create: if ppIssueDayReview(day,key,request.resource.data);
  allow list,update,delete: if false;
 }
 function ppOpeningPin(day,pin){
  let a=get(/databases/$(database)/documents/phonePreparationDays/$(day)).data;
  let approval=get(ppDayReviewPath(day,a)).data;
  return a.binding==get(projectedDayPath(day)).data && approval.envelope==a &&
   approval.actorUid!=approval.reviewerUid &&
   pin.revision==a.appointmentRevision && pin.lastOperationId==a.appointmentOperation;
 }
 function ppDay(day){
  let a=get(/databases/$(database)/documents/phonePreparationDays/$(day)).data;
  let p=request.resource.data;
  let w=getAfter(/databases/$(database)/documents/excelReferenceLab/current).data;
  let s=getAfter(/databases/$(database)/documents/sourceImportState/current).data;
  let t=getAfter(/databases/$(database)/documents/typedAppointmentDaysLab/$(p.fullSourceSha+'_'+day)).data;
  let g=getAfter(ppGate()).data;
  let approval=get(ppDayReviewPath(day,a)).data;
  return approval.envelope==a && approval.actorUid==request.auth.uid && approval.reviewerUid!=request.auth.uid &&
   p==a.binding && p.day==day && p.preparedOnly==true && p.independentAppointmentsRequired==true &&
   request.time<p.dayStart+duration.value(1,'d') && !existsAfter(/databases/$(database)/documents/attendanceMeetingDays/$(day)) &&
   w.sourceSha==p.fullSourceSha && w.sourceRevision==p.fullSourceRevision && s.sha256==p.legacySourceSha && s.revision==p.legacySourceRevision &&
   t.day==day && t.sourceSha==p.fullSourceSha && t.sourceRevision==p.fullSourceRevision && t.meetingType==p.meetingType &&
   t.revision==a.appointmentRevision && t.lastOperationId==a.appointmentOperation && t.membershipEpoch==p.membershipEpoch &&
   getAfter(ppEpoch()).data.version==p.membershipEpoch && g.active_meeting_id==null && g.active_revision_id==null && g.version==p.activityVersion;
 }
 match /attendanceProjectedDays/{day}{allow create,update: if ppMaster() && ppDay(day);}
 `;
 if(registrationBaseline!==null){
  const start=extra.indexOf(' // Independently designated reviewer'),end=extra.indexOf(' match /phonePreparationAuthority/current',start);
  const reviewers=extra.indexOf(' match /phonePreparationReviewers/',end),hash=extra.indexOf(' function ppHash(',reviewers);
  const days=extra.indexOf(' match /phonePreparationDays/{day}');
  if(!(start>=0&&start<end&&end<reviewers&&reviewers<hash&&hash<days))throw Error('INITIAL_ONLY_FRAGMENT_CHANGED');
  extra=extra.slice(0,start)+extra.slice(end,reviewers)+extra.slice(hash,days);
  const projection="allow create: if ppRow('projection',m,p);";
  if(extra.split(projection).length!==2)throw Error('INITIAL_ONLY_PROJECTION_CHANGED');
  extra=extra.replace(projection,"allow create: if ppRow('projection',m,p) && existsAfter(/databases/$(database)/documents/attendanceParticipants/$(p));");
 }
 return baseline.slice(0,open)+extra+baseline.slice(open);
}
