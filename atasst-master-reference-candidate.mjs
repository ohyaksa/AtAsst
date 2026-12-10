// Post-registration reference workflow for the same-MASTER Spark candidate.
 // No production activation. Membership and identity changes require the
 // separately protected membership management path, not a source rebind.
import {isLegacyPublicTalkAssignment} from './atasst-final-excel-candidate.mjs';
import {createSparkWeekendCommitCandidate} from './atasst-spark-weekend-commit-candidate.mjs';
import {createUnifiedReferenceWorkflow} from './atasst-unified-reference-workflow-candidate.mjs';
import {createPublicTalkReaderCandidate} from './atasst-public-talk-ui-candidate.mjs';
const check=(ok,c)=>{if(!ok)throw Error(c)};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const day=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
const key=x=>JSON.stringify([x.date,x.meeting_type,x.person_id,x.assignment_text]);
const sorted=rows=>rows.map(key).sort();
export function protectMasterReference(old,next,today){
 check(day(today),'MASTER_REFERENCE_DAY');
 check(same(old.people,next.people),'MEMBERSHIP_MANAGEMENT_REQUIRED');
 check(same(old.meeting_dates,next.meeting_dates),'MEETING_SCHEDULE_MANAGEMENT_REQUIRED');
 const oldPast=old.appointments.filter(x=>x.date<=today),newPast=next.appointments.filter(x=>x.date<=today);
 check(same(oldPast,newPast),'PAST_APPOINTMENT_IMMUTABLE');
 const dates=new Set(next.meeting_dates.map(x=>x.date));
 check(next.appointments.every(x=>dates.has(x.date)),'APPOINTMENT_DATE_REQUIRED');
 const legacy=x=>x.appointments.filter(a=>isLegacyPublicTalkAssignment(a.assignment_text));
 check(same(legacy(old),legacy(next)),'LEGACY_PUBLIC_TALK_MIGRATION_REQUIRED');
}
export async function planPureFutureAppointments(base,candidate,scope,{today,decide=()=>false,intake=globalThis.AtSourceIntake105}={}){
 check(day(today)&&['program_weekday','program_weekend','guides','sound'].includes(scope)&&candidate?.import_schema==='atasst-initial-part-xlsx-v2'&&candidate.part===scope&&Array.isArray(candidate.appointments),'FUTURE_APPOINTMENT_INPUT');
 const sourceRows=intake.partData(base,scope).appointments,keys=new Set(),groups=new Map();
 for(const x of candidate.appointments){
  check(day(x.date)&&base.meeting_dates.some(d=>d.date===x.date&&d.meeting_type===x.meeting_type)&&!isLegacyPublicTalkAssignment(x.assignment_text),'FUTURE_APPOINTMENT_SCOPE');
  const k=key(x);check(!keys.has(k),'DUPLICATE_APPOINTMENT_INPUT');keys.add(k);
  if(!groups.has(x.date))groups.set(x.date,[]);groups.get(x.date).push(x);
 }
 let next=structuredClone(base),changedDates=[];
 for(const [date,rows] of [...groups].sort(([a],[b])=>a.localeCompare(b))){
  const old=sourceRows.filter(x=>x.date===date);
  if(same(sorted(old),sorted(rows)))continue;
  check(date>today,'PAST_APPOINTMENT_IMMUTABLE');
  check(!old.some(x=>isLegacyPublicTalkAssignment(x.assignment_text)),'LEGACY_PUBLIC_TALK_MIGRATION_REQUIRED');
  // Existing merge checks references, role class, coordinates and complete source.
  // A declined date is never passed to the merge. Additions also need approval.
  const before=await intake.mergeAppointmentsByDate(next,{...candidate,appointments:rows},scope,()=>true);
  if(await decide({date,old:structuredClone(globalThis.AtRealSource103.sortAppointmentRows(old)),incoming:structuredClone(globalThis.AtRealSource103.sortAppointmentRows(rows))})!==true)continue;
  next=before.data;changedDates.push(date);
 }
 protectMasterReference(base,next,today);const raw=await intake.envelope(next);
 return {data:JSON.parse(raw.payload_json),raw,changedDates};
}
export function createMasterReferenceCandidate({db,sdk,session,readSource,today,canWrite,enabled=false}={}){
 check(enabled===true&&db?.app?.options?.projectId==='demo-atasst-draft-010','MASTER_REFERENCE_DEMO_ONLY');
 const guard=g=>check(g?.uid&&g.same(),'MASTER_REFERENCE_SESSION');
 const read=async(g,...p)=>{guard(g);const s=await sdk.getDocFromServer(sdk.doc(db,...p));guard(g);check(s.metadata.fromCache===false&&s.metadata.hasPendingWrites===false,'MASTER_REFERENCE_UNVERIFIED');return s.exists()?s.data():null;};
 async function readActivity(){const g=session();guard(g);const [cursor,gate]=await Promise.all([read(g,'phonePreparationState','bootstrap'),read(g,'sparkSourceActivity','current')]);check(cursor?.ready===true,'INITIAL_REGISTRATION_INCOMPLETE');return gate;}
 const reader=createPublicTalkReaderCandidate({db,sdk,getUid:()=>session().uid,sessionValid:u=>{const g=session();return g.uid===u&&g.same();},readSource,enabled:true});
 const writer=createSparkWeekendCommitCandidate({db,sdk,getUid:()=>session().uid,sessionValid:u=>{const g=session();return g.uid===u&&g.same()&&canWrite();},enabled:true,officialTalkEnabled:true,initialRegistrationRequired:true,referencePolicy:(a,b)=>protectMasterReference(a,b,today())});
 const workflow=createUnifiedReferenceWorkflow({reader,writer,readActivity,session,canWrite,enabled:true,officialTalkEnabled:true});
 return Object.freeze({reader,writer,workflow,readActivity});
}
