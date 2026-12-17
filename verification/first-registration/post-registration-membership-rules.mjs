// Review-only narrow composition: reuse the tested historical A/B correction
// contract, not the broad attendance/admin lab grants. No operational deploy.
import {readFileSync} from 'node:fs';
import {initialRegistrationOnlyRules} from './initial-registration-only-rules.mjs';
const once=(s,a,b)=>{if(s.split(a).length!==2)throw Error('MEMBERSHIP_NARROW_ANCHOR '+a);return s.replace(a,()=>b)};
export function postRegistrationMembershipRules(){
 let m=readFileSync(new URL('../attendance-draft-010/firestore.membership-admin-lab.rules',import.meta.url),'utf8');
 // Only historical correction helpers and MASTER reads: exclude the lab
 // administrator policy capability and separate account read rule.
 const start=m.indexOf('  function adminAccount('),end=m.indexOf('  function kstMidnight(');
 if(start<0||end<=start)throw Error('MEMBERSHIP_NARROW_ADMIN');
 m=m.slice(0,start)+m.slice(end);
 m=once(m,"  match /userAccounts/{u} { allow get: if request.auth != null && request.auth.uid == u && (masterAccount(resource.data) || adminAccount(resource.data)); }\n",'');
 m=once(m,"a.role == 'MASTER_ADMIN' && request.auth.token.firebase.sign_in_provider == 'google.com' && actor(a)","a.role == 'MASTER_ADMIN' && request.auth.token.firebase.sign_in_provider == 'google.com' && a.get('must_change_password',false)==false && (!('auth_not_before' in a) || request.auth.token.auth_time>a.auth_not_before) && actor(a)");
 m=once(m,"allow get,list: if master(); allow update: if request.auth != null && safe(request.resource.data.last_correction_id)","allow get: if master() && nmReady(); allow list: if master() && nmReady() && request.query.limit<=2001; allow update: if request.auth != null && safe(request.resource.data.last_correction_id)");
 m=once(m,"match /groups/{g} { allow get,list: if master(); }","match /groups/{g} { allow get: if master() && nmReady(); allow list: if master() && nmReady() && request.query.limit<=151; }");
 m=once(m,"allow get,list: if canReadProjection(); match /groupMemberships/{m} { allow get,list: if canReadProjection();","allow get: if master() && nmReady(); match /groupMemberships/{m} { allow get: if master() && nmReady();");
 m=once(m,"match /personMembershipControls/{p} { allow get: if master();","match /personMembershipControls/{p} { allow get: if master() && nmReady();");
 m=once(m,"match /membershipCorrectionAudits/{c} { allow get: if master();","match /membershipCorrectionAudits/{c} { allow get: if master() && nmReady();");
 const epoch=`
  function nmEpoch(){return /databases/$(db)/documents/sparkMembershipEpoch/current;}
  function nmGate(){return /databases/$(db)/documents/sparkSourceActivity/current;}
  function nmSource(){return /databases/$(db)/documents/sourceImportState/current;}
  function nmReady(){return get(/databases/$(db)/documents/phonePreparationState/bootstrap).data.ready==true;}
  function nmEpochShape(e){return exact(e,['schema','version','last_correction_id']) && e.schema=='spark-membership-epoch-v1' && revision(e.version) && (e.last_correction_id==null || safe(e.last_correction_id));}
  function nmAdvance(a,b,c){return nmEpochShape(a) && nmEpochShape(b) && b.version==a.version+1 && b.last_correction_id==c && a.last_correction_id!=c;}
  function nmAudit(c){return nmAdvance(get(nmEpoch()).data,getAfter(nmEpoch()).data,c);}
  function nmUpdate(a,b){
   let c=b.last_correction_id;let g=get(nmGate()).data;
   return request.auth!=null && nmReady() && safe(c) && nmAdvance(a,b,c) &&
    !exists(audit(c)) && getAfter(audit(c)).data.correction_id==c &&
    getAfter(audit(c)).data.actor_uid==request.auth.uid && getAfter(audit(c)).data.created_at==request.time &&
    g.schema=='spark-source-activity-v1' && g.version is int && g.version>=0 &&
    g.active_meeting_id==null && g.active_revision_id==null && getAfter(nmGate()).data==g &&
    getAfter(nmSource()).data==get(nmSource()).data;
  }
  match /sparkMembershipEpoch/current {allow update: if nmUpdate(resource.data,request.resource.data);}
 `;
 m=once(m,'  function auditCreate(e,c) { ',epoch+'  function auditCreate(e,c) { ');
 m=once(m,'return master() && auditShape(e,c) && changedControl','return master() && auditShape(e,c) && nmAudit(c) && changedControl');
 const scope=m.indexOf(' match /databases/{db}/documents {'),endScope=m.lastIndexOf('}');
 if(scope<0||endScope<=scope)throw Error('MEMBERSHIP_NARROW_SCOPE');
 const initial=initialRegistrationOnlyRules(),close=initial.lastIndexOf('}');
 if(close<0)throw Error('MEMBERSHIP_NARROW_BASE');
 return initial.slice(0,close)+'\n'+m.slice(scope,endScope)+'\n}';
}
