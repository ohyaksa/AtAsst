// Direct phone publication of a reviewed candidate into the existing protected
// pending-day storage. No official meeting, review approval, or activation.
import {buildPhoneDayCandidate,verifyPhoneDayProposal} from './attendance-phone-projection-review-candidate.mjs';
const check=(x,c)=>{if(!x)throw Error(c)};
const eq=(a,b)=>{if(a===b)return true;if(!a||!b||typeof a!=='object'||typeof b!=='object')return false;if(typeof a.isEqual==='function')return a.isEqual(b);return Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>Object.hasOwn(b,k)&&eq(a[k],b[k]));};
export function createRegisteredDayPublisher({db,sdk,session,canWrite=()=>true,enabled=false}={}){
 check(enabled===true&&db?.app?.options?.projectId==='demo-atasst-draft-010','REGISTERED_DAY_DEMO_ONLY');
 const ref=(...p)=>sdk.doc(db,...p),guard=g=>check(g?.uid&&g.same()&&canWrite(),'REGISTERED_DAY_SESSION');
 const data=s=>s.exists()?s.data():null;
 const read=async(g,r)=>{guard(g);const s=await sdk.getDocFromServer(r);guard(g);check(!s.metadata.fromCache&&!s.metadata.hasPendingWrites,'REGISTERED_DAY_SERVER_REQUIRED');return data(s);};
 async function preview(day){const g=session();guard(g);const p=await buildPhoneDayCandidate({db,sdk,day,uid:g.uid,stillCurrent:g.same,registeredSource:true});guard(g);return p;}
 async function publish(review,{confirmed=false}={}){
  const g=session();guard(g);check(confirmed===true&&review?.sourceMode==='MASTER_REGISTERED'&&review?.envelope?.preparedBy===g.uid&&review.verified===true,'REGISTERED_DAY_CONFIRMATION');
  const fresh=await preview(review.day);check(eq(fresh,review),'REGISTERED_DAY_REVIEW_CHANGED');
  const {batch,anchor,typed,envelope}=fresh,p=envelope.binding,paths=[ref('attendanceProjectedBatches',p.projectionSha),ref('sparkManifestVersions',p.manifestSha),ref('typedAppointmentDaysLab',p.fullSourceSha+'_'+p.day),ref('phonePreparationDays',p.day)],values=[{...batch,preparedDay:p.day},anchor,typed,envelope];
  const baselines=[ref('sourceImportState','current'),ref('publicTalkState','current'),ref('sparkMembershipEpoch','current'),ref('sparkSourceActivity','current'),ref('phonePreparationState','bootstrap'),ref('attendanceMeetingDays',p.day),ref('excelReferenceLab','current')];
  const ticket=ref('registeredDayPending',p.day),ticketValue={...envelope,schema:'atasst-registered-day-pending-v1'};
  async function step(dst,value,full=false){await sdk.runTransaction(db,async tx=>{
   guard(g);const old=data(await tx.get(dst));
   if(full){const [s,t,e,a,c,meeting,physical]=await Promise.all(baselines.map(r=>tx.get(r))).then(v=>v.map(data));
   check(s?.sha256===p.fullSourceSha&&s.revision===p.fullSourceRevision&&t?.sha256===envelope.talkSha&&t.revision===envelope.talkRevision&&t.source_sha256===s.sha256&&t.source_revision===s.revision&&e?.version===p.membershipEpoch&&a?.version===p.activityVersion&&a.active_meeting_id===null&&a.active_revision_id===null&&c?.ready===true&&!meeting&&!physical,'REGISTERED_DAY_STALE');}
   check(old===null||eq(old,value),'REGISTERED_DAY_EXISTING_CONFLICT');
   if(old===null){guard(g);tx.set(dst,value);}
  });check(eq(await read(g,dst),value),'REGISTERED_DAY_STEP_READBACK');}
  await step(ticket,ticketValue,true);
  for(let i=0;i<3;i++)await step(paths[i],values[i]);
  await step(paths[3],values[3],true);
  const after=await Promise.all(paths.map(r=>read(g,r)));check(after.every((x,i)=>eq(x,values[i])),'REGISTERED_DAY_READBACK');
  const verified=await verifyPhoneDayProposal({db,sdk,day:p.day,uid:g.uid,stillCurrent:g.same,registeredSource:true});guard(g);
  check(verified.receiptId===p.receiptId&&verified.projectionSha===p.projectionSha&&verified.manifestSha===p.manifestSha,'REGISTERED_DAY_READBACK');
  return {day:p.day,receiptId:p.receiptId,state:'PENDING_INDEPENDENT_REVIEW',meetingOpened:false};
 }
 return Object.freeze({preview,publish});
}
