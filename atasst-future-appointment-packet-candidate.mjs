// Private intent packet, not authority. No token, raw source, or direct write.
import {appointmentRowDigest} from './atasst-appointment-edit-request-candidate.mjs';
import {isLegacyPublicTalkAssignment} from './atasst-final-excel-candidate.mjs';
const check=(ok,c)=>{if(!ok)throw Error(c)},id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
export async function buildFutureAppointmentPacket({month,actor,operations}){
 const today=new Date(Date.now()+9*3600000).toISOString().slice(0,10),b=month?.binding;
 check(id(actor)&&/^[a-f0-9]{64}$/.test(b?.sourceSha)&&Number.isSafeInteger(b.sourceRevision)&&Array.isArray(operations)&&operations.length>=1&&operations.length<=100,'FUTURE_PACKET_SCOPE');
 const out=[],seen=new Set();
 for(const op of operations){
  const d=month.independentDays?.[op.day];
  check(['ADD','UPDATE','CANCEL'].includes(op.action)&&op.day>today&&d?.sourceSha===b.sourceSha&&Number.isSafeInteger(d.revision)&&month.meeting_dates.some(x=>x.date===op.day)&&typeof op.reason==='string'&&op.reason.trim()===op.reason&&op.reason.length>0&&op.reason.length<=300,'FUTURE_PACKET_DAY');
  const item={action:op.action,day:op.day,expectedRevision:d.revision,reason:op.reason};
  if(op.action!=='ADD'){
   const row=month.appointments.filter(a=>a.date===op.day)[Number(String(op.rowId).slice(1))],k=op.day+'_'+op.rowId;
   check(/^r[0-9]{1,3}$/.test(op.rowId)&&row&&d.editableIds.includes(op.rowId)&&!isLegacyPublicTalkAssignment(row.assignment_text)&&!seen.has(k),'FUTURE_PACKET_ROW');
   seen.add(k);item.rowId=op.rowId;item.beforeDigest=await appointmentRowDigest(row);
  }
  if(op.action!=='CANCEL'){
   check(month.people.some(p=>p.person_id===op.personId)&&typeof op.assignment==='string'&&op.assignment.trim()===op.assignment&&op.assignment.length>0&&op.assignment.length<=2000&&!isLegacyPublicTalkAssignment(op.assignment),'FUTURE_PACKET_ASSIGNMENT');
   item.personId=op.personId;item.assignment=op.assignment;
  }
  out.push(item);
 }
 return {schema:'atasst-future-appointment-request-v1',actor,sourceSha:b.sourceSha,sourceRevision:b.sourceRevision,operations:out};
}
