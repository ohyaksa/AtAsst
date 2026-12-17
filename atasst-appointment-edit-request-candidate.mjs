// Direct smartphone staging, not an authoritative appointment save.
// A trusted apply operation must verify the exact current source and row.
const check=(x,c)=>{if(!x)throw Error(c)};
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,90}$/.test(x);
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const stable=x=>Array.isArray(x)?x.map(stable):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
export async function appointmentRowDigest(row){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(stable(row))))),b=>b.toString(16).padStart(2,'0')).join('');}
export function createAppointmentEditRequestCandidate({db,sdk,session,enabled=false}={}){
 const ref=(...p)=>sdk.doc(db,...p),guard=g=>check(enabled===true&&g?.uid&&g.same(),'EDIT_REQUEST_NOT_AUTHORIZED');
 const read=s=>{check(s.metadata?.fromCache===false&&!s.metadata.hasPendingWrites,'EDIT_REQUEST_UNVERIFIED');return s.exists()?s.data():null};
 async function submit({period,index,sourceSha,sourceRevision,before,personId,assignment,reason,operationId,confirmed=false}){
  const g=session?.();guard(g);
  check(confirmed===true&&id(operationId)&&id(personId)&&sha(sourceSha)&&Number.isSafeInteger(sourceRevision)&&sourceRevision>0&&/^\d{4}-(0[1-9]|1[0-2])$/.test(period)&&Number.isSafeInteger(index)&&index>=0&&index<=100000&&before?.date?.startsWith(period+'-')&&typeof assignment==='string'&&assignment.trim()&&assignment.trim().length<=2000&&typeof reason==='string'&&reason.trim()&&reason.trim().length<=300,'EDIT_REQUEST_INVALID');
  const beforeDigest=await appointmentRowDigest(before);guard(g);
  const q={schema:'atasst-appointment-edit-request-v1',operationId,actor:g.uid,period,index,sourceSha,sourceRevision,beforeDigest,personId,assignment:assignment.trim(),reason:reason.trim()};
  const target=ref('appointmentEditRequestsLab',operationId);
  await sdk.runTransaction(db,async tx=>{
   const [head,gate,existing]=await Promise.all([ref('excelReferenceLab','current'),ref('sparkSourceActivity','current'),target].map(z=>tx.get(z)));
   guard(g);const h=head.data(),a=gate.data();
   check(h?.sourceSha===sourceSha&&h.sourceRevision===sourceRevision,'EDIT_REQUEST_SOURCE_STALE');
   check(a?.schema==='spark-source-activity-v1'&&a.active_meeting_id===null&&a.active_revision_id===null,'EDIT_REQUEST_ATTENDANCE_ACTIVE');
   check(!existing.exists(),'EDIT_REQUEST_ALREADY_EXISTS');
   tx.set(target,{...q,activityVersion:a.version,createdAt:sdk.serverTimestamp()});
  });
  try{const actual=read(await sdk.getDocFromServer(target));guard(g);check(actual&&Object.entries(q).every(([k,v])=>actual[k]===v)&&Number.isSafeInteger(actual.activityVersion)&&typeof actual.createdAt?.toMillis==='function','EDIT_REQUEST_UNKNOWN');}
  catch{throw Error('EDIT_REQUEST_UNKNOWN');}
  return {operationId,state:'STAGED_ONLY',applied:false};
 }
 return Object.freeze({submit});
}
