// One-shot trusted preparation candidate. No production endpoint, no timer,
// no credential loading, no official meeting activation. Emulator only.
import {createProjectedHorizonLab} from './projected-horizon-lab.mjs';
import {createHash} from 'node:crypto';
import {requireCurrentSession} from './account-session.mjs';
const project='demo-atasst-draft-010',check=(ok,c)=>{if(!ok)throw Error(c)};
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(v);
export function createOnDemandPhonePublisherLab({db,types,auth,projectId,enabled=false}){
 const guard=()=>check(enabled===true&&projectId===project&&db?.projectId===project&&auth?.app?.options?.projectId===project&&process.env.ATASST_DRAFT_CONFIRM===project&&process.env.FIRESTORE_EMULATOR_HOST==='127.0.0.1:8080'&&process.env.FIREBASE_AUTH_EMULATOR_HOST==='127.0.0.1:9099','PHONE_PUBLISHER_DEMO_ONLY');
 const horizon=createProjectedHorizonLab({db,types,auth,projectId,enabled});
 async function actor(token){
  guard();const claims=await auth.verifyIdToken(token,true);check(id(claims.uid)&&claims.firebase?.sign_in_provider==='google.com','PHONE_PUBLISHER_ACTOR');
  return db.runTransaction(async tx=>{
   const [a,c,u]=await tx.getAll(...['phonePreparationAuthority/current','phonePreparationState/bootstrap','userAccounts/'+claims.uid].map(p=>db.doc(p)));
   const authority=a.data(),cursor=c.data(),account=u.data();
   check(authority?.actorUid===claims.uid&&cursor?.job===authority.job&&cursor.ready===true&&cursor.next===authority.count&&account?.role==='MASTER_ADMIN'&&account.account_status==='ACTIVE'&&id(account.person_id),'PHONE_PUBLISHER_ACTOR');
   requireCurrentSession(account,claims.auth_time);
   const p=(await tx.get(db.doc('people/'+account.person_id))).data();check(p?.is_active===true&&p.user_account_uid===claims.uid,'PHONE_PUBLISHER_ACTOR');
   return claims.uid;
  },{readOnly:true});
 }
 async function preview({token,from,to,expectedSourceSha,expectedSourceRevision}){
  const uid=await actor(token);
  const {plan}=await horizon.preview({token,from,to,expectedSourceSha,expectedSourceRevision,includeIndependentAppointments:true,pendingOnly:true});
  check(plan.actor===uid,'PHONE_PUBLISHER_ACTOR');
  return {schema:'atasst-phone-publisher-review-v1',plan,digest:hash(plan),activationAllowed:false};
 }
 async function publish({token,review,expectedDigest,confirmed=false,startIndex=0,count=8}){
  const uid=await actor(token),plan=review?.plan;
  check(confirmed===true&&review?.schema==='atasst-phone-publisher-review-v1'&&plan?.actor===uid&&plan.includeIndependentAppointments===true&&plan.pendingOnly===true&&review.digest===expectedDigest&&hash(plan)===expectedDigest&&Number.isSafeInteger(startIndex)&&startIndex>=0&&startIndex<plan.days.length&&Number.isSafeInteger(count)&&count>=1&&count<=8,'PHONE_PUBLISH_CONFIRMATION');
  const current=await preview({token,from:plan.from,to:plan.to,expectedSourceSha:plan.sourceSha,expectedSourceRevision:plan.sourceRevision});
  check(current.digest===expectedDigest,'PHONE_PUBLISH_PLAN_STALE');
  const completed=[];
  for(let i=startIndex;i<Math.min(startIndex+count,plan.days.length);i++){
   const day=plan.days[i].day;
   try{
    await actor(token);
    const result=await horizon.prepare({token,plan,expectedDigest,startIndex:i,count:1,confirmed:true,phoneEnvelopeOnly:true});
    const receipt=result.completed[0];
    await db.runTransaction(async tx=>{
     const [e,p,m,b]=await tx.getAll(...['phonePreparationDays/'+day,'attendanceProjectedDays/'+day,'attendanceMeetingDays/'+day,'attendanceProjectedBatches/'+receipt.projectionSha].map(path=>db.doc(path)));
     check(e.data()?.binding.receiptId===receipt.receiptId&&b.data()?.sha256===receipt.projectionSha&&!m.exists&&(!p.exists||p.data()?.preparedOnly===true),'PHONE_PUBLISH_READBACK');
    },{readOnly:true});
    completed.push({day,receiptId:receipt.receiptId,projectionSha:receipt.projectionSha,appointmentRevision:receipt.appointmentRevision});
   }catch{return {state:'STOPPED_UNCONFIRMED',nextIndex:i,completed,totalDays:plan.days.length,activationAllowed:false,requiresIndependentReview:true};}
  }
  const nextIndex=startIndex+completed.length;
  return {state:nextIndex===plan.days.length?'COMPLETE':'PARTIAL',nextIndex,completed,totalDays:plan.days.length,activationAllowed:false,requiresIndependentReview:true};
 }
 return Object.freeze({preview,publish});
}
