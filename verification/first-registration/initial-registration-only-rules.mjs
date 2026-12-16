// Review-only production-shaped initial registration composition. Historical
// published baseline is NOT proof of current deployed Rules. Never deploy
// without explicit review of actual Rules and complete ordinary update path.
import {readFileSync} from 'node:fs';
import {masterFirstRegistrationRules} from './master-first-registration-rules.mjs';
const once=(s,a,b)=>{if(s.split(a).length!==2)throw Error('INITIAL_ONLY_BASELINE_CHANGED '+a);return s.replace(a,()=>b);};
export function initialRegistrationOnlyRules(){
 let s=readFileSync(new URL('../attendance-draft-010/firestore.published-baseline-1207-034.rules',import.meta.url),'utf8');
 const anchor='    match /{document=**} {';
 const add=`
  function safeId(x){return x is string && x.matches('^[A-Za-z0-9_-]{1,120}$');}
  function talkPointerPath(){return /databases/$(database)/documents/publicTalkState/current;}
  function talkCatalogPath(){return /databases/$(database)/documents/publicTalkCatalogAnchor/current;}
  function talkBatchPath(d){return /databases/$(database)/documents/publicTalkVersionBatches/$(d);}
  function talkPointer(b){
   return b.keys().hasOnly(['schema','sha256','revision','catalog_sha256','source_sha256','source_revision','updated_by','updated_at']) &&
    b.schema=='atasst-public-talk-pointer-v1' && sha(b.sha256) && b.revision is int && b.revision>0 && sha(b.catalog_sha256) &&
    sha(b.source_sha256) && b.source_revision is int && b.source_revision>0 && b.updated_by==request.auth.uid && b.updated_at==request.time;
  }
  match /publicTalkState/current {allow get: if ppMaster();}
  match /publicTalkCatalogAnchor/current {allow get: if ppMaster();}
  match /publicTalkVersionBatches/{d} {allow get: if ppMaster() && sha(d);}
  match /sparkMembershipEpoch/current {allow get: if ppMaster();}
  match /sparkSourceActivity/current {allow get: if ppMaster();}
  match /excelReferenceLab/current {allow get: if ppMaster();}
 `;
 s=once(s,anchor,add+anchor);
 // Old editor may write only before registration authority exists.
 // The atomic mfSourceTransition is a distinct allow condition.
 s=once(s,'allow create: if master() &&\n        nextPointer(request.resource.data)', 'allow create: if master() && !existsAfter(ppRoot()) &&\n        nextPointer(request.resource.data)');
 s=once(s,'allow update: if master() &&\n        nextPointer(request.resource.data)', 'allow update: if master() && !existsAfter(ppRoot()) &&\n        nextPointer(request.resource.data)');
 s=masterFirstRegistrationRules({registrationBaseline:s});
 // Tie new initial source payload to the reviewed digest; legacy pre-approval
 // source semantics are unchanged. The narrow rebind below is a separate
 // candidate; full ordinary editing remains a release gate.
 s=once(s,'request.resource.data.payload_json.size() <= 262143 &&','request.resource.data.payload_json.size() <= 262143 &&\n        (!existsAfter(ppRoot()) || ppHash(request.resource.data.payload_json)==digest) &&');
 // Review-only post-registration source rebind and talk-only edit.
 // No restore, combined source/talk edit, membership or attendance grants.
 const referenceAnchor='    match /{document=**} {';
 const reference=`
  function nrEvent(v){return /databases/$(database)/documents/publicTalkCommitEvents/$(string(v));}
  function nrSource(p,n){
   let a=get(talkPointerPath()).data;let b=getAfter(talkPointerPath()).data;
   return ppMaster() && n.sha256!=p.sha256 && n.revision==p.revision+1 && nextPointer(n) &&
    a.source_sha256==p.sha256 && a.source_revision==p.revision &&
    b.source_sha256==n.sha256 && b.source_revision==n.revision && b.revision==a.revision+1;
  }
  // Only one content domain may change per transaction in this narrow candidate.
  function nrKind(a,b,p,n){
   return n.sha256!=p.sha256 && n.revision==p.revision+1 && b.sha256==a.sha256
    ? 'atasst-reference-rebind-v1'
    : (n==p && b.sha256!=a.sha256 ? 'atasst-weekend-commit-v1' : '');
  }
  function nrEventShape(a,b,p,n,e){
   let g=get(ppGate()).data;
   return e.keys().hasOnly(['schema','previous_source_sha256','previous_source_revision','source_sha256','source_revision','previous_talk_sha256','previous_talk_revision','talk_sha256','talk_revision','activity_version','operation_id','actor','at']) &&
    nrKind(a,b,p,n)!='' && e.schema==nrKind(a,b,p,n) && e.previous_source_sha256==p.sha256 && e.previous_source_revision==p.revision &&
    e.source_sha256==n.sha256 && e.source_revision==n.revision &&
    e.previous_talk_sha256==a.sha256 && e.previous_talk_revision==a.revision &&
    e.talk_sha256==b.sha256 && e.talk_revision==b.revision && e.activity_version==g.version &&
    safeId(e.operation_id) && e.actor==request.auth.uid && e.at==request.time;
  }
  function nrTalk(a,b){
   let p=get(statePath()).data;let n=getAfter(statePath()).data;
   let g=get(ppGate()).data;let e=getAfter(nrEvent(b.revision)).data;
   return ppMaster() && get(ppCursor()).data.ready==true &&
    g.schema=='spark-source-activity-v1' && g.active_meeting_id==null && g.active_revision_id==null &&
    talkPointer(b) && b.catalog_sha256==a.catalog_sha256 && b.revision==a.revision+1 &&
    a.source_sha256==p.sha256 && a.source_revision==p.revision &&
    b.source_sha256==n.sha256 && b.source_revision==n.revision &&
    !exists(nrEvent(b.revision)) && nrEventShape(a,b,p,n,e) &&
    (b.sha256==a.sha256 || getAfter(talkBatchPath(b.sha256)).data.created_at==request.time &&
      getAfter(talkBatchPath(b.sha256)).data.created_by==request.auth.uid &&
      getAfter(talkBatchPath(b.sha256)).data.catalog_sha256==b.catalog_sha256);
  }
  function nrReceipt(k,e){
   let a=get(talkPointerPath()).data;let b=getAfter(talkPointerPath()).data;
   let p=get(statePath()).data;let n=getAfter(statePath()).data;
   return ppMaster() && k==string(b.revision) && b.revision==a.revision+1 &&
    nrEventShape(a,b,p,n,e);
  }
  function nrBatch(d,x){
   let a=get(talkPointerPath()).data;let b=getAfter(talkPointerPath()).data;
   return ppMaster() && sha(d) && d!=a.sha256 && b.sha256==d && b.revision==a.revision+1 &&
    x.keys().hasOnly(['schema','sha256','catalog_sha256','payload_json','created_by','created_at']) &&
    x.schema=='atasst-public-talk-v1' && x.sha256==d && x.catalog_sha256==a.catalog_sha256 &&
    x.payload_json is string && x.payload_json.size()>0 && x.payload_json.size()<=262143 &&
    ppHash(x.payload_json)==d && x.created_by==request.auth.uid && x.created_at==request.time &&
    b.catalog_sha256==x.catalog_sha256 && b.updated_by==request.auth.uid && b.updated_at==request.time;
  }
  match /publicTalkVersionBatches/{d} {allow create: if nrBatch(d,request.resource.data);}
  match /sourceImportState/current {allow update: if nrSource(resource.data,request.resource.data);}
  match /publicTalkState/current {allow update: if nrTalk(resource.data,request.resource.data);}
  match /publicTalkCommitEvents/{v} {
   allow get: if ppMaster();
   allow create: if nrReceipt(v,request.resource.data);
   allow list,update,delete: if false;
  }
 `;
 s=once(s,referenceAnchor,reference+referenceAnchor);
 return s;
}
