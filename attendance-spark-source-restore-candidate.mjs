// Disabled direct restoration experiment. Does not create new historical versions.
// Source MASTER is trusted for semantic data correctness; Rules verify pointer,
// existing exact digest, audit, active-meeting exclusion and account status.
import './real-source-103.js';
const check=(ok,c)=>{if(!ok)throw Object.assign(Error(c),{code:c});};
const sha=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const id=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(s);
export function createSparkSourceRestoreCandidate({db,sdk,getUid,sessionValid,enabled=false}={}){
 const {doc,getDocFromServer,runTransaction,serverTimestamp}=sdk??{};
 const guard=u=>check(enabled===true&&id(u)&&getUid()===u&&sessionValid(u),'RESTORE_NOT_AUTHORIZED');
 const read=s=>{check(s.metadata?.fromCache===false&&s.metadata.hasPendingWrites===false,'UNVERIFIED_READ');return s.exists()?s.data():null;};
 async function restore({raw,expectedSha,expectedRevision,operationId,reason,confirmed=false}){
  const uid=getUid?.();guard(uid);check(confirmed===true&&sha(raw?.sha256)&&sha(expectedSha)&&Number.isSafeInteger(expectedRevision)&&expectedRevision>0&&id(operationId)&&typeof reason==='string'&&reason.trim()===reason&&reason.length>0&&reason.length<=300,'RESTORE_CONFIRMATION_REQUIRED');
  const target=await globalThis.AtRealSource103.decode(raw);guard(uid);
  const p=doc(db,'sourceImportState','current'),g=doc(db,'sparkSourceActivity','current'),b=doc(db,'sourceImportBatches',raw.sha256),old=doc(db,'sourceImportBatches',expectedSha),e=doc(db,'sourceRestoreEvents',String(expectedRevision+1));
  const exactAudit=x=>x?.schema==='spark-source-restore-v1'&&x.previous_sha256===expectedSha&&x.sha256===raw.sha256&&x.revision===expectedRevision+1&&x.actor===uid&&x.operation_id===operationId&&x.reason===reason;
  const result=await runTransaction(db,async tx=>{
   guard(uid);const [ps,gs,bs,os,es]=await Promise.all([p,g,b,old,e].map(x=>tx.get(x)));const a=ps.data(),gate=gs.data(),history=bs.data(),previous=os.data();
   check(history?.sha256===raw.sha256&&history.payload_json===raw.payload_json&&history.schema===raw.schema,'HISTORICAL_BACKUP_NOT_FOUND');
   check(previous?.sha256===expectedSha,'CURRENT_SOURCE_MISSING');const current=await globalThis.AtRealSource103.decode(previous);guard(uid);
   for(const [list,key] of [['people','person_id'],['seats','seat_id']]){const ids=new Set(target[list].map(x=>x[key]));check(current[list].every(x=>ids.has(x[key])),'RESTORE_WOULD_REMOVE_IDENTIFIERS');}
   if(es.exists()){check(exactAudit(es.data())&&a?.sha256===raw.sha256&&a.revision===expectedRevision+1,'RESTORE_CONFLICT');return {revision:a.revision,replayed:true};}
   check(a?.sha256===expectedSha&&a.revision===expectedRevision,'STALE_SOURCE_POINTER');
   if(raw.sha256===expectedSha)return {revision:expectedRevision,unchanged:true};
   check(gate?.schema==='spark-source-activity-v1'&&gate.active_meeting_id===null&&gate.active_revision_id===null,'ATTENDANCE_IN_PROGRESS');
   guard(uid);tx.set(e,{schema:'spark-source-restore-v1',previous_sha256:expectedSha,sha256:raw.sha256,revision:expectedRevision+1,actor:uid,operation_id:operationId,reason,at:serverTimestamp()});
   tx.update(p,{sha256:raw.sha256,revision:expectedRevision+1,updated_by:uid,updated_at:serverTimestamp()});return {revision:expectedRevision+1,replayed:false};
  });
  try{const [ps,es]=await Promise.all([getDocFromServer(p),getDocFromServer(e)]);guard(uid);const a=read(ps),audit=read(es);check(a?.sha256===raw.sha256&&a.revision===result.revision&&(result.unchanged||exactAudit(audit)),'RESTORE_COMMIT_UNKNOWN');}catch{throw Object.assign(Error('RESTORE_COMMIT_UNKNOWN'),{code:'RESTORE_COMMIT_UNKNOWN'});}
  return {...result,sha256:raw.sha256};
 }
 return Object.freeze({restore});
}
