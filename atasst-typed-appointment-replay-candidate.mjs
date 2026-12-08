// Reconstruct typed candidate changes from verified immutable original and
// append-only event chain. Never publish, promote or substitute a live source.
import {appointmentClaim} from './atasst-typed-appointment-candidate.mjs';
import {isLegacyPublicTalkAssignment} from './atasst-final-excel-candidate.mjs';
const check=(x,c)=>{if(!x)throw Error(c)},id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
const stable=x=>Array.isArray(x)?x.map(stable):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
const eq=(a,b)=>JSON.stringify(stable(a))===JSON.stringify(stable(b));
export async function reconstructTypedAppointmentDay({reader,typedReader,day,sourceSha,expectedRevision,maxEvents=100}){
 check(Number.isSafeInteger(maxEvents)&&maxEvents>=1&&maxEvents<=300&&Number.isSafeInteger(expectedRevision)&&expectedRevision>=0&&expectedRevision<=maxEvents,'TYPED_REPLAY_LIMIT');
 const key={day,sourceSha},sourceState=(await reader.load()).sourceState,d=await typedReader.inspect(key);
 check(sourceState.sha256===sourceSha&&sourceState.revision===d.sourceRevision&&d.day===day&&d.revision===expectedRevision,'TYPED_REPLAY_STALE');
 const source=sourceState.data,dates=source.meeting_dates.filter(x=>x.date===day),rosterIds=source.people.map(p=>p.person_id),rows={},claims={},editableIds=[];
 check(dates.length===1&&dates[0].meeting_type===d.meetingType&&eq(rosterIds,d.rosterIds),'TYPED_REPLAY_BINDING');
 for(const [i,row] of source.appointments.filter(x=>x.date===day).entries()){
  const k='r'+i,c=await appointmentClaim(row.person_id,row.assignment_text);check(!Object.hasOwn(claims,c),'TYPED_REPLAY_DUPLICATE');
  rows[k]=structuredClone(row);claims[c]=k;if(!isLegacyPublicTalkAssignment(row.assignment_text))editableIds.push(k);
 }
 check(eq(editableIds,d.editableIds),'TYPED_REPLAY_EDITABLE');
 const events=[],seen=new Set();let cursor=d.lastOperationId;
 for(let n=expectedRevision;n>=1;n--){
  check(id(cursor)&&!seen.has(cursor),'TYPED_REPLAY_CHAIN');seen.add(cursor);
  const e=await typedReader.readEvent({...key,operationId:cursor});
  check(e.schema==='atasst-typed-appointment-event-lab-v1'&&e.operationId===cursor&&e.sourceSha===sourceSha&&e.revision===n&&id(e.actor)&&id(e.beforePersonId)&&id(e.afterPersonId)&&Number.isSafeInteger(e.activityVersion)&&e.activityVersion>=0&&typeof e.createdAt?.toMillis==='function','TYPED_REPLAY_EVENT');
  events.push(e);cursor=e.previousOperationId;
 }
 check(cursor===null,'TYPED_REPLAY_ROOT');
 let activityVersion=-1;
 for(const e of events.reverse()){
  const k=e.rowId,row=rows[k];check(e.activityVersion>=activityVersion&&editableIds.includes(k)&&row.person_id===e.beforePersonId&&e.beforePersonId!==e.afterPersonId&&rosterIds.includes(e.afterPersonId),'TYPED_REPLAY_TRANSITION');activityVersion=e.activityVersion;
  const old=await appointmentClaim(row.person_id,row.assignment_text),next=await appointmentClaim(e.afterPersonId,row.assignment_text);
  check(claims[old]===k&&!Object.hasOwn(claims,next),'TYPED_REPLAY_DUPLICATE');delete claims[old];claims[next]=k;row.person_id=e.afterPersonId;
 }
 check(eq(rows,d.rows)&&eq(claims,d.claims),'TYPED_REPLAY_MISMATCH');
 const again=await typedReader.inspect(key);check(eq(again,d),'TYPED_REPLAY_CHANGED');
 // Preserve original order and every extension field. This result is a
 // candidate preview only; a separate approved promotion must publish it.
 let i=0;const candidate=structuredClone(source);candidate.appointments=candidate.appointments.map(row=>row.date===day?rows['r'+i++]:row);
 check(i===Object.keys(rows).length,'TYPED_REPLAY_COUNT');
 return {candidate,sourceSha,sourceRevision:d.sourceRevision,day,revision:expectedRevision,events:events.map(e=>e.operationId),verified:true,authoritative:false};
}
