// Candidate composition for the owner-approved same-MASTER initial registration.
// Keep the original two-person day-review constraints unchanged.
import {phonePreparationRules} from '../attendance-draft-010/phone-preparation-rules.mjs';
const once=(s,a,b)=>{if(s.split(a).length!==2)throw Error('MASTER_FIRST_RULES_ANCHOR '+a);return s.replace(a,()=>b);};
export function masterFirstRegistrationRules({registrationBaseline=null}={}){
 let s=phonePreparationRules({registrationBaseline});
 const anchor='  match /sourceImportState/current {';
 const helpers=`
  function mfAuthority(){return getAfter(ppRoot()).data;}
  function mfBound(a){return a.reviewMode=='MASTER_SELF' && a.actorUid==request.auth.uid && a.reviewerUid==request.auth.uid && a.approvedAt==request.time && !exists(ppRoot());}
  function mfSource(a,p,n){return a.previousSourceSha==p.sha256 && a.previousSourceRevision==p.revision && a.sourceSha==n.sha256 && a.sourceRevision==n.revision && ((n.sha256==p.sha256 && n.revision==p.revision) || (n.sha256!=p.sha256 && n.revision==p.revision+1));}
  function mfApproval(a){
   let p=get(statePath()).data;let n=getAfter(statePath()).data;let t=getAfter(talkPointerPath()).data;
   return ppMaster() && mfBound(a) && safeId(a.job) &&
    a.keys().hasOnly(['job','actorUid','reviewerUid','reviewMode','count','rootHash','sourceSha','sourceRevision','previousSourceSha','previousSourceRevision','talkSha','catalogSha','membershipJson','membershipSha','approvedAt']) &&
    a.count is int && a.count>0 && a.count<=4600 && sha(a.rootHash) && sha(a.sourceSha) && sha(a.previousSourceSha) && sha(a.talkSha) && sha(a.catalogSha) && sha(a.membershipSha) &&
    a.membershipJson is string && a.membershipJson.size()>0 && a.membershipJson.size()<=262143 && ppHash(a.membershipJson)==a.membershipSha &&
    mfSource(a,p,n) && t.updated_at==request.time && t.updated_by==request.auth.uid && t.sha256==a.talkSha && t.catalog_sha256==a.catalogSha && t.revision==1 && t.source_sha256==a.sourceSha && t.source_revision==a.sourceRevision &&
    !exists(ppCursor()) && !exists(ppEpoch()) && !exists(ppGate()) && !existsAfter(/databases/$(database)/documents/membershipBootstrapLab/current);
  }
  function mfPointer(a,b){
   return ppMaster() && mfBound(a) && talkPointer(b) && b.revision==1 && b.sha256==a.talkSha && b.catalog_sha256==a.catalogSha && b.source_sha256==a.sourceSha && b.source_revision==a.sourceRevision &&
     !exists(talkCatalogPath()) && !exists(talkBatchPath(b.sha256)) &&
     getAfter(talkCatalogPath()).data=={'schema':'atasst-public-talk-catalog-anchor-v1','sha256':b.catalog_sha256} &&
     getAfter(talkBatchPath(b.sha256)).data.sha256==b.sha256 && getAfter(talkBatchPath(b.sha256)).data.catalog_sha256==b.catalog_sha256;
  }
  function mfBatch(d,x){
   let a=mfAuthority();let p=getAfter(talkPointerPath()).data;
   return ppMaster() && mfBound(a) && d==a.talkSha && p.sha256==d && p.revision==1 &&
    x.keys().hasOnly(['schema','sha256','catalog_sha256','payload_json','created_by','created_at']) &&
    x.schema=='atasst-public-talk-v1' && x.sha256==d && x.catalog_sha256==a.catalogSha && x.payload_json is string && x.payload_json.size()>0 && x.payload_json.size()<=262143 &&
    ppHash(x.payload_json)==d && x.created_by==request.auth.uid && x.created_at==request.time;
  }
  function mfSourceTransition(p,n){let a=mfAuthority();return ppMaster() && mfBound(a) && mfSource(a,p,n) && n.sha256!=p.sha256 && nextPointer(n);}
  match /sourceImportState/current {allow update: if mfSourceTransition(resource.data,request.resource.data);}
  match /publicTalkState/current {allow create: if mfPointer(mfAuthority(),request.resource.data);}
  match /publicTalkCatalogAnchor/current {allow create: if ppMaster() && mfBound(mfAuthority()) && request.resource.data=={'schema':'atasst-public-talk-catalog-anchor-v1','sha256':mfAuthority().catalogSha} && getAfter(talkPointerPath()).data.catalog_sha256==mfAuthority().catalogSha;}
  match /publicTalkVersionBatches/{d} {allow create: if mfBatch(d,request.resource.data);}
  function mfRead(){return ppMaster() && !exists(ppRoot()) && !exists(ppCursor()) && !exists(ppEpoch()) && !exists(ppGate()) && !exists(talkPointerPath()) && !exists(talkCatalogPath());}
  match /people/{p}{allow list: if mfRead() && request.query.limit<=151;}
  match /userAccounts/{u}{allow list: if mfRead() && request.query.limit<=151;}
  match /membershipBootstrapLab/current {allow get: if ppMaster();}
`;
 s=once(s,anchor,helpers+anchor);
 s=once(s,'allow create: if ppApproval(request.resource.data);',registrationBaseline===null?'allow create: if mfApproval(request.resource.data) || ppApproval(request.resource.data);':'allow create: if mfApproval(request.resource.data);');
 return s;
}
