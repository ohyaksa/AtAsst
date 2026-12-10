// Demo composition only. Existing source/talk rebind rules authorize pointer
// updates; additional typed grants require one new roster audit and epoch.
import {masterFirstRegistrationRules} from './master-first-registration-rules.mjs';
export function rosterLifecycleRules(){
 let base=masterFirstRegistrationRules();
 // Eliminate obsolete overlapping lookups only after bootstrap; preserve the old grants before bootstrap and historical A/B.
 base=base.replace('allow get: if ppDesignatedReviewer();','allow get: if ppMaster();');
 base=base.replaceAll('allow create: if ppRow(','allow create: if !exists(ppEpoch()) && ppRow(');
 base=base.replace('allow update: if mfSourceTransition(resource.data,request.resource.data);','allow update: if !exists(ppRoot()) && mfSourceTransition(resource.data,request.resource.data);');
 const anchor='  function mfAuthority(){';
 if(base.split(anchor).length!==2)throw Error('ROSTER_RULES_ANCHOR');
 return base.replace(anchor,()=>`
  function rlAuditPath(op){return /databases/$(database)/documents/rosterLifecycleAudits/$(op);}
  function rlControl(p){return /databases/$(database)/documents/personMembershipControls/$(p);}
  function rlMember(m){return /databases/$(database)/documents/personGroupMemberships/$(m);}
  function rlParticipant(p){return /databases/$(database)/documents/attendanceParticipants/$(p);}
  function rlProjection(p,m){return /databases/$(database)/documents/attendanceParticipants/$(p)/groupMemberships/$(m);}
  function rlGroup(g){return /databases/$(database)/documents/groups/$(g);}
  function rlReceipt(){return getAfter(rlAuditPath(getAfter(ppEpoch()).data.last_correction_id)).data;}
  function rlBound(a){return request.auth!=null && a.actor==request.auth.uid && a.at==request.time && !exists(rlAuditPath(a.operationId));}
  function rlToday(t){return t is timestamp && t.hours()==15 && t.minutes()==0 && t.seconds()==0 && t.nanos()==0 && t<=request.time && request.time<t+duration.value(1,'d');}
  function rlMin(m){return {'person_id':m.person_id,'group_id':m.group_id,'valid_from':m.valid_from,'valid_to':m.valid_to};}
  function rlNew(a,m){return m=={'membership_id':a.newMembershipId,'person_id':a.personId,'group_id':a.groupId,'valid_from':a.effectiveAt,'valid_to':null,'revision':1,'last_correction_id':a.operationId,'created_at':request.time,'created_by_uid':request.auth.uid,'updated_at':request.time,'updated_by_uid':request.auth.uid,'change_reason':a.reason};}
  function rlClosed(a,m){return m.membership_id==a.oldMembershipId && m.person_id==a.personId && m.group_id!=a.groupId && m.valid_to==a.effectiveAt && m.valid_from<a.effectiveAt && m.revision==a.oldRevision+1 && m.last_correction_id==a.operationId && m.updated_at==request.time && m.updated_by_uid==request.auth.uid && m.change_reason==a.reason;}
  function rlCtrl(a,c){return c=={'person_id':a.personId,'membership_revision':a.controlRevision,'last_correction_id':a.operationId,'updated_at':request.time,'updated_by_uid':request.auth.uid};}
  function rlAudit(a,op){
   let ev=getAfter(talkEventPath(a.talkRevision)).data;
   let e=getAfter(ppEpoch()).data;
   let g=get(rlGroup(a.groupId)).data;
   return ppMaster() && a.keys().hasOnly(['schema','operationId','actor','kind','personId','displayName','reason','effectiveAt','groupId','oldMembershipId','newMembershipId','oldRevision','sourceSha','sourceRevision','previousSourceSha','previousSourceRevision','talkSha','talkRevision','previousTalkRevision','membershipEpoch','controlRevision','activityVersion','at']) &&
    a.schema=='atasst-roster-lifecycle-audit-v1' && safeId(op) && a.operationId==op && a.actor==request.auth.uid && a.at==request.time &&
    safeId(a.personId) && safeId(a.groupId) && safeId(a.newMembershipId) && a.displayName is string && a.displayName.size()>0 && a.displayName.size()<=60 && a.reason is string && a.reason.size()>0 && a.reason.size()<=1000 && rlToday(a.effectiveAt) &&
    get(ppCursor()).data.ready==true && g.group_id==a.groupId && g.active_state=='ACTIVE' &&
    e.last_correction_id==op && e.version==a.membershipEpoch && e.version==get(ppEpoch()).data.version+1 &&
    ev=={'schema':'atasst-reference-rebind-v1','operation_id':op,'actor':request.auth.uid,'at':request.time,'source_sha256':a.sourceSha,'source_revision':a.sourceRevision,'previous_source_sha256':a.previousSourceSha,'previous_source_revision':a.previousSourceRevision,'talk_sha256':a.talkSha,'previous_talk_sha256':a.talkSha,'talk_revision':a.talkRevision,'previous_talk_revision':a.previousTalkRevision,'activity_version':a.activityVersion} &&
    rlCtrl(a,getAfter(rlControl(a.personId)).data) && rlNew(a,getAfter(rlMember(a.newMembershipId)).data) &&
    ((a.kind=='REGISTER_PERSON' && a.oldMembershipId==null && a.oldRevision==null && a.controlRevision==0) ||
     (a.kind=='TRANSFER_CURRENT_GROUP' && safeId(a.oldMembershipId) && a.oldMembershipId!=a.newMembershipId && a.oldRevision is int && a.oldRevision>0 && rlClosed(a,getAfter(rlMember(a.oldMembershipId)).data)));
  }
  function rlEpoch(b,n){let a=getAfter(rlAuditPath(n.last_correction_id)).data;return rlBound(a) && n.last_correction_id==a.operationId && n.diff(b).affectedKeys().hasOnly(['version','last_correction_id']) && b.schema=='spark-membership-epoch-v1' && n.version==b.version+1 && n.version==a.membershipEpoch;}
  function rlPerson(a,p){return {'person_id':p,'display_name':a.displayName,'is_active':true};}
  function rlPart(a){return {'display_name':a.displayName,'is_active':true};}
  function rlCreateCtrl(a,p){return rlBound(a) && a.kind=='REGISTER_PERSON' && a.personId==p && a.controlRevision==0 && rlCtrl(a,request.resource.data) && !exists(personPath(p)) && getAfter(personPath(p)).data==rlPerson(a,p) && !exists(rlParticipant(p)) && getAfter(rlParticipant(p)).data==rlPart(a);}
  function rlUpdateCtrl(a,p){return rlBound(a) && a.kind=='TRANSFER_CURRENT_GROUP' && a.personId==p && resource.data.person_id==p && a.controlRevision==resource.data.membership_revision+1 && rlCtrl(a,request.resource.data);}
  function rlCreateM(a,m){return rlBound(a) && a.newMembershipId==m && rlNew(a,request.resource.data) && getAfter(rlProjection(a.personId,m)).data==rlMin(request.resource.data);}
  function rlCloseM(a,m){let old=resource.data;let next=request.resource.data;return rlBound(a) && a.kind=='TRANSFER_CURRENT_GROUP' && m==a.oldMembershipId && old.membership_id==m && old.person_id==a.personId && old.valid_to==null && old.revision==a.oldRevision && rlClosed(a,next) && next.diff(old).affectedKeys().hasOnly(['valid_to','revision','last_correction_id','updated_at','updated_by_uid','change_reason']) && getAfter(rlProjection(a.personId,m)).data==rlMin(next);}
  match /rosterLifecycleAudits/{op}{allow get: if ppMaster();allow create: if rlAudit(request.resource.data,op);allow list,update,delete: if false;}
  match /sparkMembershipEpoch/current {allow update: if rlEpoch(resource.data,request.resource.data);}
  function rlCreatePerson(a,p){return rlBound(a) && a.kind=='REGISTER_PERSON' && a.personId==p && request.resource.data==rlPerson(a,p);}
  function rlCreatePart(a,p){return rlBound(a) && a.kind=='REGISTER_PERSON' && a.personId==p && request.resource.data==rlPart(a);}
  function rlCreateProjection(a,p,m){return rlBound(a) && a.personId==p && a.newMembershipId==m && request.resource.data==rlMin(getAfter(rlMember(m)).data);}
  function rlUpdateProjection(a,p,m){return rlBound(a) && a.kind=='TRANSFER_CURRENT_GROUP' && a.personId==p && a.oldMembershipId==m && request.resource.data==rlMin(getAfter(rlMember(m)).data);}
  match /people/{p}{allow create: if rlCreatePerson(rlReceipt(),p);}
  match /attendanceParticipants/{p}{allow create: if rlCreatePart(rlReceipt(),p);}
  match /personMembershipControls/{p}{allow create: if rlCreateCtrl(rlReceipt(),p);allow update: if rlUpdateCtrl(rlReceipt(),p);}
  match /personGroupMemberships/{m}{allow create: if rlCreateM(rlReceipt(),m);allow update: if rlCloseM(rlReceipt(),m);}
  match /attendanceParticipants/{p}/groupMemberships/{m}{
   allow create: if rlCreateProjection(rlReceipt(),p,m);
   allow update: if rlUpdateProjection(rlReceipt(),p,m);
  }
`+anchor);
}
