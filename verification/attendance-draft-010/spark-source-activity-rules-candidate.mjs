// Isolated experiment; requires audited bootstrap and all lifecycle writers migrated.
// Never deploy without authoritative inventory verification.
import {sparkCloseRulesCandidate} from './spark-close-rules-candidate.mjs';
const once=(s,a,b)=>{if(s.indexOf(a)<0||s.indexOf(a)!==s.lastIndexOf(a))throw Error('ACTIVITY_BASELINE_CHANGED: '+a);return s.replace(a,()=>b);};
export function sparkSourceActivityRulesCandidate(){
 let rules=sparkCloseRulesCandidate();
 const anchor="  match /sourceImportState/current {";
 const helper=`  function activityPath(){return /databases/$(database)/documents/sparkSourceActivity/current;}
  function idle(g){return g.schema=='spark-source-activity-v1' && g.version is int && g.version>=0 && g.active_meeting_id==null && g.active_revision_id==null;}
  function held(g,m,r){return g.schema=='spark-source-activity-v1' && g.version is int && g.version>=0 && g.active_meeting_id==m && g.active_revision_id==r;}
  function sourceIdle(){let g=get(activityPath()).data;return idle(g) && getAfter(activityPath()).data==g;}
  function acquireActivity(m,r){let g=get(activityPath()).data;let n=getAfter(activityPath()).data;return idle(g) && held(n,m,r) && n.version==g.version+1;}
  function releaseActivity(m,r){let g=get(activityPath()).data;let n=getAfter(activityPath()).data;return held(g,m,r) && idle(n) && n.version==g.version+1;}
  function activityAcquire(g,n){let m=n.active_meeting_id;let r=n.active_revision_id;return idle(g) && safeId(m) && r=='rev-1' && held(n,m,r) && !exists(mt(m)) && !exists(rv(m,r)) && getAfter(mt(m)).data.active_revision_id==r && getAfter(rv(m,r)).data.state=='OPEN';}
  function activityRelease(g,n){let m=g.active_meeting_id;let r=g.active_revision_id;return safeId(m) && safeId(r) && held(g,m,r) && idle(n) && get(rv(m,r)).data.state=='LOCKED_REVIEW' && getAfter(rv(m,r)).data.state=='CLOSED' && getAfter(mt(m)).data.latest_finalized_revision_id==r;}
  match /sparkSourceActivity/current{
   allow get: if master();
   allow update: if master() && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['active_meeting_id','active_revision_id','version']) && request.resource.data.version==resource.data.version+1 && (activityAcquire(resource.data,request.resource.data) || activityRelease(resource.data,request.resource.data));
   allow list,create,delete: if false;
  }
  function restoreEventPath(v){return /databases/$(database)/documents/sourceRestoreEvents/$(string(v));}
  function restoreShape(a,b,e){
   return pointer(b) && b.revision==a.revision+1 && b.sha256!=a.sha256 &&
    e.keys().hasOnly(['schema','previous_sha256','sha256','revision','actor','at','operation_id','reason']) &&
    e.schema=='spark-source-restore-v1' && e.previous_sha256==a.sha256 && e.sha256==b.sha256 && e.revision==b.revision &&
    e.actor==request.auth.uid && e.at==request.time && safeId(e.operation_id) && e.reason is string && e.reason.size()>0 && e.reason.size()<=300;
  }
  function existingRestore(a,b){
   let old=get(batchPath(b.sha256)).data;
   return old.schema=='atasst-private-source-v1' && old.sha256==b.sha256 && old.payload_json is string &&
    hashing.sha256(old.payload_json).toHexString()==b.sha256.upper() &&
    getAfter(batchPath(b.sha256)).data==old && !exists(restoreEventPath(b.revision)) &&
    restoreShape(a,b,getAfter(restoreEventPath(b.revision)).data);
  }
  match /sourceRestoreEvents/{event}{
   allow get: if master();
   allow create: if master() && sourceIdle() && event==string(getAfter(statePath()).data.revision) && restoreShape(get(statePath()).data,getAfter(statePath()).data,request.resource.data) && exists(batchPath(request.resource.data.sha256));
   allow list,update,delete: if false;
  }
`;
 rules=once(rules,anchor,helper+anchor);
 rules=once(rules,"allow create: if master() && nextPointer(request.resource.data) && request.resource.data.revision == 1;","allow create: if master() && sourceIdle() && nextPointer(request.resource.data) && request.resource.data.revision == 1;");
 rules=once(rules,"allow update: if master() && nextPointer(request.resource.data) && resource.data.revision is int && request.resource.data.revision == resource.data.revision + 1;","allow update: if master() && sourceIdle() && resource.data.revision is int && request.resource.data.revision == resource.data.revision + 1 && (nextPointer(request.resource.data) || existingRestore(resource.data,request.resource.data));");
 rules=once(rules,"provisionBundle(request.resource.data.meeting_date,'meeting'); allow update: if closePointerTransition(m);","provisionBundle(request.resource.data.meeting_date,'meeting') && acquireActivity(m,'rev-1'); allow update: if closePointerTransition(m) && releaseActivity(m,resource.data.active_revision_id);");
 return rules;
}
