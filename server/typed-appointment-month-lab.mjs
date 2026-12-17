// Trusted initial monthly preparation only; resumable, never an operational server.
import {createHash} from 'node:crypto';
import {createReferenceExcelLab} from './reference-excel-lab.mjs';
import {prepareTypedAppointmentDayLab} from './typed-appointment-day-lab.mjs';
import {requireCurrentSession} from './account-session.mjs';
const project='demo-atasst-draft-010',check=(v,c)=>{if(!v)throw Error(c)},sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x),id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
const periodOK=x=>typeof x==='string'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(x);
const dateOK=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
export function createTypedAppointmentMonthLab({db,auth,projectId,enabled=false}){
 const guard=()=>check(enabled===true&&db?.projectId===project&&projectId===project&&auth?.app?.options?.projectId===project&&process.env.ATASST_DRAFT_CONFIRM===project&&process.env.FIRESTORE_EMULATOR_HOST==='127.0.0.1:8080'&&process.env.FIREBASE_AUTH_EMULATOR_HOST==='127.0.0.1:9099','TYPED_MONTH_LAB_ONLY');
 async function preview({token,period,expectedSourceSha,expectedSourceRevision}){
  guard();check(periodOK(period)&&sha(expectedSourceSha)&&Number.isSafeInteger(expectedSourceRevision)&&expectedSourceRevision>0,'TYPED_MONTH_INPUT');
  const actor=await auth.verifyIdToken(token,true);check(id(actor.uid)&&actor.firebase?.sign_in_provider==='google.com','TYPED_MONTH_MASTER');
  const current=await createReferenceExcelLab({db,auth}).load({token});
  check(current.sourceState.sha256===expectedSourceSha&&current.sourceState.revision===expectedSourceRevision,'TYPED_MONTH_STALE');
  return db.runTransaction(async tx=>{
   const [head,epoch,activity,account]=await tx.getAll(...['excelReferenceLab/current','sparkMembershipEpoch/current','sparkSourceActivity/current','userAccounts/'+actor.uid].map(p=>db.doc(p)));
   const h=head.data(),e=epoch.data(),g=activity.data(),a=account.data();
   check(a?.role==='MASTER_ADMIN'&&a.account_status==='ACTIVE'&&id(a.person_id),'TYPED_MONTH_MASTER');requireCurrentSession(a,actor.auth_time);
   const p=(await tx.get(db.doc('people/'+a.person_id))).data();check(p?.is_active===true&&p.user_account_uid===actor.uid,'TYPED_MONTH_MASTER');
   check(h?.sourceSha===expectedSourceSha&&h.sourceRevision===expectedSourceRevision,'TYPED_MONTH_STALE');
   check(e?.schema==='spark-membership-epoch-v1'&&Number.isSafeInteger(e.version)&&e.version>=0&&g?.schema==='spark-source-activity-v1'&&Number.isSafeInteger(g.version)&&g.version>=0&&g.active_meeting_id===null&&g.active_revision_id===null,'TYPED_MONTH_ACTIVITY');
   const days=current.source.meeting_dates.filter(d=>d.date.startsWith(period+'-')).map(d=>({day:d.date,meetingType:d.meeting_type})).sort((a,b)=>a.day.localeCompare(b.day));
   check(days.length>0&&days.length<=31&&new Set(days.map(d=>d.day)).size===days.length&&days.every(d=>dateOK(d.day)&&typeof d.meetingType==='string'&&d.meetingType.trim()),'TYPED_MONTH_SCHEDULE');
   const plan={schema:'atasst-typed-month-plan-lab-v1',actor:actor.uid,period,sourceSha:expectedSourceSha,sourceRevision:expectedSourceRevision,fence:{membershipEpoch:e.version,activityVersion:g.version},days};
   return {plan,digest:digest(plan),activationAllowed:false};
  },{readOnly:true});
 }
 async function prepare({token,plan,expectedDigest,startIndex=0,count=8,confirmed=false}){
  guard();check(confirmed===true&&plan?.schema==='atasst-typed-month-plan-lab-v1'&&sha(expectedDigest)&&digest(plan)===expectedDigest&&Number.isSafeInteger(startIndex)&&startIndex>=0&&Number.isSafeInteger(count)&&count>=1&&count<=8,'TYPED_MONTH_CONFIRMATION');
  const current=await preview({token,period:plan.period,expectedSourceSha:plan.sourceSha,expectedSourceRevision:plan.sourceRevision});
  check(current.digest===expectedDigest&&startIndex<plan.days.length,'TYPED_MONTH_PLAN_STALE');
  const completed=[];let nextIndex=startIndex;
  try{
   for(const d of plan.days.slice(startIndex,startIndex+count)){
    const out=await prepareTypedAppointmentDayLab({db,auth,projectId,token,day:d.day,expectedSourceSha:plan.sourceSha,expectedSourceRevision:plan.sourceRevision,expectedFence:plan.fence,confirmed:true,enabled:true,allowExisting:true});
    check(out.record.meetingType===d.meetingType,'TYPED_MONTH_TYPE_CHANGED');completed.push({day:d.day,key:out.key,revision:out.record.revision,alreadyPrepared:out.alreadyPrepared});nextIndex++;
   }
  }catch(e){throw Object.assign(Error('TYPED_MONTH_PARTIAL_STOP'),{cause:e,nextIndex,completed});}
  return {nextIndex,completed,totalDays:plan.days.length,activationAllowed:false};
 }
 return Object.freeze({preview,prepare});
}
