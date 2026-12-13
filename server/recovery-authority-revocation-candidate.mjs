// Trusted emulator-only revocation, NOT normal AtAsst or an IAM issuer.
// Retain tickets and authority evidence, disable recovery access by exact CAS.
// No production token, remote endpoint, user account or operational activation.
import {prepareRecoveryTicketPacketLab} from '../atasst-managed-recovery-ticket-candidate.mjs';
import {canonicalFields} from '../atasst-managed-recovery-rest-candidate.mjs';
import {auditRecoveryTargetInventoryLab} from './recovery-target-inventory-candidate.mjs';
const project='demo-atasst-recovery-authority',root='projects/'+project+'/databases/(default)/documents',api='http://127.0.0.1:8080/v1/'+root;
const check=(v,c)=>{if(!v)throw Error(c)};
export async function revokeRecoveryAuthorityLab({db,ticketOptions,confirmed=false,quiescent=false,stillCurrent=()=>true}={}){
 check(process.env.FIRESTORE_EMULATOR_HOST==='127.0.0.1:8080'&&process.env.ATASST_DRAFT_CONFIRM===project&&db?.projectId===project&&ticketOptions?.planOptions?.targetProject===project&&confirmed===true&&quiescent===true,'RECOVERY_REVOKE_DEMO_ONLY');
 const guard=()=>check(stillCurrent(),'RECOVERY_REVOKE_SESSION');guard();
 const packet=await prepareRecoveryTicketPacketLab({...ticketOptions,confirmed:true,stillCurrent});guard();
 const audit=phase=>auditRecoveryTargetInventoryLab({db,ticketOptions,phase,confirmed:true,quiescent:true,stillCurrent});
 async function readAuthority(){
  guard();const r=await fetch(api+'/recoveryAuthorityLab/current',{headers:{Authorization:'Bearer owner'},redirect:'error',cache:'no-store'});guard();
  check(r.status===200,'RECOVERY_REVOKE_AUTHORITY_READ');const d=await r.json();guard();
  check(d.name===packet.authority.name&&typeof d.updateTime==='string'&&typeof d.fields?.enabled?.booleanValue==='boolean','RECOVERY_REVOKE_AUTHORITY_SHAPE');
  const enabled=d.fields.enabled.booleanValue;
  check(canonicalFields(d.fields)===canonicalFields({...packet.authority.fields,enabled:{booleanValue:enabled}}),'RECOVERY_REVOKE_AUTHORITY_BINDING');
  return {enabled,updateTime:d.updateTime};
 }
 const before=await readAuthority();
 if(!before.enabled){
  const verified=await audit('REVOKED');check(verified.recoveryAuthorityRevoked,'RECOVERY_REVOKE_INVENTORY_BLOCKED');
  return {schema:'atasst-recovery-revocation-lab-v1',archiveSha:packet.archiveSha,planSha:packet.planSha,recoveryAuthorityRevoked:true,replayed:true,inventoryVerified:true,activationAllowed:false,accountRecoveryVerified:false,writes:0};
 }
 const verified=await audit('RESTORED');check(verified.targetInventoryVerified,'RECOVERY_REVOKE_INVENTORY_BLOCKED');guard();
 const current=await readAuthority();check(current.enabled&&current.updateTime===before.updateTime,'RECOVERY_REVOKE_AUTHORITY_CHANGED');
 // Atomic CAS on the immutable authority document; do not retry ambiguous
 // commits. Next invocation checks disabled authority and complete inventory.
 const request={writes:[{update:{name:packet.authority.name,fields:{enabled:{booleanValue:false}}},updateMask:{fieldPaths:['enabled']},currentDocument:{updateTime:before.updateTime}}]};
 guard();const r=await fetch(api+':commit',{method:'POST',headers:{Authorization:'Bearer owner','Content-Type':'application/json'},redirect:'error',body:JSON.stringify(request)});guard();
 check(r.status===200,'RECOVERY_REVOKE_COMMIT_UNKNOWN');
 const ack=await r.json();guard();check(ack.writeResults?.length===1,'RECOVERY_REVOKE_COMMIT_UNKNOWN');
 const after=await audit('REVOKED');check(after.recoveryAuthorityRevoked,'RECOVERY_REVOKE_POSTCHECK_FAILED');
 return {schema:'atasst-recovery-revocation-lab-v1',archiveSha:packet.archiveSha,planSha:packet.planSha,recoveryAuthorityRevoked:true,replayed:false,inventoryVerified:true,activationAllowed:false,accountRecoveryVerified:false,writes:1};
}
