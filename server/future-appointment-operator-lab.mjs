// B option trusted operator rehearsal. No endpoint or real project access.
import {createReferenceExcelLab} from './reference-excel-lab.mjs';
export function createFutureAppointmentOperatorLab({db,auth}){
 const api=createReferenceExcelLab({db,auth}),check=(ok,c)=>{if(!ok)throw Error(c)};
 async function authorize(token,packet){
  check(packet?.schema==='atasst-future-appointment-request-v1'&&Object.keys(packet).sort().join(',')==='actor,operations,schema,sourceRevision,sourceSha'&&Array.isArray(packet.operations)&&packet.operations.length>0&&packet.operations.length<=100,'FUTURE_PACKET_INVALID');
  const claims=await auth.verifyIdToken(token,true);check(claims.uid===packet.actor,'FUTURE_PACKET_ACTOR');
 }
 async function request(token,packet){
  await authorize(token,packet);
  const {sourceState:s}=await api.load({token});check(s.sha256===packet.sourceSha&&s.revision===packet.sourceRevision,'FUTURE_PACKET_STALE');
  return {token,raw:s.raw,expectedSourceSha:s.sha256,expectedSourceRevision:s.revision,scope:'FUTURE_APPOINTMENT_STRUCTURE',operations:packet.operations};
 }
 async function preview({token,packet}){const q=await request(token,packet);return api.previewIndependentRebind(q);}
 async function apply({token,packet,operationId,expectedDigest,confirmed=false}){
  check(confirmed===true,'FUTURE_PACKET_CONFIRMATION');const q=await request(token,packet);
  return api.applyIndependentRebind({...q,operationId,expectedDigest,confirmed:true});
 }
 async function status({token,packet,operationId,expectedDigest}){
  await authorize(token,packet);
  return api.inspectFutureAppointmentReceipt({token,operationId,expectedDigest,sourceSha:packet.sourceSha,sourceRevision:packet.sourceRevision,operations:packet.operations});
 }
 return Object.freeze({preview,apply,status});
}
