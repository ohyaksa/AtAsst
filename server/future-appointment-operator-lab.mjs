// B option trusted operator rehearsal. No endpoint or real project access.
import {createReferenceExcelLab} from './reference-excel-lab.mjs';
// Bundle explicit selected requests only. Never infer cancellation from a file.
export function bundleFutureAppointmentPackets(packets){
 const check=(ok,c)=>{if(!ok)throw Error(c)},id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
 check(Array.isArray(packets)&&packets.length>=1&&packets.length<=4,'FUTURE_BUNDLE_LIMIT');
 const first=packets[0],operations=[],targets=new Set(),additions=new Set();
 for(const p of packets){
  check(p?.schema==='atasst-future-appointment-request-v1'&&Object.keys(p).sort().join(',')==='actor,operations,schema,sourceRevision,sourceSha'&&id(p.actor)&&p.actor===first.actor&&/^[a-f0-9]{64}$/.test(p.sourceSha)&&p.sourceSha===first.sourceSha&&Number.isSafeInteger(p.sourceRevision)&&p.sourceRevision>0&&p.sourceRevision===first.sourceRevision&&Array.isArray(p.operations)&&p.operations.length>=1,'FUTURE_BUNDLE_BINDING');
  for(const op of p.operations){
   check(op&&['ADD','UPDATE','CANCEL'].includes(op.action)&&/^\d{4}-\d{2}-\d{2}$/.test(op.day),'FUTURE_BUNDLE_OPERATION');
   const key=op.action==='ADD'?JSON.stringify([op.day,op.personId,op.assignment]):JSON.stringify([op.day,op.rowId]),set=op.action==='ADD'?additions:targets;
   check(!set.has(key),'FUTURE_BUNDLE_DUPLICATE');set.add(key);operations.push(structuredClone(op));
   check(operations.length<=100,'FUTURE_BUNDLE_LIMIT');
  }
 }
 return {schema:first.schema,actor:first.actor,sourceSha:first.sourceSha,sourceRevision:first.sourceRevision,operations};
}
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
 const select=(packet,packets)=>{check((packet!==undefined)!==(packets!==undefined),'FUTURE_PACKET_EXCLUSIVE');return packets===undefined?packet:bundleFutureAppointmentPackets(packets);};
 async function preview({token,packet,packets}){const q=await request(token,select(packet,packets));return api.previewIndependentRebind(q);}
 async function apply({token,packet,packets,operationId,expectedDigest,confirmed=false}){
  check(confirmed===true,'FUTURE_PACKET_CONFIRMATION');const q=await request(token,select(packet,packets));
  return api.applyIndependentRebind({...q,operationId,expectedDigest,confirmed:true});
 }
 async function status({token,packet,packets,operationId,expectedDigest}){
  packet=select(packet,packets);await authorize(token,packet);
  return api.inspectFutureAppointmentReceipt({token,operationId,expectedDigest,sourceSha:packet.sourceSha,sourceRevision:packet.sourceRevision,operations:packet.operations});
 }
 return Object.freeze({preview,apply,status});
}
