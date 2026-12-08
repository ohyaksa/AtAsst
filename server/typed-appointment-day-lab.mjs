// Trusted preparation of bounded, typed ordinary appointment days. No source promotion.
import {createReferenceExcelLab} from './reference-excel-lab.mjs';
import {requireCurrentSession} from './account-session.mjs';
import {isLegacyPublicTalkAssignment} from '../atasst-final-excel-candidate.mjs';
import {isDeepStrictEqual} from 'node:util';
import {reconstructTypedAppointmentDay} from '../atasst-typed-appointment-replay-candidate.mjs';
import {appointmentDayKey,appointmentClaim} from '../atasst-typed-appointment-candidate.mjs';
const project='demo-atasst-draft-010',check=(x,c)=>{if(!x)throw Error(c)},id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
export async function prepareTypedAppointmentDayLab({db,auth,projectId,token,day,expectedSourceSha,expectedSourceRevision,confirmed=false,enabled=false,expectedFence=null,allowExisting=false}){
 check(enabled===true&&confirmed===true&&projectId===project&&db?.projectId===project&&auth?.app?.options?.projectId===project&&process.env.ATASST_DRAFT_CONFIRM===project&&process.env.FIRESTORE_EMULATOR_HOST==='127.0.0.1:8080'&&process.env.FIREBASE_AUTH_EMULATOR_HOST==='127.0.0.1:9099','TYPED_PREPARE_LAB_ONLY');
 const key=appointmentDayKey(expectedSourceSha,day),actor=await auth.verifyIdToken(token,true);check(id(actor.uid)&&actor.firebase?.sign_in_provider==='google.com','TYPED_MASTER_REQUIRED');
 const current=await createReferenceExcelLab({db,auth}).load({token});check(current.sourceState.sha256===expectedSourceSha&&current.sourceState.revision===expectedSourceRevision,'TYPED_SOURCE_STALE');
 const source=current.source,dates=source.meeting_dates.filter(d=>d.date===day),rows=source.appointments.filter(a=>a.date===day),rosterIds=source.people.map(p=>p.person_id);
 check(dates.length===1&&rows.length<=100&&rosterIds.length>=1&&rosterIds.length<=150&&new Set(rosterIds).size===rosterIds.length&&rosterIds.every(id),'TYPED_DAY_INVENTORY');
 const meetingType=dates[0].meeting_type,typed={},claims={},editableIds=[];
 for(const [i,row] of rows.entries()){
  const rowId='r'+i;check(rosterIds.includes(row.person_id)&&row.meeting_type===meetingType&&typeof row.assignment_text==='string'&&row.assignment_text.trim(),'TYPED_ROW_INVALID');
  const claim=await appointmentClaim(row.person_id,row.assignment_text);check(!Object.hasOwn(claims,claim),'TYPED_DUPLICATE_BASE');typed[rowId]=row;claims[claim]=rowId;
  if(!isLegacyPublicTalkAssignment(row.assignment_text))editableIds.push(rowId);
 }
 check(Buffer.byteLength(JSON.stringify({typed,claims,rosterIds}))<=200000,'TYPED_DAY_CAPACITY');
 const target=db.doc('typedAppointmentDaysLab/'+key);
 return db.runTransaction(async tx=>{
  const [head,epoch,gate,account,existing]=await tx.getAll(...['excelReferenceLab/current','sparkMembershipEpoch/current','sparkSourceActivity/current','userAccounts/'+actor.uid].map(p=>db.doc(p)),target);
  const h=head.data(),e=epoch.data(),g=gate.data(),a=account.data();
  check(a?.role==='MASTER_ADMIN'&&a.account_status==='ACTIVE'&&id(a.person_id),'TYPED_MASTER_REQUIRED');requireCurrentSession(a,actor.auth_time);
  const p=(await tx.get(db.doc('people/'+a.person_id))).data();check(p?.is_active===true&&p.user_account_uid===actor.uid,'TYPED_MASTER_REQUIRED');
  check(h?.sourceSha===expectedSourceSha&&h.sourceRevision===expectedSourceRevision,'TYPED_SOURCE_STALE');
  check(e?.schema==='spark-membership-epoch-v1'&&Number.isSafeInteger(e.version)&&e.version>=0&&g?.schema==='spark-source-activity-v1'&&g.active_meeting_id===null&&g.active_revision_id===null&&Number.isSafeInteger(g.version),'TYPED_ACTIVITY_OR_EPOCH');
  if(expectedFence!==null)check(e.version===expectedFence.membershipEpoch&&g.version===expectedFence.activityVersion,'TYPED_PREPARATION_FENCE_CHANGED');
  const people=await tx.getAll(...rosterIds.map(p=>db.doc('people/'+p)));
  check(people.every((d,i)=>d.exists&&d.data().person_id===rosterIds[i]&&d.data().is_active===true&&d.data().display_name===source.people[i].display_name),'TYPED_CANONICAL_ROSTER');
  const record={schema:'atasst-typed-appointment-day-lab-v1',day,meetingType,sourceSha:expectedSourceSha,sourceRevision:expectedSourceRevision,membershipEpoch:e.version,rosterIds,editableIds,rows:typed,claims,revision:0,lastOperationId:null,appliedRevision:0};
  if(existing.exists){
   check(allowExisting===true,'TYPED_TARGET_EXISTS');
   const d=existing.data(),fixed=['schema','day','meetingType','sourceSha','sourceRevision','membershipEpoch','rosterIds','editableIds'];
   check(fixed.every(k=>isDeepStrictEqual(d[k],record[k]))&&Number.isSafeInteger(d.revision)&&d.revision>=0&&d.revision<=300,'TYPED_EXISTING_BINDING_CHANGED');
   const replay=await reconstructTypedAppointmentDay({reader:{load:async()=>current},typedReader:{inspect:async()=>d,readEvent:async({operationId})=>(await tx.get(target.collection('events').doc(operationId))).data()},day,sourceSha:expectedSourceSha,expectedRevision:d.revision,maxEvents:300});
   check(replay.verified===true,'TYPED_EXISTING_INVALID');
   return {key,record:d,alreadyPrepared:true,activationAllowed:false};
  }
  tx.create(target,record);return {key,record,alreadyPrepared:false,activationAllowed:false};
 });
}
