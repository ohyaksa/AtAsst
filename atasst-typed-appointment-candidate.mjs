// Isolated typed day appointment reassignment. No switch of authoritative source.
const check=(x,c)=>{if(!x)throw Error(c)},id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x),sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const date=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
export const appointmentDayKey=(sourceSha,day)=>{check(sha(sourceSha)&&date(day),'TYPED_DAY_KEY');return sourceSha+'_'+day};
export async function appointmentClaim(person,text){check(id(person)&&typeof text==='string'&&text.trim(),'TYPED_CLAIM');return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(person+'\n'+text))),b=>b.toString(16).padStart(2,'0')).join('').toUpperCase();}
const stable=x=>Array.isArray(x)?x.map(stable):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
const eq=(a,b)=>JSON.stringify(stable(a))===JSON.stringify(stable(b));
export function createTypedAppointmentCandidate({db,sdk,session,enabled=false}={}){
 const guard=g=>check(enabled===true&&id(g?.uid)&&g.same(),'TYPED_NOT_AUTHORIZED');
 const ref=(...p)=>sdk.doc(db,...p),head=ref('excelReferenceLab','current'),epoch=ref('sparkMembershipEpoch','current'),gate=ref('sparkSourceActivity','current');
 const read=s=>{check(s.metadata?.fromCache===false&&!s.metadata.hasPendingWrites,'TYPED_UNVERIFIED');return s.exists()?s.data():null;};
 function binding(d,h,e){check(d?.schema==='atasst-typed-appointment-day-lab-v1'&&d.sourceSha===h?.sourceSha&&d.sourceRevision===h.sourceRevision&&e?.schema==='spark-membership-epoch-v1'&&d.membershipEpoch===e.version,'TYPED_SOURCE_STALE');}
 async function inspectOptional({day,sourceSha}){const g=session?.();guard(g);const [d,h,e]=await Promise.all([ref('typedAppointmentDaysLab',appointmentDayKey(sourceSha,day)),head,epoch].map(async p=>read(await sdk.getDocFromServer(p))));guard(g);check(h?.sourceSha===sourceSha&&e?.schema==='spark-membership-epoch-v1','TYPED_SOURCE_STALE');if(d===null)return null;binding(d,h,e);return d;}
 async function inspect(key){const d=await inspectOptional(key);check(d,'TYPED_DAY_MISSING');return d;}
 async function readHistoricalDay({day,sourceSha}){const g=session?.();guard(g);const d=read(await sdk.getDocFromServer(ref('typedAppointmentDaysLab',appointmentDayKey(sourceSha,day))));guard(g);check(d?.schema==='atasst-typed-appointment-day-lab-v1'&&d.day===day&&d.sourceSha===sourceSha,'TYPED_HISTORY_MISSING');return d;}
 async function readEvent({day,sourceSha,operationId}){const g=session?.();guard(g);check(id(operationId),'TYPED_EVENT_ID');const e=read(await sdk.getDocFromServer(ref('typedAppointmentDaysLab',appointmentDayKey(sourceSha,day),'events',operationId)));guard(g);check(e?.operationId===operationId&&e.sourceSha===sourceSha,'TYPED_EVENT_MISSING');return e;}
 // Bounded atomic multi-day reassignment: exactly one ordinary row per
 // day, at most two days. Keep the existing per-day Rules and event contract.
 async function reassignBatch({edits,confirmed=false}){
  const g=session?.();guard(g);
  check(confirmed===true&&Array.isArray(edits)&&edits.length>=1&&edits.length<=2&&new Set(edits.map(x=>x.day)).size===edits.length&&new Set(edits.map(x=>x.operationId)).size===edits.length&&new Set(edits.map(x=>x.sourceSha)).size===1,'TYPED_BATCH_SCOPE');
  const entries=edits.map(x=>{
   const {day,sourceSha,rowId,expectedRevision,expectedPersonId,personId,operationId}=x;
   check(/^r[0-9]{1,3}$/.test(rowId)&&Number.isSafeInteger(expectedRevision)&&expectedRevision>=0&&expectedRevision<300&&[expectedPersonId,personId,operationId].every(id)&&expectedPersonId!==personId,'TYPED_REASSIGN_INVALID');
   const key=appointmentDayKey(sourceSha,day);
   return {x,p:ref('typedAppointmentDaysLab',key),ev:ref('typedAppointmentDaysLab',key,'events',operationId)};
  });
  let results;
  await sdk.runTransaction(db,async tx=>{
   const [h,e,a,...snapshots]=await Promise.all([head,epoch,gate,...entries.flatMap(z=>[z.p,z.ev])].map(z=>tx.get(z)));guard(g);
   const activity=a.data();check(activity?.schema==='spark-source-activity-v1'&&activity.active_meeting_id===null&&activity.active_revision_id===null&&Number.isSafeInteger(activity.version),'TYPED_ATTENDANCE_ACTIVE');
   const staged=[];
   for(const [i,{x,p,ev}] of entries.entries()){
    const {rowId,sourceSha,expectedRevision,expectedPersonId,personId,operationId}=x,d=snapshots[i*2].data(),prior=snapshots[i*2+1];
    binding(d,h.data(),e.data());check(!prior.exists()&&d.revision===expectedRevision,'TYPED_STALE_OR_REPLAY');
    const row=d.rows[rowId];check(d.editableIds.includes(rowId)&&row?.person_id===expectedPersonId&&d.rosterIds.includes(personId),'TYPED_ROW_INVALID');
    const oldClaim=await appointmentClaim(expectedPersonId,row.assignment_text),newClaim=await appointmentClaim(personId,row.assignment_text);
    check(d.claims[oldClaim]===rowId&&!Object.hasOwn(d.claims,newClaim),'TYPED_DUPLICATE');
    const claims={...d.claims,[newClaim]:rowId};delete claims[oldClaim];
    const event={schema:'atasst-typed-appointment-event-lab-v1',operationId,actor:g.uid,rowId,sourceSha,revision:expectedRevision+1,previousOperationId:d.lastOperationId,beforePersonId:expectedPersonId,afterPersonId:personId,activityVersion:activity.version,createdAt:sdk.serverTimestamp()};
    const result={rows:{...d.rows,[rowId]:{...row,person_id:personId}},claims,revision:expectedRevision+1,lastOperationId:operationId};
    staged.push({p,ev,event,result});
   }
   guard(g);for(const z of staged){tx.update(z.p,z.result);tx.set(z.ev,z.event);}results=staged.map(z=>z.result);
  });
  try{
   const snapshots=await Promise.all(entries.flatMap(z=>[z.p,z.ev]).map(async z=>read(await sdk.getDocFromServer(z))));guard(g);
   for(const [i,{x}] of entries.entries()){const d=snapshots[i*2],event=snapshots[i*2+1],result=results[i];check(Object.entries(result).every(([k,v])=>eq(d?.[k],v))&&event?.actor===g.uid&&event.operationId===x.operationId&&event.rowId===x.rowId&&event.beforePersonId===x.expectedPersonId&&event.afterPersonId===x.personId&&event.revision===result.revision,'TYPED_COMMIT_UNKNOWN');}
  }catch{throw Error('TYPED_COMMIT_UNKNOWN');}
  return {state:'TYPED_BATCH_SAVED',authoritative:false,results:entries.map(({x},i)=>({day:x.day,revision:results[i].revision,operationId:x.operationId,state:'TYPED_CANDIDATE_SAVED',authoritative:false}))};
 }
 async function reassign(args){const {day,...originalContract}=(await reassignBatch({edits:[args],confirmed:args.confirmed})).results[0];return originalContract;}
 return Object.freeze({inspect,inspectOptional,reassign,reassignBatch,readEvent,readHistoricalDay});
}
