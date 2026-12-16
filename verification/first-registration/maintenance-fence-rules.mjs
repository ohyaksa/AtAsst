// Approved A, increment 1. Wrap every existing non-deny allow clause, in
// both database scopes. Do NOT combine the failed giant atomic roster rules.
import {masterFirstRegistrationRules} from './master-first-registration-rules.mjs';
import {postRegistrationMembershipRules} from './post-registration-membership-rules.mjs';
export function maintenanceFenceRules({narrow=false}={}){
 let s=narrow?postRegistrationMembershipRules():masterFirstRegistrationRules(),count=0;
 // Rules clauses are semicolon-terminated; current generated base uses no
 // semicolons in allow expressions. Mixed read/write non-deny clauses fail closed.
 s=s.replace(/\ballow\s+([a-z,\s]+):\s*if\s+([^;]+);/g,(all,verbs,cond)=>{
  if(cond.trim()==='false')return all;
  const v=verbs.split(',').map(x=>x.trim()),reads=v.every(x=>['get','list','read'].includes(x)),writes=v.every(x=>['create','update','delete','write'].includes(x));
  if(!reads&&!writes)throw Error('MAINTENANCE_MIXED_ALLOW '+verbs);
  count++;return 'allow '+verbs+': if '+(reads?'mfNormalRead()':'mfNormalWrite()')+' && ('+cond+');';
 });
 if(count<(narrow?30:70))throw Error('MAINTENANCE_RULE_COVERAGE');
 let scopes=0;
 s=s.replace(/match \/databases\/\{(database|db)\}\/documents\s*\{/g,(m,v)=>{
  scopes++;
  return m+`
 function mfFencePath(){return /databases/$(${v})/documents/maintenanceFence/current;}
 function mfNormalRead(){return !exists(mfFencePath()) || get(mfFencePath()).data.phase=='IDLE';}
 function mfNormalWrite(){return mfNormalRead() && (!existsAfter(mfFencePath()) || getAfter(mfFencePath()).data.phase=='IDLE');}
 `;
 });
 if(scopes!==2)throw Error('MAINTENANCE_SCOPE_COUNT');
 const anchor='  function mfAuthority(){';
 if(narrow){
  if(s.includes('function idle(')||s.includes('function talkEventPath('))throw Error('NARROW_HELPER_CONFLICT');
  s=s.replace(anchor,()=>`  function idle(g){return g.schema=='spark-source-activity-v1' && g.version is int && g.version>=0 && g.active_meeting_id==null && g.active_revision_id==null;}
  function talkEventPath(v){return nrEvent(v);}
`+anchor);
 }
 if(s.split(anchor).length!==2)throw Error('MAINTENANCE_ANCHOR');
 return s.replace(anchor,()=>`
  function mfJobPath(j){return /databases/$(database)/documents/maintenanceJobs/$(j);}
  function mfFenceShape(f){return f.keys().hasOnly(['schema','phase','version','jobId','actorUid','updatedAt']) && f.schema=='atasst-maintenance-fence-v1' && f.version is int && f.version>0 && f.updatedAt==request.time;}
  function mfReviewFence(f,j){return mfFenceShape(f) && f.phase=='REVIEWED' && f.jobId==j.jobId && f.actorUid==request.auth.uid && j.actorUid==request.auth.uid && j.createdAt==request.time;}
  function mfAcquireFence(f){let j=getAfter(mfJobPath(f.jobId)).data;return ppMaster() && safeId(f.jobId) && !exists(mfJobPath(f.jobId)) && mfReviewFence(f,j);}
  function mfJob(j,k){
   let p=get(statePath()).data;let t=get(talkPointerPath()).data;let e=get(ppEpoch()).data;let g=get(ppGate()).data;
   return ppMaster() && j.keys().hasOnly(['schema','jobId','actorUid','kind','planSha','payloadJson','sourceSha','sourceRevision','talkSha','talkRevision','membershipEpoch','activityVersion','createdAt']) &&
    j.schema=='atasst-maintenance-intent-v1' && safeId(k) && j.jobId==k && j.actorUid==request.auth.uid && j.kind in ['REGISTER_PERSON','TRANSFER_CURRENT_GROUP'] &&
    j.createdAt==request.time && sha(j.planSha) && j.payloadJson is string && j.payloadJson.size()>0 && j.payloadJson.size()<=400000 && ppHash(j.payloadJson)==j.planSha &&
    p.sha256==j.sourceSha && p.revision==j.sourceRevision && t.sha256==j.talkSha && t.revision==j.talkRevision && t.source_sha256==p.sha256 && t.source_revision==p.revision &&
    e.schema=='spark-membership-epoch-v1' && e.version==j.membershipEpoch && idle(g) && g.version==j.activityVersion &&
    get(ppCursor()).data.ready==true && mfReviewFence(getAfter(mfFencePath()).data,j);
  }
  match /maintenanceFence/current {
   allow get: if ppMaster();
   allow create: if mfAcquireFence(request.resource.data) && request.resource.data.version==1;
   allow update: if request.resource.data.version==resource.data.version+1 && (
    (resource.data.phase=='IDLE' && mfAcquireFence(request.resource.data)) ||
    (ppMaster() && resource.data.phase=='REVIEWED' && resource.data.actorUid==request.auth.uid && mfFenceShape(request.resource.data) && request.resource.data.phase=='IDLE' && request.resource.data.jobId==null && request.resource.data.actorUid==null));
   allow list,delete: if false;
  }
  match /maintenanceJobs/{j}{
   allow get: if ppMaster() && (!exists(mfJobPath(j)) || resource.data.actorUid==request.auth.uid);
   allow create: if mfJob(request.resource.data,j);
   allow list,update,delete: if false;
  }
  // Auth identity only: permit the same linked MASTER to re-enter after
  // refresh while other ordinary reads are fenced. No role grants or writes.
  match /userAccounts/{u}{allow get: if request.auth!=null && request.auth.uid==u && ppMaster();}
  match /people/{p}{allow get: if ppMaster() && get(/databases/$(database)/documents/userAccounts/$(request.auth.uid)).data.person_id==p;}
 `+anchor);
}
