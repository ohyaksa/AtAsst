// Isolated A increment 3. Exactly one fixed typed destination per cursor
// advancement; normal readers/writers remain fenced. No publication or release.
import {maintenanceFenceRules} from './maintenance-fence-rules.mjs';
export function maintenanceRosterApplyRules(options={}){
 const s=maintenanceFenceRules(options),anchor='  function mfAuthority(){';
 if(s.split(anchor).length!==2)throw Error('ROSTER_APPLY_RULES_ANCHOR');
 return s.replace(anchor,()=>`
  function raState(j){return /databases/$(database)/documents/maintenanceRosterState/$(j);}
  function raPerson(p){return /databases/$(database)/documents/people/$(p);}
  function raPart(p){return /databases/$(database)/documents/attendanceParticipants/$(p);}
  function raMember(m){return /databases/$(database)/documents/personGroupMemberships/$(m);}
  function raProj(p,m){return /databases/$(database)/documents/attendanceParticipants/$(p)/groupMemberships/$(m);}
  function raCtrl(p){return /databases/$(database)/documents/personMembershipControls/$(p);}
  function raGroup(g){return /databases/$(database)/documents/groups/$(g);}
  function raFence(){return get(mfFencePath()).data;}
  function raOwned(f){return request.auth!=null && f.phase=='APPLYING' && f.actorUid==request.auth.uid;}
  function raCurrent(){return get(raState(raFence().jobId)).data;}
  function raRegister(c){return c.kind=='REGISTER_PERSON';}
  function raKst(t){return t is timestamp && t.hours()==15 && t.minutes()==0 && t.seconds()==0 && t.nanos()==0;}
  function raPersonRow(c){return {'person_id':c.personId,'display_name':c.displayName,'is_active':true};}
  function raPartRow(c){return {'display_name':c.displayName,'is_active':true};}
  function raOldMin(c){return {'person_id':c.personId,'group_id':c.oldGroupId,'valid_from':c.oldStart,'valid_to':null};}
  function raClosedMin(c){return {'person_id':c.personId,'group_id':c.oldGroupId,'valid_from':c.oldStart,'valid_to':c.effectiveAt};}
  function raNewMin(c){return {'person_id':c.personId,'group_id':c.groupId,'valid_from':c.effectiveAt,'valid_to':null};}
  function raNewRow(c){return {'membership_id':c.newMembershipId,'person_id':c.personId,'group_id':c.groupId,'valid_from':c.effectiveAt,'valid_to':null,'revision':1,'last_correction_id':c.jobId,'created_at':request.time,'created_by_uid':request.auth.uid,'updated_at':request.time,'updated_by_uid':request.auth.uid,'change_reason':c.reason};}
  function raCtrlRow(c){return {'person_id':c.personId,'membership_revision':c.controlAfter,'last_correction_id':c.jobId,'updated_at':request.time,'updated_by_uid':request.auth.uid};}
  function raOldMatches(c,m){return m.membership_id==c.oldMembershipId && m.person_id==c.personId && m.group_id==c.oldGroupId && m.valid_from==c.oldStart && m.valid_to==null && m.revision==c.oldRevision;}
  function raCloseMatches(c,a,b){return raOldMatches(c,a) && b.diff(a).affectedKeys().hasOnly(['valid_to','revision','last_correction_id','updated_at','updated_by_uid','change_reason']) && b.valid_to==c.effectiveAt && b.revision==c.oldRevision+1 && b.last_correction_id==c.jobId && b.updated_at==request.time && b.updated_by_uid==request.auth.uid && b.change_reason==c.reason;}
  function raPreOld(c){
   return raRegister(c)?
    c.oldMembershipId==null && c.oldGroupId==null && c.oldStart==null && c.oldRevision==null && c.controlBefore==null && c.controlAfter==0:
    safeId(c.oldMembershipId) && c.oldMembershipId!=c.newMembershipId && safeId(c.oldGroupId) && c.oldGroupId!=c.groupId && raKst(c.oldStart) && c.oldStart<c.effectiveAt && c.oldRevision is int && c.oldRevision>0 && c.controlBefore is int && c.controlBefore>=0 && c.controlAfter==c.controlBefore+1 &&
    raOldMatches(c,get(raMember(c.oldMembershipId)).data) && get(raCtrl(c.personId)).data.membership_revision==c.controlBefore && get(raCtrl(c.personId)).data.person_id==c.personId;
  }
  function raStart(c,j){
   let f=raFence();let a=get(mfJobPath(j)).data;let g=get(raGroup(c.groupId)).data;
   return ppMaster() && f.phase=='REVIEWED' && f.jobId==j && f.actorUid==request.auth.uid &&
    c.keys().hasOnly(['schema','jobId','actorUid','kind','planSha','rootHash','publicationSha','personId','displayName','groupId','groupName','newMembershipId','oldMembershipId','oldGroupId','oldStart','oldRevision','controlBefore','controlAfter','effectiveAt','reason','nextSourceSha','count','next','lastAt']) &&
    c.schema=='atasst-roster-apply-v1' && c.jobId==j && c.actorUid==request.auth.uid && c.kind==a.kind && c.kind in ['REGISTER_PERSON','TRANSFER_CURRENT_GROUP'] && c.planSha==a.planSha && sha(c.rootHash) && sha(c.publicationSha) && sha(c.nextSourceSha) && c.nextSourceSha!=a.sourceSha &&
    safeId(c.personId) && safeId(c.groupId) && safeId(c.newMembershipId) && c.displayName is string && c.displayName.size()>0 && c.displayName.size()<=60 && c.reason is string && c.reason.size()>0 && c.reason.size()<=1000 &&
    g.group_id==c.groupId && g.group_name==c.groupName && g.active_state=='ACTIVE' && raKst(c.effectiveAt) && c.effectiveAt<=request.time && request.time<c.effectiveAt+duration.value(1,'d') &&
    c.count==5 && c.next==0 && c.lastAt==request.time && raPreOld(c) && getAfter(mfFencePath()).data.phase=='APPLYING' && getAfter(mfFencePath()).data.jobId==j;
  }
  function raBeginFence(f,n){
   let c=getAfter(raState(f.jobId)).data;
   return ppMaster() && f.phase=='REVIEWED' && f.actorUid==request.auth.uid && mfFenceShape(n) && n.phase=='APPLYING' && n.version==f.version+1 && n.jobId==f.jobId && n.actorUid==f.actorUid &&
    !exists(raState(f.jobId)) && c.jobId==f.jobId && c.actorUid==f.actorUid && c.next==0 && c.lastAt==request.time &&
    !exists(raMember(c.newMembershipId)) && !exists(raProj(c.personId,c.newMembershipId)) &&
    (raRegister(c)?!exists(raPerson(c.personId)) && !exists(raPart(c.personId)) && !exists(raCtrl(c.personId)):
     get(raPerson(c.personId)).data.display_name==c.displayName && get(raPerson(c.personId)).data.is_active==true && get(raPart(c.personId)).data==raPartRow(c) && get(raProj(c.personId,c.oldMembershipId)).data==raOldMin(c));
  }
  function raPath(c){
   return c.next==0?(raRegister(c)?raPerson(c.personId):raMember(c.oldMembershipId)):
    c.next==1?(raRegister(c)?raPart(c.personId):raProj(c.personId,c.oldMembershipId)):
    c.next==2?raMember(c.newMembershipId):c.next==3?raProj(c.personId,c.newMembershipId):raCtrl(c.personId);
  }
  function raRowMatches(c,path,b){
   return c.next==0?(raRegister(c)?!exists(path) && b==raPersonRow(c):raCloseMatches(c,get(path).data,b)):
    c.next==1?(raRegister(c)?!exists(path) && b==raPartRow(c):get(path).data==raOldMin(c) && b==raClosedMin(c)):
    c.next==2?!exists(path) && b==raNewRow(c):
    c.next==3?!exists(path) && b==raNewMin(c):
    (raRegister(c)?!exists(path):get(path).data.person_id==c.personId && get(path).data.membership_revision==c.controlBefore) && b==raCtrlRow(c);
  }
  function raAdvance(c,n,j){
   let path=raPath(c);let f=raFence();
   return ppMaster() && raOwned(f) && f.jobId==j && c.jobId==j && c.actorUid==request.auth.uid && c.next>=0 && c.next<5 &&
    n.diff(c).affectedKeys().hasOnly(['next','lastAt']) && n.next==c.next+1 && n.lastAt==request.time && getAfter(mfFencePath()).data==f && raRowMatches(c,path,getAfter(path).data);
  }
  function raTargetWrite(path){
   let f=raFence();let c=raCurrent();let n=getAfter(raState(f.jobId)).data;
   return raOwned(f) && c.actorUid==request.auth.uid && c.jobId==f.jobId && c.next>=0 && c.next<5 && path==raPath(c) && n.next==c.next+1 && n.lastAt==request.time && raRowMatches(c,path,request.resource.data);
  }
  function raTargetRead(path){
   let f=raFence();let c=raCurrent();
   return ppMaster() && raOwned(f) && c.actorUid==request.auth.uid && path==raPath(c) && c.next<5;
  }
  match /maintenanceFence/current{allow update: if resource.data.phase=='REVIEWED' && request.resource.data.phase=='APPLYING' && raBeginFence(resource.data,request.resource.data);}
  match /maintenanceRosterState/{j}{
   allow get: if ppMaster() && request.auth.uid==raFence().actorUid && j==raFence().jobId;
   allow create: if raStart(request.resource.data,j);
   allow update: if raAdvance(resource.data,request.resource.data,j);
   allow list,delete: if false;
  }
  match /people/{p}{allow get: if raTargetRead(raPerson(p));allow create: if raTargetWrite(raPerson(p));}
  match /attendanceParticipants/{p}{allow get: if raTargetRead(raPart(p));allow create: if raTargetWrite(raPart(p));}
  match /personGroupMemberships/{m}{allow get: if raTargetRead(raMember(m));allow create,update: if raTargetWrite(raMember(m));}
  match /attendanceParticipants/{p}/groupMemberships/{m}{allow get: if raTargetRead(raProj(p,m));allow create,update: if raTargetWrite(raProj(p,m));}
  match /personMembershipControls/{p}{allow get: if raTargetRead(raCtrl(p));allow create,update: if raTargetWrite(raCtrl(p));}
 `+anchor);
}
