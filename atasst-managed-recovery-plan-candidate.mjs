// Local create-only recovery plan. No Firebase I/O, authorization, or writes.
// A plan is not an approved restore. Preserve original archive including fence.
import {inspectTypedArchive} from './atasst-operational-archive-xlsx-candidate.mjs';
import {inspectArchiveRecoveryReadiness} from './atasst-archive-recovery-readiness-candidate.mjs';
import {planAnchoredBackupTree,auditAnchoredBackupBaseline} from './atasst-managed-backup-anchors-candidate.mjs';
const check=(v,c)=>{if(!v)throw Error(c)},enc=new TextEncoder(),cmp=(a,b)=>a<b?-1:a>b?1:0;
const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(s))),x=>x.toString(16).padStart(2,'0')).join('');
const field=(d,k)=>d?.value?.[0]==='map'?d.value[1].find(x=>x[0]===k)?.[1]:undefined,val=(d,k)=>field(d,k)?.[1];
const projectOK=p=>typeof p==='string'&&/^demo-atasst-[a-z0-9-]+$/.test(p),safeId=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(s);
const authorityRoots=new Set(['userAccounts','phonePreparationReviewers','demoAdminGroupPolicies','demoAdminPersonalPolicies']);
const pointerRoots=new Set(['sourceImportState','publicTalkState','sparkSourceActivity','sparkMembershipEpoch','phonePreparationState','phonePreparationAuthority','publicTalkCatalogAnchor']);
// Shared classification of archive rows and rule patterns; deny the entire
// maintenanceFence root to ordinary replay, even if registry evolves.
export function classifyManagedRecoveryPath(path){
 const root=path.split('/')[0];
 if(root==='maintenanceFence')return 'FENCE_EVIDENCE_ONLY';
 if(authorityRoots.has(root))return 'AUTHORITY_REVIEW_ONLY';
 return pointerRoots.has(root)?'POINTER_CREATE_ONLY':'DATA_CREATE_ONLY';
}
export async function prepareManagedRecoveryPlanLab({parsed,readPlan,targetProject,confirmed=false,stillCurrent=()=>true,batchSize=20,maxBatchBytes=4*1024*1024}={}){
 check(confirmed===true&&projectOK(targetProject),'RECOVERY_DEMO_CONFIRMATION');
 check(Number.isSafeInteger(batchSize)&&batchSize>=1&&batchSize<=20&&Number.isSafeInteger(maxBatchBytes)&&maxBatchBytes>=1024&&maxBatchBytes<=4*1024*1024,'RECOVERY_BATCH_LIMIT');
 check(stillCurrent(),'RECOVERY_SESSION_CHANGED');
 const readiness=await inspectArchiveRecoveryReadiness(parsed,{stillCurrent}),body=await inspectTypedArchive(parsed.archive),rows=body.documents;
 check(targetProject!==body.manifest.source_project,'RECOVERY_SOURCE_TARGET_SAME');
 const closure=auditAnchoredBackupBaseline(planAnchoredBackupTree(readPlan),rows);
 const blockers=[];
 if(!closure.inputClosurePass)blockers.push('MANAGED_PATH_CLOSURE');
 const required=['sourcePointer','talkBinding','activity','initialRegistration','accountLinks'];
 for(const key of required)if(readiness.checks.find(c=>c.key===key)?.status!=='VERIFIED')blockers.push(key);
 if(readiness.checks.find(c=>c.key==='externalOrAbsentReferences')?.count>0)blockers.push('REFERENCE_REVIEW');
 const fence=rows.find(d=>d.path==='maintenanceFence/current'),phase=val(fence,'phase'),version=val(fence,'version');
 const keys=fence?.value?.[1]?.map(x=>x[0])??[];
 const fenceOwner=rows.find(d=>d.path==='userAccounts/'+val(fence,'actorUid'));
 const versionOK=['number','int64'].includes(field(fence,'version')?.[0])&&/^[1-9]\d*$/.test(version??'')&&BigInt(version)<BigInt(Number.MAX_SAFE_INTEGER);
 if(fence&&!(keys.length===6&&keys.every(k=>['schema','phase','version','jobId','actorUid','updatedAt'].includes(k))&&val(fence,'schema')==='atasst-maintenance-fence-v1'&&versionOK&&field(fence,'updatedAt')?.[0]==='timestamp'&&
 ((phase==='BACKUP'&&safeId(val(fence,'jobId'))&&safeId(val(fence,'actorUid'))&&val(fenceOwner,'role')==='MASTER_ADMIN'&&val(fenceOwner,'account_status')==='ACTIVE')||
  (phase==='IDLE'&&field(fence,'jobId')?.[0]==='null'&&field(fence,'actorUid')?.[0]==='null'))))blockers.push('FENCE_UNSAFE');
 const masters=rows.filter(d=>d.path.startsWith('userAccounts/')&&val(d,'role')==='MASTER_ADMIN'&&val(d,'account_status')==='ACTIVE');
 if(!masters.length)blockers.push('NO_ACTIVE_MASTER_METADATA');
 const batches=[],deferred=[],ordinary=[],pointers=[];
 for(const d of rows){
  const stage=classifyManagedRecoveryPath(d.path);
  if(stage==='FENCE_EVIDENCE_ONLY'){check(d.path==='maintenanceFence/current','RECOVERY_UNEXPECTED_FENCE_PATH');continue;}
  if(stage==='AUTHORITY_REVIEW_ONLY')deferred.push(d);
  else if(stage==='POINTER_CREATE_ONLY')pointers.push(d);else ordinary.push(d);
 }
 const sortRows=(a,b)=>a.path.split('/').length-b.path.split('/').length||cmp(a.path,b.path);
 // Data first, then pointers, then authority review; nothing is executed.
 // The archive is retained intact. The captured lock is evidence only.
 async function pack(stage,docs){
  let part=[],size=2;
  async function flush(){if(!part.length)return;const raw=JSON.stringify(part);batches.push({stage,index:batches.length,count:part.length,sha256:await hash(raw),rows:part});part=[];size=2;}
  for(const d of [...docs].sort(sortRows)){const n=enc.encode(JSON.stringify(d)).length+1;check(n+2<=maxBatchBytes,'RECOVERY_DOCUMENT_CAPACITY');if(part.length>=batchSize||size+n>maxBatchBytes)await flush();part.push(d);size+=n;}await flush();
 }
 if(!blockers.length){await pack('DATA_CREATE_ONLY',ordinary);await pack('POINTER_CREATE_ONLY',pointers);await pack('AUTHORITY_REVIEW_ONLY',deferred);}
 const planHeader={schema:'atasst-managed-recovery-plan-lab-v1',archiveSha:parsed.archive.sha256,sourceProject:body.manifest.source_project,targetProject,documentCount:rows.length,
  capturedFencePresent:!!fence,finalFencePolicy:'SEPARATE_VERIFIED_ACTIVATION_NEVER_REPLAY_BACKUP_LOCK',batches:batches.map(({stage,index,count,sha256})=>({stage,index,count,sha256})),blockers};
 const planSha=await hash(JSON.stringify(planHeader));check(stillCurrent(),'RECOVERY_SESSION_CHANGED');
 return {planHeader,planSha,batches,blockers,readiness,counts:{ordinary:ordinary.length,pointers:pointers.length,authorityDeferred:deferred.length,fenceEvidence:fence?1:0},localPlanVerified:blockers.length===0,
  liveCompletenessVerified:false,targetVerified:false,targetEmptyVerified:false,accountRecoveryVerified:false,writes:0,operationalRestoreAllowed:false,activationAllowed:false};
}
