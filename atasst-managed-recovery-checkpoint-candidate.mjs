// Synthetic recovery executor contract; no Firestore, Auth or network API.
// An adapter must atomically create data and advance its durable checkpoint.
// Real target isolation, authority and inventory proof remain separate gates.
import {prepareManagedRecoveryPlanLab} from './atasst-managed-recovery-plan-candidate.mjs';
const check=(x,c)=>{if(!x)throw Error(c)},cmp=(a,b)=>a<b?-1:a>b?1:0;
const json=JSON.stringify;
const sorted=rows=>[...rows].sort((a,b)=>cmp(a.path,b.path));
const projectOK=p=>typeof p==='string'&&/^demo-atasst-[a-z0-9-]+$/.test(p);
export async function advanceManagedRecoverySimulation({planOptions,adapter,confirmed=false,maxBatches=3,stillCurrent=()=>true}={}){
 check(confirmed===true&&projectOK(planOptions?.targetProject)&&adapter?.kind==='SYNTHETIC_ONLY'&&adapter.projectId===planOptions.targetProject&&typeof adapter.snapshot==='function'&&typeof adapter.atomicCommit==='function','RECOVERY_CHECKPOINT_DEMO_ONLY');
 check(Number.isInteger(maxBatches)&&maxBatches>=1&&maxBatches<=5,'RECOVERY_CHECKPOINT_BATCH_LIMIT');
 check(stillCurrent(),'RECOVERY_CHECKPOINT_SESSION');
 // Recompute from the verified archive instead of trusting caller-modified
 // batches or a local cursor. Authority review batches are never executed.
 const plan=await prepareManagedRecoveryPlanLab({...planOptions,confirmed:true,stillCurrent});
 check(plan.localPlanVerified&&plan.blockers.length===0,'RECOVERY_CHECKPOINT_PLAN_BLOCKED');
 const batches=plan.batches.filter(b=>['DATA_CREATE_ONLY','POINTER_CREATE_ONLY'].includes(b.stage)),total=batches.length;
 check(batches.every((b,i)=>b.index===i),'RECOVERY_CHECKPOINT_ORDER');
 const cp=n=>({schema:'atasst-recovery-checkpoint-lab-v1',planSha:plan.planSha,archiveSha:plan.planHeader.archiveSha,projectId:plan.planHeader.targetProject,next:n,total,phase:n===total?'DATA_VERIFIED_AUTHORITY_PENDING':'RESTORING'});
 const expected=n=>sorted(batches.slice(0,n).flatMap(b=>b.rows));
 async function verify(){
  check(stillCurrent(),'RECOVERY_CHECKPOINT_SESSION');const snap=await adapter.snapshot();check(stillCurrent(),'RECOVERY_CHECKPOINT_SESSION');
  check(snap?.authoritative===true&&Array.isArray(snap.rows),'RECOVERY_CHECKPOINT_SNAPSHOT');
  const c=snap.checkpoint;
  if(c===null){check(snap.rows.length===0,'RECOVERY_CHECKPOINT_TARGET_NOT_EMPTY');return {next:0,checkpoint:null};}
  check(Number.isSafeInteger(c?.next)&&c.next>=0&&c.next<=total&&json(c)===json(cp(c.next)),'RECOVERY_CHECKPOINT_BINDING');
  check(json(sorted(snap.rows))===json(expected(c.next)),'RECOVERY_CHECKPOINT_READBACK_MISMATCH');
  return {next:c.next,checkpoint:c};
 }
 let status=await verify(),advanced=0;
 while(status.next<total&&advanced<maxBatches){
  check(stillCurrent(),'RECOVERY_CHECKPOINT_SESSION');
  const before=status,batch=batches[before.next],next=cp(before.next+1);
  // Never retry an ambiguous acknowledgement within the same invocation.
  // On restart, authoritative snapshot identifies whether commit occurred.
  await adapter.atomicCommit({expectedCheckpoint:before.checkpoint,nextCheckpoint:next,createOnly:structuredClone(batch.rows)});
  status=await verify();check(status.next===before.next+1,'RECOVERY_CHECKPOINT_COMMIT_UNKNOWN');advanced++;
 }
 return {schema:'atasst-recovery-checkpoint-result-lab-v1',planSha:plan.planSha,next:status.next,total,advanced,
  verifiedDataCount:expected(status.next).length,dataPhaseComplete:status.next===total,
  authorityDeferred:plan.counts.authorityDeferred,fenceEvidence:plan.counts.fenceEvidence,
  liveCompletenessVerified:false,operationalRestoreAllowed:false,activationAllowed:false,operationalWrites:0};
}
