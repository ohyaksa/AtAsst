// Trusted emergency stop, isolated emulator only. Do not depend on a
// readable archive, valid cursor, or successful inventory. Never delete data.
// Permanent stop evidence distinguishes emergency from normal completion.
import {canonicalFields} from '../atasst-managed-recovery-rest-candidate.mjs';
const project='demo-atasst-recovery-authority',root='projects/'+project+'/databases/(default)/documents',api='http://127.0.0.1:8080/v1/'+root;
const check=(x,c)=>{if(!x)throw Error(c)},sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
export async function emergencyStopRecoveryLab({db,archiveSha,planSha,reason,confirmed=false,stillCurrent=()=>true}={}){
 check(process.env.FIRESTORE_EMULATOR_HOST==='127.0.0.1:8080'&&process.env.ATASST_DRAFT_CONFIRM===project&&db?.projectId===project&&confirmed===true,'RECOVERY_STOP_DEMO_ONLY');
 check(sha(archiveSha)&&sha(planSha)&&['DATA_MISMATCH','AUTHORITY_CONCERN','OPERATOR_STOP'].includes(reason),'RECOVERY_STOP_INPUT');
 const guard=()=>check(stillCurrent(),'RECOVERY_STOP_SESSION');guard();
 async function get(path,missing=false){
  guard();const r=await fetch(api+'/'+path,{headers:{Authorization:'Bearer owner'},redirect:'error',cache:'no-store'});guard();
  const d=await r.json();guard();if(missing&&r.status===404&&d?.error?.status==='NOT_FOUND')return null;
  check(r.status===200&&d.name===root+'/'+path&&typeof d.updateTime==='string','RECOVERY_STOP_READ');return d;
 }
 const a=await get('recoveryAuthorityLab/current'),f=a.fields;
 check(f?.schema?.stringValue==='atasst-recovery-authority-lab-v1'&&f.targetProject?.stringValue===project&&f.archiveSha?.stringValue===archiveSha&&f.planSha?.stringValue===planSha&&typeof f.enabled?.booleanValue==='boolean','RECOVERY_STOP_BINDING');
 const markerPath='recoveryEmergencyStopLab/current',markerFields={schema:{stringValue:'atasst-recovery-emergency-stop-lab-v1'},archiveSha:{stringValue:archiveSha},planSha:{stringValue:planSha},targetProject:{stringValue:project},reason:{stringValue:reason}};
 const old=await get(markerPath,true);
 if(old){
  check(f.enabled.booleanValue===false&&canonicalFields(old.fields)===canonicalFields(markerFields),'RECOVERY_STOP_MARKER_CONFLICT');
  return {schema:'atasst-recovery-emergency-stop-result-lab-v1',stopped:true,replayed:true,writes:0,inventoryVerified:false,activationAllowed:false,operationalRestoreAllowed:false};
 }
 // Refuse to reinterpret a normal completed revocation as an emergency.
 check(f.enabled.booleanValue===true,'RECOVERY_STOP_ALREADY_DISABLED');
 const writes=[{update:{name:a.name,fields:{enabled:{booleanValue:false}}},updateMask:{fieldPaths:['enabled']},currentDocument:{updateTime:a.updateTime}},{update:{name:root+'/'+markerPath,fields:markerFields},currentDocument:{exists:false}}];
 guard();const r=await fetch(api+':commit',{method:'POST',headers:{Authorization:'Bearer owner','Content-Type':'application/json'},redirect:'error',body:JSON.stringify({writes})});guard();
 check(r.status===200,'RECOVERY_STOP_COMMIT_UNKNOWN');const ack=await r.json();guard();check(ack.writeResults?.length===2,'RECOVERY_STOP_COMMIT_UNKNOWN');
 const after=await get('recoveryAuthorityLab/current'),marker=await get(markerPath);
 check(canonicalFields(after.fields)===canonicalFields({...f,enabled:{booleanValue:false}})&&canonicalFields(marker.fields)===canonicalFields(markerFields),'RECOVERY_STOP_POSTCHECK');
 return {schema:'atasst-recovery-emergency-stop-result-lab-v1',stopped:true,replayed:false,writes:2,inventoryVerified:false,activationAllowed:false,operationalRestoreAllowed:false};
}
