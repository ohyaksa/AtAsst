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
 // source semantics are unchanged. There is no post-registration source edit
 // in this narrow stage: future coupled source/talk editing is a release gate.
 s=once(s,'request.resource.data.payload_json.size() <= 262143 &&','request.resource.data.payload_json.size() <= 262143 &&\n        (!existsAfter(ppRoot()) || ppHash(request.resource.data.payload_json)==digest) &&');
 return s;
}
