// A increment 4: dedicated publication/receipt grants behind common fence.
// No ordinary Rules route is reopened until exact immutable receipt and epoch.
import {maintenanceRosterApplyRules} from './maintenance-roster-apply-rules.mjs';
export function maintenanceRosterPublicationRules(options={}){
 const s=maintenanceRosterApplyRules(options),anchor='  function mfAuthority(){';
 if(s.split(anchor).length!==2)throw Error('ROSTER_PUBLICATION_ANCHOR');
 const combined=s.replace(anchor,()=>`
  function rpReceipt(j){return /databases/$(database)/documents/maintenanceRosterReceipts/$(j);}
  function rpJob(){return get(mfJobPath(raFence().jobId)).data;}
  function rpOwned(f,c){return request.auth!=null && f.actorUid==request.auth.uid && f.jobId==c.jobId && c.actorUid==request.auth.uid && c.next==5 && f.phase in ['APPLYING','VERIFYING'];}
  function rpRead(){let f=raFence();let c=raCurrent();return ppMaster() && rpOwned(f,c);}
  function rpPublishing(){let f=raFence();let c=raCurrent();let n=getAfter(mfFencePath()).data;return rpOwned(f,c) && f.phase=='APPLYING' && n.phase=='VERIFYING' && n.jobId==f.jobId && n.actorUid==f.actorUid && n.version==f.version+1 && n.updatedAt==request.time;}
  function rpSourceAfter(a,c,n){return pointer(n) && n.sha256==c.nextSourceSha && n.revision==a.sourceRevision+1;}
  function rpTalkAfter(a,c,n){return talkPointer(n) && n.sha256==a.talkSha && n.revision==a.talkRevision+1 && n.source_sha256==c.nextSourceSha && n.source_revision==a.sourceRevision+1;}
  function rpEvent(a,c){return {'schema':'atasst-reference-rebind-v1','previous_source_sha256':a.sourceSha,'previous_source_revision':a.sourceRevision,'source_sha256':c.nextSourceSha,'source_revision':a.sourceRevision+1,'previous_talk_sha256':a.talkSha,'previous_talk_revision':a.talkRevision,'talk_sha256':a.talkSha,'talk_revision':a.talkRevision+1,'activity_version':a.activityVersion,'operation_id':c.jobId,'actor':request.auth.uid,'at':request.time};}
  function rpRaw(d,c){return d.schema=='atasst-private-source-v1' && d.sha256==c.nextSourceSha && d.payload_json is string && d.payload_json.size()>0 && d.payload_json.size()<=262143 && ppHash(d.payload_json)==c.nextSourceSha;}
  function rpSource(a,c,old,n){
   let p=batchPath(c.nextSourceSha);let d=getAfter(p).data;
   return rpPublishing() && old.sha256==a.sourceSha && old.revision==a.sourceRevision && rpSourceAfter(a,c,n) && rpRaw(d,c) &&
    (exists(p)?get(p).data==d:d.created_by==request.auth.uid && d.created_at==request.time);
  }
  function rpTalk(a,c,old,n){return rpPublishing() && old.sha256==a.talkSha && old.revision==a.talkRevision && old.source_sha256==a.sourceSha && old.source_revision==a.sourceRevision && old.catalog_sha256==n.catalog_sha256 && rpTalkAfter(a,c,n);}
  function rpBatch(a,c,d,x){return rpPublishing() && d==c.nextSourceSha && x.keys().hasOnly(['schema','sha256','payload_json','created_by','created_at']) && rpRaw(x,c) && x.created_by==request.auth.uid && x.created_at==request.time && rpSourceAfter(a,c,getAfter(statePath()).data);}
  function rpPublishFence(f,n,c,a){
   let p=getAfter(statePath()).data;let t=getAfter(talkPointerPath()).data;let e=getAfter(talkEventPath(a.talkRevision+1)).data;
   return ppMaster() && rpOwned(f,c) && f.phase=='APPLYING' && mfFenceShape(n) && n.phase=='VERIFYING' && n.jobId==f.jobId && n.actorUid==f.actorUid && n.version==f.version+1 &&
    rpSourceAfter(a,c,p) && rpTalkAfter(a,c,t) && e==rpEvent(a,c);
  }
  function rpReceiptShape(a,c,r){return r=={'schema':'atasst-roster-maintenance-receipt-v1','jobId':c.jobId,'actorUid':request.auth.uid,'kind':c.kind,'planSha':c.planSha,'rootHash':c.rootHash,'publicationSha':c.publicationSha,'sourceSha':c.nextSourceSha,'sourceRevision':a.sourceRevision+1,'talkSha':a.talkSha,'talkRevision':a.talkRevision+1,'membershipEpoch':a.membershipEpoch+1,'controlRevision':c.controlAfter,'at':request.time};}
  function rpPublished(a,c){let s=get(statePath()).data;let t=get(talkPointerPath()).data;return s.sha256==c.nextSourceSha && s.revision==a.sourceRevision+1 && t.sha256==a.talkSha && t.revision==a.talkRevision+1 && t.source_sha256==s.sha256 && t.source_revision==s.revision;}
  function rpEpochAfter(a,c,e){return e=={'schema':'spark-membership-epoch-v1','version':a.membershipEpoch+1,'last_correction_id':c.jobId};}
  function rpIssue(a,c,r,j){let f=raFence();return ppMaster() && rpOwned(f,c) && f.phase=='VERIFYING' && j==c.jobId && rpReceiptShape(a,c,r) && rpPublished(a,c) && get(ppEpoch()).data.version==a.membershipEpoch && rpEpochAfter(a,c,getAfter(ppEpoch()).data);}
  function rpEpoch(a,c,old,n){let f=raFence();return rpOwned(f,c) && f.phase=='VERIFYING' && old.schema=='spark-membership-epoch-v1' && old.version==a.membershipEpoch && rpEpochAfter(a,c,n) && !exists(rpReceipt(c.jobId)) && rpReceiptShape(a,c,getAfter(rpReceipt(c.jobId)).data);}
  function rpRelease(f,n,a,c){
   let e=get(ppEpoch()).data;let r=get(rpReceipt(c.jobId)).data;
   return ppMaster() && rpOwned(f,c) && f.phase=='VERIFYING' && mfFenceShape(n) && n.phase=='IDLE' && n.jobId==null && n.actorUid==null && n.version==f.version+1 &&
    rpEpochAfter(a,c,e) && rpPublished(a,c) && r.schema=='atasst-roster-maintenance-receipt-v1' && r.jobId==c.jobId && r.actorUid==f.actorUid && r.planSha==c.planSha && r.membershipEpoch==e.version;
  }
  function rpTyped(path){let c=raCurrent();return rpRead() && raFence().phase=='VERIFYING' && (path==raCtrl(c.personId) || path==raMember(c.newMembershipId) || path==raProj(c.personId,c.newMembershipId) || (raRegister(c)?path==raPerson(c.personId) || path==raPart(c.personId):path==raMember(c.oldMembershipId) || path==raProj(c.personId,c.oldMembershipId)));}
  match /maintenanceFence/current{allow update: if (resource.data.phase=='APPLYING' && request.resource.data.phase=='VERIFYING' && rpPublishFence(resource.data,request.resource.data,raCurrent(),rpJob())) || (resource.data.phase=='VERIFYING' && request.resource.data.phase=='IDLE' && rpRelease(resource.data,request.resource.data,rpJob(),raCurrent()));}
  match /sourceImportState/current{allow get: if rpRead();allow update: if rpSource(rpJob(),raCurrent(),resource.data,request.resource.data);}
  match /sourceImportBatches/{d}{allow get: if rpRead() && d in [rpJob().sourceSha,raCurrent().nextSourceSha];allow create: if rpBatch(rpJob(),raCurrent(),d,request.resource.data);}
  match /publicTalkState/current{allow get: if rpRead();allow update: if rpTalk(rpJob(),raCurrent(),resource.data,request.resource.data);}
  match /publicTalkVersionBatches/{d}{allow get: if rpRead() && d==rpJob().talkSha;}
  match /publicTalkCatalogAnchor/current{allow get: if rpRead();}
  match /publicTalkCommitEvents/{v}{allow get: if rpRead() && v==string(rpJob().talkRevision+1);allow create: if rpPublishing() && v==string(rpJob().talkRevision+1) && request.resource.data==rpEvent(rpJob(),raCurrent());}
  match /sparkMembershipEpoch/current{allow get: if rpRead();allow update: if rpEpoch(rpJob(),raCurrent(),resource.data,request.resource.data);}
  match /sparkSourceActivity/current{allow get: if rpRead();}
  match /maintenanceRosterReceipts/{j}{allow get: if rpRead() && j==raFence().jobId;allow create: if rpIssue(rpJob(),raCurrent(),request.resource.data,j);allow list,update,delete: if false;}
  match /people/{p}{allow get: if rpTyped(raPerson(p));}
  match /attendanceParticipants/{p}{allow get: if rpTyped(raPart(p));}
  match /personGroupMemberships/{m}{allow get: if rpTyped(raMember(m));}
  match /attendanceParticipants/{p}/groupMemberships/{m}{allow get: if rpTyped(raProj(p,m));}
  match /personMembershipControls/{p}{allow get: if rpTyped(raCtrl(p));}
 `+anchor);
 if(!options.narrow)return combined;
 // Ordinary reads must not evaluate recovery-only document lookups in IDLE
 // or before the first fence exists. Preserve every recovery predicate.
 let out=combined.replace(/allow get: if (raTargetRead|rpRead|rpTyped)\(/g,'allow get: if !mfNormalRead() && $1(');
 // Dispatch all dedicated write grants before evaluating recovery arguments.
 // They are already restricted to non-IDLE phases by their own predicates.
 const recovery= /allow (create|update|create,update): if (raTargetWrite|rpSource|rpTalk|rpBatch|rpPublishing|rpEpoch|rpIssue)\(/g;
 let routed=0;
 out=out.replace(recovery,(_,verbs,fn)=>{routed++;return 'allow '+verbs+': if !mfNormalRead() && '+fn+'(';});
 if(routed!==11)throw Error('NARROW_RECOVERY_DISPATCH '+routed);
 // Initialization is impossible once a bootstrap cursor exists. Test that
 // before the expensive approval/path reads, retaining their original checks.
 out=out.replace(/allow update: if mfNormalWrite\(\) && \(mfSourceTransition\(/g,'allow update: if mfNormalWrite() && (!exists(ppCursor()) && !exists(ppRoot()) && mfSourceTransition(');
 out=out.replace(/allow create: if mfNormalWrite\(\) && \(mfBatch\(/g,'allow create: if mfNormalWrite() && (!exists(ppCursor()) && !exists(ppRoot()) && mfBatch(');
 const oldLegacy='(master() && !existsAfter(ppRoot()) &&';
 if(out.split(oldLegacy).length!==3)throw Error('NARROW_LEGACY_DISPATCH');
 out=out.split(oldLegacy).join('(!exists(ppCursor()) && master() && !existsAfter(ppRoot()) &&');
 // A completed bootstrap also requires hash validation if the authority
 // document is absent in an isolated pre-seeded fixture or damaged DB.
 const oldHash='(!existsAfter(ppRoot()) || ppHash(request.resource.data.payload_json)==digest)';
 if(out.split(oldHash).length!==2)throw Error('NARROW_HASH_DISPATCH');
 out=out.replace(oldHash,'((!exists(ppCursor()) && !existsAfter(ppRoot())) || ppHash(request.resource.data.payload_json)==digest)');
 return out;
}
