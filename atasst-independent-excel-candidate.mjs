// Option A: approved four appointment workbook layouts, exact monthly basis.
// Monthly ordinary assignments, same-day edits serialize; distinct-day chunks remain atomic. No import
// may silently overwrite another day, delete/add rows or change public talks.
import {expandProgramRows,isLegacyPublicTalkAssignment} from './atasst-final-excel-candidate.mjs';
import {expandDutyRows} from './public-talk-db-candidate.mjs';
import './source-intake-105.js';
import {buildFutureAppointmentPacket} from './atasst-future-appointment-packet-candidate.mjs';
const check=(v,c)=>{if(!v)throw Error(c)},scopes=['program_weekday','program_weekend','guides','sound'];
const stable=x=>Array.isArray(x)?x.map(stable):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
const eq=(a,b)=>JSON.stringify(stable(a))===JSON.stringify(stable(b));
const digest=async x=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(stable(x))))),b=>b.toString(16).padStart(2,'0')).join('');
const role=(a,scope)=>scope==='guides'?(globalThis.AtRealSource103.appointmentRole(a.assignment_text)==='inside'?'실내 안내':'출입 안내'):scope==='sound'?globalThis.AtRealSource103.soundRole(a.assignment_text):a.assignment_text;
const key=(a,scope)=>JSON.stringify([a.date,a.meeting_type,role(a,scope),a.person_id]);
const talkKey=a=>JSON.stringify([a.date,a.congregation,a.speaker_name,Number(a.topic_number)]);
const inventory=(rows,keyFn)=>{const m=new Map();for(const a of rows){const k=keyFn(a);check(!m.has(k),'INDEPENDENT_EXCEL_DUPLICATE');m.set(k,a);}return m};
export function createIndependentExcelCandidate({reader,session,enabled=false,intake=globalThis.AtSourceIntake105,operationId=()=>crypto.randomUUID()}={}){
 let pending=null,structuralPending=null,busy=false,generation=0;
 const guard=g=>check(enabled===true&&g?.uid&&g.same(),'INDEPENDENT_EXCEL_SESSION');
 function clear(){pending=null;structuralPending=null;generation++;}
 async function snapshot(g,period,scope){
  guard(g);check(scopes.includes(scope)&&/^\d{4}-(0[1-9]|1[0-2])$/.test(period),'INDEPENDENT_EXCEL_SCOPE');
  const x=await reader.month(period);guard(g);
  check(x.month===period&&x.binding?.sourceSha&&x.independentDays&&Array.isArray(x.appointments),'INDEPENDENT_EXCEL_MONTH');
  return {x,sha:await digest({scope,x})};
 }
 async function exportMonth(period,scope){
  const g=session();guard(g);const n=generation,{x,sha}=await snapshot(g,period,scope);
  const spec=intake.PURE_INPUT_SPECS.find(([,k])=>k==='appointments'),rows=globalThis.AtRealSource103.sortAppointmentRows(intake.partData(x,scope).appointments);
  const blob=intake.workbook([['안내',[['schema','atasst-initial-part-xlsx-v2'],['part',scope],['spec_version','2.0'],['independent_month',period],['independent_digest',sha],['주의','공식 ID 기반 월별 임명표 · 기준 해시 변경 금지 · 누락은 자동 삭제하지 않음 · 공개 강연은 05 파일에서 별도 관리']]], [spec[0],[spec[2],...rows.map(row=>spec[2].map(k=>String(row[k]??'')))]]]);
  const after=await snapshot(g,period,scope);guard(g);check(n===generation&&after.sha===sha,'INDEPENDENT_EXCEL_STALE');
  return {blob,month:period,scope,digest:sha,filename:'AtAsst_'+period+'_'+scope+'.xlsx'};
 }
 async function preview(period,scope,input,{structuralOnly=false}={}){
  const g=session();guard(g);check(!busy,'INDEPENDENT_EXCEL_BUSY');clear();const n=generation;busy=true;
  try{
   const {x,sha}=await snapshot(g,period,scope);
   const c=input instanceof ArrayBuffer?await intake.readXlsx(input,scope,{independent:true}):input;
   const official=['atasst-initial-part-xlsx-v1','atasst-initial-part-xlsx-v2'].includes(c?.import_schema);
   const unbound=c?.import_schema==='atasst-initial-part-xlsx-v2'&&!c.independentBinding;
   check(c?.part===scope&&(official||c.import_schema==='atasst-excel-design-v2')&&(unbound?structuralOnly===true:c.independentBinding?.month===period&&c.independentBinding.digest===sha),'INDEPENDENT_EXCEL_STALE_OR_NOT_MONTH_EXPORT');
   const old=intake.partData(x,scope).appointments,ctx={people:x.people,meetingDates:x.meeting_dates};
   let incoming;
   if(official){
    check(Array.isArray(c.appointments)&&c.appointments.length<=1500,'OFFICIAL_APPOINTMENT_ROWS');
    const allowed=new Set(x.people.map(p=>p.person_id)),normalize=(row)=>{check(allowed.has(row.person_id)&&typeof row.assignment_text==='string'&&row.assignment_text.trim()===row.assignment_text&&row.assignment_text.length>0&&row.assignment_text.length<=2000&&!isLegacyPublicTalkAssignment(row.assignment_text),'OFFICIAL_APPOINTMENT_ID');const a=Number(row.source_row),b=Number(row.source_column);check(Number.isSafeInteger(a)&&a>0&&Number.isSafeInteger(b)&&b>0,'OFFICIAL_APPOINTMENT_POSITION');return {...row,source_row:a,source_column:b};};
    incoming=c.appointments.map(normalize);
    const filtered=intake.partData({...x,appointments:incoming},scope).appointments;
    check(filtered.length===incoming.length,'OFFICIAL_APPOINTMENT_SCOPE');
   }else incoming=['guides','sound'].includes(scope)?expandDutyRows(c.horizontal_rows,scope,ctx):expandProgramRows(c.program_rows,scope,ctx);
   check(incoming.every(a=>x.meeting_dates.some(d=>d.date===a.date&&d.meeting_type===a.meeting_type)),'INDEPENDENT_EXCEL_NEW_DATE');
   if(scope==='program_weekend'&&!official){
    const talks=x.talks.filter(a=>a.status!=='CANCELLED'),v=c.public_talk_rows;
    check(Array.isArray(v)&&v.length===talks.length&&eq(v.map(talkKey).sort(),talks.map(talkKey).sort())&&v.every(a=>a.legacy_title===undefined||talks.some(t=>t.date===a.date&&t.title===a.legacy_title)),'INDEPENDENT_EXCEL_PUBLIC_TALK_CHANGE');
   }
   const a=inventory(old,row=>key(row,scope)),b=inventory(incoming,row=>key(row,scope));
   const removed=unbound?[]:[...a].filter(([k])=>!b.has(k)).map(([,v])=>v),added=[...b].filter(([k])=>!a.has(k)).map(([,v])=>v);
   const again=await snapshot(g,period,scope);guard(g);check(n===generation&&again.sha===sha,'INDEPENDENT_EXCEL_STALE');
   if(!removed.length&&!added.length)return {state:'UNCHANGED',writes:0};
   if(structuralOnly===true){
    check(removed.length+added.length<=200,'INDEPENDENT_EXCEL_STRUCTURE_LIMIT');
    const names=new Map(x.people.map(p=>[p.person_id,p.display_name])),today=new Date(Date.now()+9*3600000).toISOString().slice(0,10),removedSet=new Set(removed),next=[...x.appointments.filter(a=>!removedSet.has(a)),...added];
    // The structure preview does not infer deletion permission or issue a write token.
    const multiple=globalThis.AtRealSource103.multipleAppointments(next),describe=(a,action)=>({action,day:a.date,assignment:a.assignment_text,name:names.get(a.person_id)??'확인 필요',past:a.date<today,legacy:isLegacyPublicTalkAssignment(a.assignment_text),multipleCount:multiple.get(JSON.stringify([a.date,a.person_id]))?.size??0});
    const selectionId=operationId(),items=[...added.map((a,i)=>({id:'a'+i,row:a,action:'ADD'})),...removed.map((a,i)=>({id:'c'+i,row:a,action:'CANCEL'}))];
    const visible=items.map(item=>({...describe(item.row,item.action==='ADD'?'ADD':'REMOVE'),id:item.id,selectable:item.row.date>today&&!!x.independentDays[item.row.date]&&!isLegacyPublicTalkAssignment(item.row.assignment_text)&&(item.action==='ADD'||(incoming.length>0&&x.independentDays[item.row.date].editableIds.includes('r'+x.appointments.filter(a=>a.date===item.row.date).indexOf(item.row))))}));
    structuralPending={selectionId,g,n,period,scope,sha,items,visible};
    return {state:'STRUCTURAL_REVIEW_ONLY',writes:0,saveAllowed:false,selectionId,month:period,scope,sourceSha:x.binding.sourceSha,digest:sha,added:visible.filter(a=>a.action==='ADD'),removed:visible.filter(a=>a.action==='REMOVE'),affectedDates:[...new Set([...removed,...added].map(a=>a.date))].sort(),emptyReplacement:incoming.length===0};
   }
   check(removed.length===added.length&&removed.length>=1&&removed.length<=100,'INDEPENDENT_EXCEL_SINGLE_REASSIGN_ONLY');
   const names=new Map(x.people.map(p=>[p.person_id,p.display_name])),token=operationId(),edits=[],changes=[];
   const used=new Set(),planned=structuredClone(x.appointments),revisions=new Map();
   for(const from of removed.sort((a,b)=>a.date.localeCompare(b.date))){
    const day=from.date,matches=added.filter(a=>!used.has(a)&&a.date===day&&a.meeting_type===from.meeting_type&&role(a,scope)===role(from,scope));
    check(matches.length===1&&removed.filter(a=>a.date===day&&a.meeting_type===from.meeting_type&&role(a,scope)===role(from,scope)).length===1,'INDEPENDENT_EXCEL_AMBIGUOUS_REASSIGN');
    const to=matches[0];used.add(to);
    check(to&&from.meeting_type===to.meeting_type&&role(from,scope)===role(to,scope)&&from.person_id!==to.person_id&&!isLegacyPublicTalkAssignment(from.assignment_text),'INDEPENDENT_EXCEL_NOT_REASSIGN');
    const rows=x.appointments.filter(a=>a.date===day),index=rows.indexOf(from),rowId='r'+index,d=x.independentDays[day];
    check(index>=0&&d?.editableIds.includes(rowId),'INDEPENDENT_EXCEL_DAY_NOT_PREPARED');
    const revision=revisions.get(day)??d.revision;check(revision<300,'INDEPENDENT_EXCEL_REVISION_LIMIT');
    const row=planned[x.appointments.indexOf(from)];
    check(row&& !planned.some(a=>a.date===day&&a.person_id===to.person_id&&a.assignment_text===from.assignment_text),'INDEPENDENT_EXCEL_DUPLICATE');
    row.person_id=to.person_id;revisions.set(day,revision+1);
    edits.push({day,sourceSha:d.sourceSha,rowId,expectedRevision:revision,expectedPersonId:from.person_id,personId:to.person_id,operationId:operationId(),confirmed:true});
    changes.push({day,assignment:from.assignment_text,before:names.get(from.person_id),after:names.get(to.person_id),target:to.person_id});
   }
   const multiple=globalThis.AtRealSource103.multipleAppointments(planned);for(const c of changes){c.multipleCount=multiple.get(JSON.stringify([c.day,c.target]))?.size??0;delete c.target;}
   const chunks=[];for(const a of edits){const last=chunks.at(-1);if(last?.length===1&&last[0].day!==a.day)last.push(a);else chunks.push([a]);}
   pending={token,g,n,period,scope,sha,edits,chunks};return {state:'PREVIEW',token,...changes[0],changes,writes:0,atomic:chunks.length===1,chunks:chunks.length};
  }finally{busy=false}
 }
 async function selectStructural({selectionId,selectedIds,reason,confirmed=false}){
  const g=session();guard(g);const p=structuralPending;
  check(!busy&&confirmed===true&&p&&p.selectionId===selectionId&&p.g.uid===g.uid&&p.g.same()&&p.n===generation&&Array.isArray(selectedIds)&&selectedIds.length>=1&&selectedIds.length<=100&&new Set(selectedIds).size===selectedIds.length,'INDEPENDENT_STRUCTURE_SELECTION');
  busy=true;structuralPending=null;
  try{
   const {x,sha}=await snapshot(g,p.period,p.scope);check(sha===p.sha&&generation===p.n,'INDEPENDENT_EXCEL_STALE');
   const operations=selectedIds.map(id=>{
    const item=p.items.find(a=>a.id===id);check(item&&p.visible.find(a=>a.id===id)?.selectable===true,'INDEPENDENT_STRUCTURE_SELECTION');
    const a=item.row,base={action:item.action,day:a.date,reason};
    if(item.action==='ADD')return {...base,personId:a.person_id,assignment:a.assignment_text};
    const i=x.appointments.filter(v=>v.date===a.date).findIndex(v=>eq(v,a));check(i>=0,'INDEPENDENT_STRUCTURE_ROW_STALE');return {...base,rowId:'r'+i};
   });
   const packet=await buildFutureAppointmentPacket({month:x,actor:g.uid,operations});guard(g);check(generation===p.n,'INDEPENDENT_EXCEL_STALE');return packet;
  }finally{busy=false;}
 }
 async function apply(token,{confirmed=false}={}){
  const g=session();guard(g);check(!busy,'INDEPENDENT_EXCEL_BUSY');busy=true;const p=pending;pending=null;
  try{
   check(confirmed===true&&p!==null&&typeof token==='string'&&p.token===token&&p.g.uid===g.uid&&p.g.same()&&p.n===generation,'INDEPENDENT_EXCEL_PREVIEW_REQUIRED');
   const before=await snapshot(g,p.period,p.scope);check(before.sha===p.sha&&p.n===generation,'INDEPENDENT_EXCEL_STALE');
   const results=[],expected=structuredClone(before.x);
   for(const [i,edits] of p.chunks.entries()){
    try{
     guard(g);check(p.n===generation,'INDEPENDENT_EXCEL_STALE');
     if(i>0){const fresh=await snapshot(g,p.period,p.scope);check(eq(fresh.x,expected)&&p.n===generation,'INDEPENDENT_EXCEL_STALE');}
     const saved=edits.length===1?[await reader.reassignAppointment(edits[0])]:(await reader.reassignAppointments({edits,confirmed:true})).results;
     guard(g);check(saved.length===edits.length,'INDEPENDENT_EXCEL_COMMIT_UNKNOWN');
     for(const [j,a] of edits.entries()){
      const row=expected.appointments.filter(v=>v.date===a.day)[Number(a.rowId.slice(1))],d=expected.independentDays[a.day];
      check(row?.person_id===a.expectedPersonId&&d?.revision===a.expectedRevision&&saved[j].revision===a.expectedRevision+1&&saved[j].operationId===a.operationId,'INDEPENDENT_EXCEL_COMMIT_UNKNOWN');
      row.person_id=a.personId;d.revision=saved[j].revision;d.lastOperationId=a.operationId;
     }
     const after=await snapshot(g,p.period,p.scope);guard(g);check(p.n===generation&&eq(after.x,expected),'INDEPENDENT_EXCEL_COMMIT_UNKNOWN');
     results.push(...saved);
    }catch(error){
     if(p.chunks.length===1)throw error;
     return {state:'STOPPED_UNCONFIRMED',count:results.length,results,stoppedDates:edits.map(a=>a.day),remainingDates:p.chunks.slice(i).flat().map(a=>a.day),refreshRequired:true};
    }
   }
   return {state:'REASSIGNED_LAB_ONLY',revision:results[0].revision,operationId:results[0].operationId,count:results.length,results};
  }finally{busy=false}
 }
 async function manualStructural({month,operation,confirmed=false}){const g=session();guard(g);check(!busy&&confirmed===true,'INDEPENDENT_STRUCTURE_SELECTION');busy=true;const n=generation;try{const x=await reader.month(month.month);guard(g);check(n===generation&&eq(x,month),'INDEPENDENT_EXCEL_STALE');const packet=await buildFutureAppointmentPacket({month:x,actor:g.uid,operations:[operation]});guard(g);check(n===generation,'INDEPENDENT_EXCEL_STALE');return packet;}finally{busy=false;}}
 return Object.freeze({manualStructural,exportMonth,preview,previewStructural:(period,scope,input)=>preview(period,scope,input,{structuralOnly:true}),selectStructural,apply,clear});
}
