// Isolated final-composition candidate: forbid source-only pointer publication
// once a talk pointer exists. The accompanying immutable receipt and talk CAS
// are validated by the already-tested weekend transition rules.
import {sparkHistoricalRecloseRulesCandidate} from './spark-historical-reclose-rules-candidate.mjs';
const once=(s,a,b)=>{if(s.indexOf(a)<0||s.indexOf(a)!==s.lastIndexOf(a))throw Error('REFERENCE_RULES_BASELINE_CHANGED '+a);return s.replace(a,()=>b)};
export function sparkReferenceRebindRulesCandidate(){
 let s=sparkHistoricalRecloseRulesCandidate();
 const anchor='  match /sourceImportState/current {';
 s=once(s,anchor,`  function sourceTalkCoupled(b){
   return !exists(talkPointerPath()) ||
    (getAfter(talkPointerPath()).data.source_sha256==b.sha256 &&
     getAfter(talkPointerPath()).data.source_revision==b.revision &&
     getAfter(talkPointerPath()).data.revision==get(talkPointerPath()).data.revision+1);
  }
`+anchor);
 s=once(s,"allow update: if master() && sourceIdle() && resource.data.revision is int && request.resource.data.revision == resource.data.revision + 1 && (nextPointer(request.resource.data) || existingRestore(resource.data,request.resource.data));","allow update: if master() && sourceIdle() && resource.data.revision is int && request.resource.data.revision == resource.data.revision + 1 && sourceTalkCoupled(request.resource.data) && (nextPointer(request.resource.data) || existingRestore(resource.data,request.resource.data));");
 s=once(s,"e.schema=='atasst-weekend-commit-v1' && e.previous_source_sha256==os.sha256","(e.schema=='atasst-weekend-commit-v1' || (e.schema=='atasst-reference-rebind-v1' && b.sha256==a.sha256 && ns.sha256!=os.sha256)) && e.previous_source_sha256==os.sha256");
 s=once(s,"return idle(g) && getAfter(activityPath()).data==g && talkPointer(b)","return idle(g) && getAfter(activityPath()).data==g && a.source_sha256==os.sha256 && a.source_revision==os.revision && talkPointer(b)");
 return s;
}
