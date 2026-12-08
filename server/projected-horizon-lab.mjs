// Bounded multi-date preparation rehearsal. Trusted emulator only, never an
// operational background service. No meeting is created by these operations.
import {createHash} from 'node:crypto';
import {createReferenceExcelLab} from './reference-excel-lab.mjs';
import {prepareTypedAppointmentDayLab} from './typed-appointment-day-lab.mjs';
import {stageAttendanceSourceProjectionLab} from './attendance-source-projection-lab.mjs';
import {publishProjectedDayLab} from './projected-meeting-provision-lab.mjs';
import {requireCurrentSession} from './account-session.mjs';
const project='demo-atasst-draft-010',check=(x,c)=>{if(!x)throw Error(c)};
const date=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const rev=x=>Number.isSafeInteger(x)&&x>=0;
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
export function createProjectedHorizonLab({db,types,auth,projectId,enabled=false}){
 const guard=()=>check(enabled===true&&db?.projectId===project&&projectId===project&&auth?.app?.options?.projectId===project&&process.env.ATASST_DRAFT_CONFIRM===project&&process.env.FIRESTORE_EMULATOR_HOST==='127.0.0.1:8080'&&process.env.FIREBASE_AUTH_EMULATOR_HOST==='127.0.0.1:9099','HORIZON_LAB_ONLY');
 async function preview({token,from,to,expectedSourceSha,expectedSourceRevision,includeIndependentAppointments=false,pendingOnly=false}){
  guard();check(typeof includeIndependentAppointments==='boolean','HORIZON_INDEPENDENT_SCOPE');const today=new Date(Date.now()+9*3600000).toISOString().slice(0,10);
  check(date(from)&&date(to)&&today<=from&&from<=to&&Date.parse(to)-Date.parse(from)<=124*86400000&&sha(expectedSourceSha)&&rev(expectedSourceRevision)&&expectedSourceRevision>0,'HORIZON_RANGE');
  const claims=await auth.verifyIdToken(token,true);check(id(claims.uid)&&claims.firebase?.sign_in_provider==='google.com','HORIZON_MASTER');
  const current=await createReferenceExcelLab({db,auth}).load({token});
  check(current.sourceState.sha256===expectedSourceSha&&current.sourceState.revision===expectedSourceRevision,'HORIZON_SOURCE_STALE');
  return db.runTransaction(async tx=>{
   const [head,legacy,epoch,gate,account]=await tx.getAll(...['excelReferenceLab/current','sourceImportState/current','sparkMembershipEpoch/current','sparkSourceActivity/current','userAccounts/'+claims.uid].map(p=>db.doc(p)));
   const h=head.data(),p=legacy.data(),e=epoch.data(),g=gate.data(),a=account.data();
   check(a?.role==='MASTER_ADMIN'&&a.account_status==='ACTIVE'&&id(a.person_id),'HORIZON_MASTER');requireCurrentSession(a,claims.auth_time);
   const person=(await tx.get(db.doc('people/'+a.person_id))).data();check(person?.is_active===true&&person.user_account_uid===claims.uid,'HORIZON_MASTER');
   check(h?.sourceSha===expectedSourceSha&&h.sourceRevision===expectedSourceRevision,'HORIZON_SOURCE_STALE');
   check(sha(p?.sha256)&&rev(p.revision)&&p.revision>0&&e?.schema==='spark-membership-epoch-v1'&&rev(e.version)&&g?.schema==='spark-source-activity-v1'&&rev(g.version)&&g.active_meeting_id===null&&g.active_revision_id===null,'HORIZON_CONTROL');
   const days=current.source.meeting_dates.filter(d=>d.date>=from&&d.date<=to).map(d=>({day:d.date,meetingType:d.meeting_type})).sort((a,b)=>a.day.localeCompare(b.day));
   check(days.length>=1&&days.length<=62&&new Set(days.map(d=>d.day)).size===days.length&&days.every(d=>date(d.day)&&typeof d.meetingType==='string'&&d.meetingType.trim()),'HORIZON_SCHEDULE');
   const states=await tx.getAll(...days.map(d=>db.doc('attendanceMeetingDays/'+d.day)));
   check(pendingOnly===true||states.every(s=>!s.exists),'HORIZON_EXISTING_MEETING');
   const plan={schema:'atasst-projected-horizon-lab-v1',actor:claims.uid,from,to,includeIndependentAppointments,sourceSha:expectedSourceSha,sourceRevision:expectedSourceRevision,fence:{legacySourceSha:p.sha256,legacySourceRevision:p.revision,membershipEpoch:e.version,activityVersion:g.version},...(pendingOnly?{pendingOnly:true}:{}),days:days.filter((d,i)=>!states[i].exists)};
   return {plan,digest:digest(plan),activationAllowed:false};
  },{readOnly:true});
 }
 async function prepare({token,plan,expectedDigest,startIndex=0,count=8,confirmed=false,phoneEnvelopeOnly=false}){
  guard();check(confirmed===true&&plan?.schema==='atasst-projected-horizon-lab-v1'&&sha(expectedDigest)&&digest(plan)===expectedDigest&&rev(startIndex)&&Number.isSafeInteger(count)&&count>=1&&count<=8,'HORIZON_CONFIRMATION');
  check(!phoneEnvelopeOnly||plan.includeIndependentAppointments===true,'PHONE_INDEPENDENT_DAY_REQUIRED');
  const verified=await preview({token,from:plan.from,to:plan.to,expectedSourceSha:plan.sourceSha,expectedSourceRevision:plan.sourceRevision,includeIndependentAppointments:plan.includeIndependentAppointments,pendingOnly:plan.pendingOnly===true});
  check(verified.digest===expectedDigest&&startIndex<plan.days.length,'HORIZON_PLAN_STALE');
  const completed=[];let nextIndex=startIndex;
  try{
   for(const d of plan.days.slice(startIndex,startIndex+count)){
    const q={db,types,auth,projectId,token,expectedSourceSha:plan.sourceSha,expectedSourceRevision:plan.sourceRevision,expectedFence:plan.fence,meetingDate:d.day,meetingType:d.meetingType,confirmed:true,enabled:true};
    const typed=plan.includeIndependentAppointments?await prepareTypedAppointmentDayLab({...q,day:d.day,allowExisting:true}):null;
    const staged=await stageAttendanceSourceProjectionLab(q),prepared=await publishProjectedDayLab({...q,phoneEnvelopeOnly,receiptId:staged.receiptId,independentAppointmentsRequired:plan.includeIndependentAppointments===true});
    check(prepared.preparedOnly===true&&prepared.receiptId===staged.receiptId,'HORIZON_READBACK');
    completed.push({day:d.day,receiptId:prepared.receiptId,projectionSha:prepared.projectionSha,...(typed?{appointmentRevision:typed.record.revision,independentRequired:true}:{})});nextIndex++;
   }
  }catch(e){throw Object.assign(Error('HORIZON_PARTIAL_STOP'),{cause:e,nextIndex,completed});}
  return {nextIndex,completed,totalDays:plan.days.length,requestedRangeComplete:nextIndex===Math.min(startIndex+count,plan.days.length),activationAllowed:false};
 }
 return Object.freeze({preview,prepare});
}
