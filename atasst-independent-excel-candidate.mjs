// Option A: approved four appointment workbook layouts, exact monthly basis.
// Only a single existing ordinary assignment's person may change. No import
// may silently overwrite another day, delete/add rows or change public talks.
import {expandProgramRows,isLegacyPublicTalkAssignment} from './atasst-final-excel-candidate.mjs';
import {expandDutyRows} from './public-talk-db-candidate.mjs';
import './source-intake-105.js';
const check=(v,c)=>{if(!v)throw Error(c)},scopes=['program_weekday','program_weekend','guides','sound'];
const stable=x=>Array.isArray(x)?x.map(stable):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
const eq=(a,b)=>JSON.stringify(stable(a))===JSON.stringify(stable(b));
const digest=async x=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(stable(x))))),b=>b.toString(16).padStart(2,'0')).join('');
const role=(a,scope)=>scope==='guides'?(globalThis.AtRealSource103.appointmentRole(a.assignment_text)==='inside'?'실내 안내':'출입 안내'):scope==='sound'?globalThis.AtRealSource103.soundRole(a.assignment_text):a.assignment_text;
const key=(a,scope)=>JSON.stringify([a.date,a.meeting_type,role(a,scope),a.person_id]);
const talkKey=a=>JSON.stringify([a.date,a.congregation,a.speaker_name,Number(a.topic_number)]);
const inventory=(rows,keyFn)=>{const m=new Map();for(const a of rows){const k=keyFn(a);check(!m.has(k),'INDEPENDENT_EXCEL_DUPLICATE');m.set(k,a);}return m};
export function createIndependentExcelCandidate({reader,session,enabled=false,intake=globalThis.AtSourceIntake105,operationId=()=>crypto.randomUUID()}={}){
 let pending=null,busy=false,generation=0;
 const guard=g=>check(enabled===true&&g?.uid&&g.same(),'INDEPENDENT_EXCEL_SESSION');
 function clear(){pending=null;generation++;}
 async function snapshot(g,period,scope){
  guard(g);check(scopes.includes(scope)&&/^\d{4}-(0[1-9]|1[0-2])$/.test(period),'INDEPENDENT_EXCEL_SCOPE');
  const x=await reader.month(period);guard(g);
  check(x.month===period&&x.binding?.sourceSha&&x.independentDays&&Array.isArray(x.appointments),'INDEPENDENT_EXCEL_MONTH');
  return {x,sha:await digest({scope,x})};
 }
 async function exportMonth(period,scope){
  const g=session();guard(g);const n=generation,{x,sha}=await snapshot(g,period,scope);
  const blob=await intake.exportReferencePart({source:x,talk:{assignments:x.talks}},scope,[['independent_month',period],['independent_digest',sha],['주의','월별 현재 임명자료 · 비공개 보관 · 담당자 1명 교체만 반영 · 백업/전체복원 파일 아님']]);
  const after=await snapshot(g,period,scope);guard(g);check(n===generation&&after.sha===sha,'INDEPENDENT_EXCEL_STALE');
  return {blob,month:period,scope,digest:sha,filename:'AtAsst_'+period+'_'+scope+'.xlsx'};
 }
 async function preview(period,scope,input){
  const g=session();guard(g);check(!busy,'INDEPENDENT_EXCEL_BUSY');clear();const n=generation;busy=true;
  try{
   const {x,sha}=await snapshot(g,period,scope);
   const c=input instanceof ArrayBuffer?await intake.readXlsx(input,scope,{independent:true}):input;
   check(c?.part===scope&&c.import_schema==='atasst-excel-design-v2'&&c.independentBinding?.month===period&&c.independentBinding.digest===sha,'INDEPENDENT_EXCEL_STALE_OR_NOT_MONTH_EXPORT');
   const old=intake.partData(x,scope).appointments,ctx={people:x.people,meetingDates:x.meeting_dates};
   const incoming=['guides','sound'].includes(scope)?expandDutyRows(c.horizontal_rows,scope,ctx):expandProgramRows(c.program_rows,scope,ctx);
   check(incoming.every(a=>x.meeting_dates.some(d=>d.date===a.date&&d.meeting_type===a.meeting_type)),'INDEPENDENT_EXCEL_NEW_DATE');
   if(scope==='program_weekend'){
    const talks=x.talks.filter(a=>a.status!=='CANCELLED'),v=c.public_talk_rows;
    check(Array.isArray(v)&&v.length===talks.length&&eq(v.map(talkKey).sort(),talks.map(talkKey).sort())&&v.every(a=>a.legacy_title===undefined||talks.some(t=>t.date===a.date&&t.title===a.legacy_title)),'INDEPENDENT_EXCEL_PUBLIC_TALK_CHANGE');
   }
   const a=inventory(old,row=>key(row,scope)),b=inventory(incoming,row=>key(row,scope));
   const removed=[...a].filter(([k])=>!b.has(k)).map(([,v])=>v),added=[...b].filter(([k])=>!a.has(k)).map(([,v])=>v);
   const again=await snapshot(g,period,scope);guard(g);check(n===generation&&again.sha===sha,'INDEPENDENT_EXCEL_STALE');
   if(!removed.length&&!added.length)return {state:'UNCHANGED',writes:0};
   check(removed.length===1&&added.length===1,'INDEPENDENT_EXCEL_SINGLE_REASSIGN_ONLY');
   const from=removed[0],to=added[0],day=from.date;
   check(day===to.date&&from.meeting_type===to.meeting_type&&role(from,scope)===role(to,scope)&&from.person_id!==to.person_id&&!isLegacyPublicTalkAssignment(from.assignment_text),'INDEPENDENT_EXCEL_NOT_REASSIGN');
   const rows=x.appointments.filter(a=>a.date===day),index=rows.indexOf(from),rowId='r'+index,d=x.independentDays[day];
   check(index>=0&&d?.editableIds.includes(rowId),'INDEPENDENT_EXCEL_DAY_NOT_PREPARED');
   const names=new Map(x.people.map(p=>[p.person_id,p.display_name])),token=operationId();
   const args={day,sourceSha:d.sourceSha,rowId,expectedRevision:d.revision,expectedPersonId:from.person_id,personId:to.person_id,operationId:operationId(),confirmed:true};
   pending={token,g,n,period,scope,sha,args};return {state:'PREVIEW',token,day,assignment:from.assignment_text,before:names.get(from.person_id),after:names.get(to.person_id),writes:0};
  }finally{busy=false}
 }
 async function apply(token,{confirmed=false}={}){
  const g=session();guard(g);check(!busy,'INDEPENDENT_EXCEL_BUSY');busy=true;const p=pending;pending=null;
  try{
   check(confirmed===true&&p?.token===token&&p.g.uid===g.uid&&p.g.same()&&p.n===generation,'INDEPENDENT_EXCEL_PREVIEW_REQUIRED');
   const before=await snapshot(g,p.period,p.scope);check(before.sha===p.sha&&p.n===generation,'INDEPENDENT_EXCEL_STALE');
   const result=await reader.reassignAppointment(p.args);guard(g);
   const {x}=await snapshot(g,p.period,p.scope),row=x.appointments.filter(a=>a.date===p.args.day)[Number(p.args.rowId.slice(1))];
   check(p.n===generation&&row?.person_id===p.args.personId&&x.independentDays[p.args.day]?.revision===result.revision,'INDEPENDENT_EXCEL_COMMIT_UNKNOWN');
   return {state:'REASSIGNED_LAB_ONLY',revision:result.revision,operationId:result.operationId};
  }finally{busy=false}
 }
 return Object.freeze({exportMonth,preview,apply,clear});
}
