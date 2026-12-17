// Owner-approved option A. Verified monthly composition, ordinary person
// reassignment only. Prepared typed day is independent of attendance hash.
// Still isolated; no authority change to legacy production reads.
import {reconstructTypedAppointmentDay,reconstructTypedAppointmentAtPin} from './atasst-typed-appointment-replay-candidate.mjs';
const check=(v,c)=>{if(!v)throw Error(c)};
const stable=x=>Array.isArray(x)?x.map(stable):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
const eq=(a,b)=>JSON.stringify(stable(a))===JSON.stringify(stable(b));
export function createIndependentAppointmentReaderCandidate({reader,typedReader,db,sdk,session,enabled=false}={}){
 const guard=g=>check(enabled===true&&g?.uid&&g.same(),'INDEPENDENT_APPOINTMENT_SESSION');
 async function month(period){
  const g=session?.();guard(g);const base=await reader.monthWithBinding(period),b=base.binding;
  const src={people:base.people,meeting_dates:base.meeting_dates,appointments:base.appointments},sourceState={data:src,sha256:b.sourceSha,revision:b.sourceRevision};
  const changes=new Map(),independentDays={};
  for(const day of base.meeting_dates){
   guard(g);const key={day:day.date,sourceSha:b.sourceSha},d=await typedReader.inspectOptional(key);
   if(d===null){changes.set(day.date,null);continue;}
   const replay=await reconstructTypedAppointmentDay({reader:{load:async()=>({sourceState})},typedReader,day:day.date,sourceSha:b.sourceSha,expectedRevision:d.revision,maxEvents:300});
   check(replay.verified===true,'INDEPENDENT_APPOINTMENT_REPLAY');
   changes.set(day.date,d);independentDays[day.date]={revision:d.revision,lastOperationId:d.lastOperationId,editableIds:[...d.editableIds],sourceSha:b.sourceSha};
  }
  // All day revisions and the base month must still match. A concurrent
  // change yields an explicit retry rather than mixed or stale results.
  for(const [day,d] of changes){guard(g);check(eq(await typedReader.inspectOptional({day,sourceSha:b.sourceSha}),d),'INDEPENDENT_APPOINTMENT_CHANGED');}
  const again=await reader.monthWithBinding(period);guard(g);check(eq(again,base),'INDEPENDENT_REFERENCE_CHANGED');
  const cursors=new Map();
  const appointments=base.appointments.map(a=>{const d=changes.get(a.date);if(!d)return a;const i=cursors.get(a.date)??0;const row=d.rows['r'+i];check(row,'INDEPENDENT_APPOINTMENT_ROW');cursors.set(a.date,i+1);return row;});
  check([...changes].every(([day,d])=>!d||(cursors.get(day)??0)===Object.keys(d.rows).length),'INDEPENDENT_APPOINTMENT_COUNT');
  return {...base,appointments,independentDays};
 }
 async function reassignAppointment(args){const g=session?.();guard(g);const result=await typedReader.reassign(args);guard(g);return result;}
 async function historical(day){
  const g=session?.();guard(g);const snap=await sdk.getDocFromServer(sdk.doc(db,'attendanceAppointmentPinsLab',day));guard(g);
  check(snap.exists()&&snap.metadata?.fromCache===false&&!snap.metadata.hasPendingWrites,'INDEPENDENT_MEETING_PIN_MISSING');
  const pin=snap.data();check(pin.schema==='atasst-meeting-appointment-pin-lab-v1'&&pin.day===day&&pin.meetingId==='meeting-'+day,'INDEPENDENT_MEETING_PIN_INVALID');
  const replay=await reconstructTypedAppointmentAtPin({reader,typedReader,pin});guard(g);
  const again=await sdk.getDocFromServer(sdk.doc(db,'attendanceAppointmentPinsLab',day));guard(g);check(again.exists()&&!again.metadata.fromCache&&!again.metadata.hasPendingWrites&&eq(again.data(),pin),'INDEPENDENT_MEETING_PIN_CHANGED');
  return {pin,appointments:replay.candidate.appointments.filter(a=>a.date===day),people:replay.candidate.people,verified:true,labOnly:true};
 }
 async function reassignAppointments(args){const g=session?.();guard(g);const result=await typedReader.reassignBatch(args);guard(g);return result;}
 return Object.freeze({month,load:()=>reader.load(),reassignAppointment,reassignAppointments,historical});
}
