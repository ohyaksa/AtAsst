// Final approved design v2, read-only parser and unified weekend plan.
// No live writer: a physical transaction must commit both source and talk changes.
import {DUTIES,validateCatalog,validateTalkState,planTalkChange,talkReports,speakerCandidates,titleMatches} from './public-talk-db-candidate.mjs';
const check=(v,c)=>{if(!v)throw Error(c)};
const norm=x=>String(x??'').normalize('NFC').trim().replace(/\s+/g,' ');
const validDate=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x+'T00:00:00Z'))&&new Date(x+'T00:00:00Z').toISOString().slice(0,10)===x;
const weekend=x=>['주말','주말 집회','공개 강연','공개 강연 및 파수대 연구','WEEKEND','특별 강연','순회 방문 공개 강연'].includes(x);
const weekday=x=>['평일','평일 집회','WEEKDAY','MIDWEEK'].includes(x);
const HEADER=['집회일','이름','임명 내용'];
export const TALK_INPUT_COLUMNS=Object.freeze(['연설일','회중명','연사 이름','강연 번호']);
const TALK_LEGACY=[...TALK_INPUT_COLUMNS,'강연 제목'];
const clone=x=>JSON.parse(JSON.stringify(x));
const digest=async x=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(x)))),b=>b.toString(16).padStart(2,'0')).join('');
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const opId=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,90}$/.test(x);
const roles=Object.values(DUTIES).flat();
// Legacy compound talk/role cells must not be silently discarded when the
// new workbook replaces same-date program rows. Only known ordinary role
// labels are exempt; ambiguous labels are retained for explicit migration.
export function isLegacyPublicTalkAssignment(value){
 return String(value??'').split(/\r?\n/).some(line=>{
  const s=norm(line).replace(/\s+/g,'');
  return s.includes('공개강연')&&!['공개강연사회','공개강연사회자','공개강연기도','공개강연낭독'].includes(s);
 });
}
export async function readFinalDesign({meta,partId,sheetNames,table,SPECS}){
 check(meta.part===partId&&meta.spec_version==='1.0'&&meta.schema==='atasst-excel-design-v2','FINAL_DESIGN_SCOPE_MISMATCH');
 const out={schema:'atasst-private-source-v1',import_schema:meta.schema,part:partId,source_note:'AtAsst 엑셀 입력 후보'};
 const expect=names=>check(sheetNames.length===names.length+1&&names.every(x=>sheetNames.includes(x))&&sheetNames.includes('안내'),'FINAL_DESIGN_SHEETS_MISMATCH');
 async function read(name,cols){
  const rows=await table(name),head=rows.find(r=>r.n===1)?.values??[];
  check(cols.every((c,i)=>head[i]===c)&&head.slice(cols.length).every(v=>!v),'FINAL_DESIGN_HEADER: '+name);
  const data=rows.filter(r=>r.n>1&&r.values.some(v=>v!==''&&v!==undefined));
  check(data.length<=1500,'FINAL_DESIGN_ROW_LIMIT');
  return data.map(({n,values})=>{check(values.slice(cols.length).every(v=>!v),'FINAL_DESIGN_EXTRA_COLUMN: '+name+' '+n);return cols.map((_,i)=>values[i]??'');});
 }
 const objects=async(name,headers,keys)=> (await read(name,headers)).map(row=>Object.fromEntries(keys.map((k,i)=>[k,row[i]])));
 if(partId==='roster'||partId==='other'){
  const specs=SPECS.filter(([,key])=>(partId==='roster'?['people','vehicles']:['meeting_dates','seats','source_files']).includes(key));
  expect([...specs.map(x=>x[0]),...(partId==='other'?['공개 강연 제목']:[])]);
  for(const [name,key,cols] of specs)out[key]=await objects(name,cols,cols);
  if(partId==='other'){
   const rows=await table('공개 강연 제목'),head=rows.find(r=>r.n===1)?.values??[];
   const last=head.reduce((n,v,i)=>v?i+1:n,0),slots=last-3;
   check(slots>=20&&slots<=509&&['번호','공개 강연 제목','사용 여부'].every((c,i)=>head[i]===c)&&Array.from({length:slots},(_,i)=>head[i+3]==='연설일 '+(i+1)).every(Boolean),'TOPIC_HEADER_MISMATCH');
   const topics=[],dates=[];
   for(const {n,values} of rows.filter(r=>r.n>1&&r.values.some(v=>v!==''&&v!==undefined))){
    check(values.slice(last).every(v=>!v)&&/^\d+$/.test(values[0]??'')&&['사용','미사용'].includes(values[2]),'INVALID_TOPIC_ROW: '+n);
    const number=Number(values[0]),history=values.slice(3,last).filter(Boolean);
    check(history.every(validDate)&&new Set(history).size===history.length&&same(history,[...history].sort()),'INVALID_DERIVED_TALK_DATES');
    topics.push({number,title:values[1],active:values[2]==='사용'});dates.push({number,dates:history});
   }
   out.public_talk_topics=validateCatalog(topics);out.derived_talk_dates=dates.sort((a,b)=>a.number-b.number);
  }
  return out;
 }
 if(['guides','sound'].includes(partId)){
  expect(['임명표']);out.horizontal_rows=await objects('임명표',['집회일','집회 종류',...DUTIES[partId]],['date','meeting_type',...DUTIES[partId]]);return out;
 }
 check(['program_weekday','program_weekend'].includes(partId),'FINAL_DESIGN_UNKNOWN_PART');
 const name=partId==='program_weekday'?'임명표':'주말 프로';expect(partId==='program_weekday'?[name]:[name,'공개 강연']);
 out.program_rows=await objects(name,HEADER,['date','name','assignment_text']);
 if(partId==='program_weekend'){
  const head=(await table('공개 강연')).find(r=>r.n===1)?.values??[],legacy=head[4]==='강연 제목';
  const cols=legacy?TALK_LEGACY:TALK_INPUT_COLUMNS,keys=['date','congregation','speaker_name','topic_number',...(legacy?['legacy_title']:[])];
  out.public_talk_rows=(await objects('공개 강연',cols,keys)).map(r=>{check(validDate(r.date)&&/^\d+$/.test(r.topic_number)&&Number.isSafeInteger(Number(r.topic_number))&&norm(r.speaker_name)&&norm(r.congregation),'INVALID_PUBLIC_TALK_ROW');return {...r,topic_number:Number(r.topic_number)}});
  check(new Set(out.public_talk_rows.map(r=>r.date)).size===out.public_talk_rows.length,'DUPLICATE_PUBLIC_TALK_DATE');
 }
 return out;
}
export function expandProgramRows(rows,scope,{people,meetingDates,resolveName}){
 check(Array.isArray(rows)&&['program_weekday','program_weekend'].includes(scope),'PROGRAM_SCOPE');
 const kind=scope==='program_weekday'?weekday:weekend;
 return rows.map((r,i)=>{
  check(validDate(r.date)&&norm(r.name)&&norm(r.assignment_text),'INVALID_PROGRAM_ROW');
  const previous=meetingDates.find(x=>x.date===r.date);check(!previous||kind(previous.meeting_type),'MEETING_TYPE_CONFLICT');
  const assignment=String(r.assignment_text).trim();
  check(!assignment.split(/\r?\n/).some(x=>globalThis.AtRealSource103.appointmentRole(x)||globalThis.AtRealSource103.soundRole(x)),'PROGRAM_ROLE_WRONG_SCOPE');
  check(scope!=='program_weekend'||!isLegacyPublicTalkAssignment(assignment),'PUBLIC_TALK_USE_SEPARATE_SHEET');
  const parsed=/^(.+) \[([A-Za-z0-9_-]{1,120})\]$/.exec(norm(r.name)),name=parsed?parsed[1]:norm(r.name),matches=people.filter(p=>norm(p.display_name)===name);
  const p=parsed?matches.find(p=>p.person_id===parsed[2]):matches.length===1?matches[0]:matches.find(p=>p.person_id===resolveName?.({date:r.date,name,role:assignment,candidates:clone(matches)}));
  check(p,'UNRESOLVED_MEMBER: '+name);
  return {date:r.date,meeting_type:previous?.meeting_type??(scope==='program_weekday'?'평일 집회':'주말 집회'),person_id:p.person_id,assignment_text:assignment,source_row:i+2,source_column:3};
 });
}
// Catalog can be initialized only when the complete 194-topic inventory is
// independently verified and reviewed. The date cells cannot author history.
export function planCatalogImport(candidate,current,{confirmed=false}={}){
 check(candidate?.part==='other'&&confirmed===true,'CATALOG_CONFIRMATION_REQUIRED');
 const topics=validateCatalog(candidate.public_talk_topics),dates=candidate.derived_talk_dates;
 check(Array.isArray(dates)&&dates.length===194,'TOPIC_DATE_INVENTORY');
 if(!current){check(topics.filter(t=>t.active).length===162&&dates.every(x=>!x.dates.length),'INITIAL_CATALOG_MISMATCH');return {topics,initialize:true};}
 validateTalkState(current);check(same(topics,current.topics),'CATALOG_CHANGE_REQUIRES_VERSIONED_MIGRATION');
 const expected=talkReports(current).topics.map(t=>({number:t.number,dates:t.dates.map(x=>x.date)}));
 check(same(dates,expected),'DERIVED_DATES_NOT_EDITABLE');return {topics,initialize:false};
}
// All staged changes returned together, never written here. The caller must
// atomically recheck both versions and acquire the shared source activity gate.
export async function planUnifiedWeekend({sourceState,talkState,talkRevision,activity,candidate,operationId,decide,selectSpeaker,resolveName,intake=globalThis.AtSourceIntake105}){
 check(candidate?.part==='program_weekend'&&candidate.import_schema==='atasst-excel-design-v2'&&opId(operationId)&&sha(sourceState?.sha256)&&Number.isSafeInteger(sourceState.revision)&&sourceState.revision>=0&&Number.isSafeInteger(talkRevision)&&talkRevision>=0,'UNIFIED_BASE_REQUIRED');
 check(activity?.schema==='spark-source-activity-v1'&&activity.active_meeting_id===null&&activity.active_revision_id===null&&Number.isSafeInteger(activity.version)&&activity.version>=0,'SOURCE_ACTIVITY_BUSY');
 validateTalkState(talkState);
 const source=clone(sourceState.data),initial=sourceState.raw??await intake.envelope(source);
 if(sourceState.raw)check(same(await globalThis.AtRealSource103.decode(initial),source),"SOURCE_BASE_HASH_MISMATCH");
 check(initial.sha256===sourceState.sha256,'SOURCE_BASE_HASH_MISMATCH');
 const program=expandProgramRows(candidate.program_rows,'program_weekend',{people:source.people,meetingDates:source.meeting_dates,resolveName}),talks=candidate.public_talk_rows??[];
 check(program.length+talks.length>0,'EMPTY_WEEKEND_IMPORT');
 const dates=[...new Set([...program.map(x=>x.date),...talks.map(x=>x.date)])].sort();
 const decisions=[],warnings=[],nextSource=clone(source);let nextTalk=clone(talkState);
 for(const [i,date] of dates.entries()){
  const p=program.filter(x=>x.date===date),talk=talks.find(x=>x.date===date),oldTalk=nextTalk.assignments.find(x=>x.date===date);
  const oldRows=intake.partData(nextSource,'program_weekend').appointments.filter(x=>x.date===date);
  const type=nextSource.meeting_dates.find(x=>x.date===date)?.meeting_type;
  check(!type||weekend(type),'MEETING_TYPE_CONFLICT');
  const keys=a=>a.map(x=>JSON.stringify([x.date,x.meeting_type,x.person_id,x.assignment_text])).sort();
  const legacy=oldRows.filter(r=>isLegacyPublicTalkAssignment(r.assignment_text));
  const regular=oldRows.filter(r=>!isLegacyPublicTalkAssignment(r.assignment_text));
  const programChanged=p.length>0&&!same(keys(p),keys(regular));
  const topic=talk&&nextTalk.topics.find(t=>t.number===talk.topic_number);
  if(talk){
   check(topic?.active,'INACTIVE_OR_UNKNOWN_TOPIC: '+date);
   const supplied=talk.legacy_title??talk.title;
   if(supplied&&!titleMatches(supplied,topic.title))warnings.push({date,topic_number:topic.number,code:'LEGACY_TITLE_IGNORED',canonical_title:topic.title});
  }
  const matching=!!(talk&&oldTalk&&oldTalk.topic_number===talk.topic_number&&norm(oldTalk.speaker_name)===norm(talk.speaker_name)&&norm(oldTalk.congregation)===norm(talk.congregation)&&oldTalk.status!=='CANCELLED');
  // An exact replay preserves HELD status; changed past dates need explicit review.
  const changedTalk=!!talk&&!matching;
  if(!programChanged&&!changedTalk){decisions.push({date,result:'UNCHANGED'});continue;}
  if((programChanged&&oldRows.length||changedTalk&&oldTalk)&&await decide?.({date,oldRows,program:p,oldTalk:clone(oldTalk??null),talk:clone(talk??null)})!==true){decisions.push({date,result:'KEPT'});continue;}
  if(changedTalk&&legacy.length)throw Error('LEGACY_PUBLIC_TALK_REVIEW_REQUIRED');
  if(programChanged){
   // Do not silently remove a legacy local public talk when replacing program rows.
   const merged=await intake.mergeAppointmentsByDate(nextSource,{part:'program_weekend',appointments:[...p,...legacy]},'program_weekend',()=>true);
   for(const d of merged.data.meeting_dates)if(!nextSource.meeting_dates.some(old=>old.date===d.date))nextSource.meeting_dates.push(d);
   const replaced=new Set(oldRows.map(r=>JSON.stringify([r.date,r.person_id,r.assignment_text,r.source_row,r.source_column])));
   const matches=r=>replaced.has(JSON.stringify([r.date,r.person_id,r.assignment_text,r.source_row,r.source_column]));
   const first=nextSource.appointments.findIndex(matches);
   nextSource.appointments=nextSource.appointments.filter(row=>!matches(row));
   const replacement=intake.partData(merged.data,'program_weekend').appointments.filter(r=>r.date===date);
   nextSource.appointments.splice(first<0?nextSource.appointments.length:first,0,...replacement);
  }
  if(changedTalk){
   if(!nextSource.meeting_dates.some(d=>d.date===date))nextSource.meeting_dates.push({date,meeting_type:'주말 집회',weekday:['일요일','월요일','화요일','수요일','목요일','금요일','토요일'][new Date(date+'T00:00:00Z').getUTCDay()],source_row:i+2});
   const selection=await selectSpeaker?.({date,row:clone(talk),candidates:speakerCandidates(nextTalk.speakers,{name:talk.speaker_name,congregation:talk.congregation}),people:clone(source.people)});
   const result=planTalkChange(nextTalk,{date:talk.date,topic_number:talk.topic_number,speaker_name:talk.speaker_name,congregation:talk.congregation},{meetingDates:nextSource.meeting_dates,people:source.people,expectedRevision:oldTalk?.revision??0,operationId:operationId+'-'+i,confirmed:true,speakerSelection:selection});
   nextTalk=result.state;
  }
  decisions.push({date,result:oldRows.length||oldTalk?'REPLACED':'ADDED'});
 }
 const raw=same(source,nextSource)?initial:{schema:initial.schema,sha256:await digest(nextSource),payload_json:JSON.stringify(nextSource)};
 await globalThis.AtRealSource103.decode(raw);
 return {schema:'atasst-unified-weekend-plan-v1',operationId,expected:{source_sha256:sourceState.sha256,source_revision:sourceState.revision,talk_revision:talkRevision,talk_sha256:await digest(talkState),activity_version:activity.version},raw,sourceChanged:raw.sha256!==sourceState.sha256,talkState:nextTalk,talkChanged:!same(nextTalk,talkState),decisions,warnings,requiresAtomicCommit:true,activationAllowed:false};
}
// Shared view of the single canonical public talk; legacy source rows retained
// until reviewed migration. Never manufacture a second stored assignment.
export function exportWeekendNumberTemplate(workbook=globalThis.AtSourceIntake105?.workbook){
 check(typeof workbook==='function','WORKBOOK_REQUIRED');
 return workbook([['안내',[['schema','atasst-excel-design-v2'],['part','program_weekend'],['spec_version','1.0'],['주의','공개 강연 번호만 입력 · 제목은 등록된 목록에서 자동 표시 · 날짜 YYYY-MM-DD · 기존 제목 열 호환 · 통합 저장 승인 전 운영 반영 금지']]],['주말 프로',[HEADER]],['공개 강연',[TALK_INPUT_COLUMNS]]]);
}
export function publicTalkViews(source,state){
 validateTalkState(state);
 const rows=state.assignments.filter(x=>x.status!=='CANCELLED').map(clone);
 const weekends=source.meeting_dates.filter(d=>weekend(d.meeting_type)).map(d=>({date:d.date,program:globalThis.AtRealSource103.sortAppointmentRows(source.appointments.filter(a=>a.date===d.date)),publicTalk:rows.find(x=>x.date===d.date)??null})).sort((a,b)=>a.date.localeCompare(b.date));
 return {weekends,publicTalks:rows,reports:talkReports(state)};
}
