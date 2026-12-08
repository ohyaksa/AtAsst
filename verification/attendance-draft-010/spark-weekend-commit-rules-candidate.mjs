// Emulator-only proof of atomic reference pointer publication. The immutable
// talk payload is a staging/compatibility representation; not production schema.
import {sparkSourceActivityRulesCandidate} from './spark-source-activity-rules-candidate.mjs';
export function sparkWeekendCommitRulesCandidate(){
 const base=sparkSourceActivityRulesCandidate(),anchor='  match /sourceImportState/current {';
 if(base.indexOf(anchor)<0||base.indexOf(anchor)!==base.lastIndexOf(anchor))throw Error('WEEKEND_RULES_BASELINE_CHANGED');
 const add=`  function talkPointerPath(){return /databases/$(database)/documents/publicTalkState/current;}
  function talkCatalogPath(){return /databases/$(database)/documents/publicTalkCatalogAnchor/current;}
  function talkBatchPath(d){return /databases/$(database)/documents/publicTalkVersionBatches/$(d);}
  function talkEventPath(v){return /databases/$(database)/documents/publicTalkCommitEvents/$(string(v));}
  function talkPointer(b){
   return b.keys().hasOnly(['schema','sha256','revision','catalog_sha256','source_sha256','source_revision','updated_by','updated_at']) &&
    b.schema=='atasst-public-talk-pointer-v1' && sha(b.sha256) && b.revision is int && b.revision>0 && sha(b.catalog_sha256) &&
    sha(b.source_sha256) && b.source_revision is int && b.source_revision>0 && b.updated_by==request.auth.uid && b.updated_at==request.time;
  }
  function talkCommitShape(a,b,e){
   let os=get(statePath()).data;let ns=getAfter(statePath()).data;let g=get(activityPath()).data;
   return idle(g) && getAfter(activityPath()).data==g && talkPointer(b) && b.revision==a.revision+1 && b.catalog_sha256==a.catalog_sha256 &&
    b.source_sha256==ns.sha256 && b.source_revision==ns.revision &&
    ((ns.sha256==os.sha256 && ns.revision==os.revision) || (ns.sha256!=os.sha256 && ns.revision==os.revision+1)) &&
    (ns.sha256!=os.sha256 || b.sha256!=a.sha256) &&
    e.keys().hasOnly(['schema','previous_source_sha256','previous_source_revision','source_sha256','source_revision','previous_talk_sha256','previous_talk_revision','talk_sha256','talk_revision','activity_version','operation_id','actor','at']) &&
    e.schema=='atasst-weekend-commit-v1' && e.previous_source_sha256==os.sha256 && e.previous_source_revision==os.revision &&
    e.source_sha256==ns.sha256 && e.source_revision==ns.revision && e.previous_talk_sha256==a.sha256 && e.previous_talk_revision==a.revision &&
    e.talk_sha256==b.sha256 && e.talk_revision==b.revision && e.activity_version==g.version && safeId(e.operation_id) &&
    e.actor==request.auth.uid && e.at==request.time;
  }
  function talkBatchShape(d,x){
   let a=get(talkPointerPath()).data;let b=getAfter(talkPointerPath()).data;
   return sha(d) && x.keys().hasOnly(['schema','sha256','catalog_sha256','payload_json','created_by','created_at']) &&
    x.schema=='atasst-public-talk-v1' && x.sha256==d && sha(x.catalog_sha256) && x.catalog_sha256==a.catalog_sha256 &&
    x.payload_json is string && x.payload_json.size()>0 && x.payload_json.size()<=262143 &&
    hashing.sha256(x.payload_json).toHexString()==d.upper() && x.created_by==request.auth.uid && x.created_at==request.time &&
    b.sha256==d && b.catalog_sha256==x.catalog_sha256 && b.revision==a.revision+1 && b.updated_by==request.auth.uid && b.updated_at==request.time;
  }
  function talkTransition(a,b){
   let e=getAfter(talkEventPath(b.revision)).data;let cat=get(talkCatalogPath()).data;
   return cat.schema=='atasst-public-talk-catalog-anchor-v1' && cat.sha256==a.catalog_sha256 &&
    !exists(talkEventPath(b.revision)) && talkCommitShape(a,b,e) &&
    (b.sha256==a.sha256 || (!exists(talkBatchPath(b.sha256)) && existsAfter(talkBatchPath(b.sha256)) &&
      getAfter(talkBatchPath(b.sha256)).data.sha256==b.sha256 && getAfter(talkBatchPath(b.sha256)).data.catalog_sha256==b.catalog_sha256));
  }
  match /publicTalkCatalogAnchor/current {allow get: if master();allow list,create,update,delete: if false;}
  match /publicTalkState/current {allow get: if master();allow update: if master() && talkTransition(resource.data,request.resource.data);allow list,create,delete: if false;}
  match /publicTalkVersionBatches/{digest} {allow get: if master() && sha(digest);allow create: if master() && talkBatchShape(digest,request.resource.data);allow list,update,delete: if false;}
  match /publicTalkCommitEvents/{event} {
   allow get: if master();
   allow create: if master() && event==string(getAfter(talkPointerPath()).data.revision) && talkCommitShape(get(talkPointerPath()).data,getAfter(talkPointerPath()).data,request.resource.data);
   allow list,update,delete: if false;
  }
`;
 return base.replace(anchor,()=>add+anchor);
}
