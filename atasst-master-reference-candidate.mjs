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
 // Monthly view is a projection of the exact registered source, not a
 // separately materialized monthly database. Preserve raw row indices.
 const periodValid=p=>typeof p==='string'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(p);
 async function month(period){
  check(periodValid(period),'MASTER_APPOINTMENT_PERIOD');const g=session();guard(g);
  const x=await reader.load();guard(g);
  const within=a=>a.date.startsWith(period+'-');
  return {month:period,revision:x.sourceRevision,sourceSha:x.sourceState.sha256,people:x.source.people,meeting_dates:x.source.meeting_dates.filter(within),appointments:x.source.appointments.filter(within),talks:x.talk.assignments.filter(within),registeredSource:true};
 }
 async function updateAppointment({period,index,revision,sourceSha,expected,personId,assignment,confirmed=false}={}){
  const g=session();guard(g);check(confirmed===true&&canWrite()&&periodValid(period)&&Number.isSafeInteger(index)&&index>=0&&expected,'MASTER_APPOINTMENT_CONFIRMATION');
  const x=await reader.load();guard(g);check(x.sourceRevision===revision&&x.sourceState.sha256===sourceSha,'MASTER_APPOINTMENT_STALE');
  const rows=x.source.appointments.filter(a=>a.date.startsWith(period+'-')),old=rows[index];
  check(old&&same(old,expected)&&old.date>today()&&!isLegacyPublicTalkAssignment(old.assignment_text),'MASTER_APPOINTMENT_STALE_OR_PAST');
  check(assignment===old.assignment_text&&x.source.people.some(p=>p.person_id===personId),'MASTER_APPOINTMENT_PERSON_OR_ROLE');
  if(personId===old.person_id)return {sourceRevision:revision,unchanged:true};
  check(!rows.some(a=>a!==old&&a.date===old.date&&a.meeting_type===old.meeting_type&&a.assignment_text===old.assignment_text&&a.person_id===personId),'MASTER_APPOINTMENT_DUPLICATE');
  const absolute=x.source.appointments.indexOf(old);check(absolute>=0,'MASTER_APPOINTMENT_ROW');
  const data=structuredClone(x.source);data.appointments[absolute].person_id=personId;
  protectMasterReference(x.source,data,today());const raw=await globalThis.AtSourceIntake105.envelope(data);guard(g);
  const result=await workflow.saveReference(raw,{revision,sha256:sourceSha});guard(g);
  const actual=await month(period);check(actual.revision===result.revision&&actual.sourceSha===raw.sha256&&same(actual.appointments[index],data.appointments[absolute]),'MASTER_APPOINTMENT_COMMIT_UNKNOWN');
  return {sourceRevision:result.revision,sourceSha:result.sha256};
 }
 const scopes=['program_weekday','program_weekend','guides','sound'];
 async function addAppointment({period,revision,sourceSha,date,scope,personId,assignment,confirmed=false}={}){
  const g=session();guard(g);check(confirmed===true&&canWrite()&&periodValid(period)&&day(date)&&date.startsWith(period+'-')&&date>today()&&scopes.includes(scope),'MASTER_APPOINTMENT_ADD_CONFIRMATION');
  const x=await reader.load();guard(g);check(x.sourceRevision===revision&&x.sourceState.sha256===sourceSha,'MASTER_APPOINTMENT_STALE');
  const meeting=x.source.meeting_dates.find(d=>d.date===date);
  check(meeting&&x.source.people.some(p=>p.person_id===personId)&&typeof assignment==='string'&&assignment.trim()===assignment&&assignment.length>0&&assignment.length<=2000&&!isLegacyPublicTalkAssignment(assignment),'MASTER_APPOINTMENT_ADD_INVALID');
  const coords=x.source.appointments.filter(a=>a.date===date).map(a=>a.source_row);
  const row={date,meeting_type:meeting.meeting_type,person_id:personId,assignment_text:assignment,source_row:Math.max(0,...coords)+1,source_column:1};
  const intake=globalThis.AtSourceIntake105;
  check(intake.partData({appointments:[row]},scope).appointments.length===1,'MASTER_APPOINTMENT_SCOPE');
  check(!x.source.appointments.some(a=>key(a)===key(row)),'MASTER_APPOINTMENT_DUPLICATE');
  const data=structuredClone(x.source);data.appointments.push(row);protectMasterReference(x.source,data,today());
  const raw=await intake.envelope(data);guard(g);const result=await workflow.saveReference(raw,{revision,sha256:sourceSha});guard(g);
  const actual=await month(period);check(actual.revision===result.revision&&actual.sourceSha===raw.sha256&&actual.appointments.some(a=>same(a,row)),'MASTER_APPOINTMENT_COMMIT_UNKNOWN');
  return {sourceRevision:result.revision,sourceSha:result.sha256};
 }
 async function exportMonth(period,scope){
  check(scopes.includes(scope),'MASTER_APPOINTMENT_SCOPE');
  const g=session();guard(g);const x=await month(period),intake=globalThis.AtSourceIntake105;
  const spec=intake.PURE_INPUT_SPECS.find(([,k])=>k==='appointments');
  const rows=globalThis.AtRealSource103.sortAppointmentRows(intake.partData(x,scope).appointments);
  const blob=intake.workbook([['안내',[['schema','atasst-initial-part-xlsx-v2'],['part',scope],['spec_version','2.0'],['주의','표준 입력 양식 · 실제 임명만 · 비공개 보관 · 가져오기 시 별도 검토'],...intake.inputGuideRows([spec],scope)]],[spec[0],[spec[2],...rows.map(a=>spec[2].map(k=>String(a[k]??'')))]]]);
  const after=await month(period);guard(g);check(after.revision===x.revision&&after.sourceSha===x.sourceSha,'MASTER_APPOINTMENT_STALE');
  return {blob,filename:'AtAsst_'+period+'_'+scope+'.xlsx'};
 }
 return Object.freeze({reader:Object.freeze({...reader,month,updateAppointment,addAppointment,exportMonth}),writer,workflow,readActivity});
}
