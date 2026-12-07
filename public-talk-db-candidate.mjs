// Approved logical v1 contract, isolated domain candidate. No production writer.
// Canonical date assignment is the only source of derived speaker/topic dates.
const check=(v,c)=>{if(!v)throw Error(c);};
const clone=x=>JSON.parse(JSON.stringify(x));
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
const str=(x,max=200)=>typeof x==='string'&&x===x.trim()&&x.length>0&&x.length<=max;
const date=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x+'T00:00:00Z'))&&new Date(x+'T00:00:00Z').toISOString().slice(0,10)===x;
const norm=x=>String(x??'').normalize('NFC').trim().replace(/\s+/g,' ');
// Only typography (spacing and straight/curly DOUBLE quotation marks) is
// normalized for matching. Never replace words, number or substantive punctuation.
const titleComparable=x=>norm(x).replace(/[“”"\s]/g,'');
export const titleMatches=(a,b)=>!!titleComparable(a)&&titleComparable(a)===titleComparable(b);
const key=x=>JSON.stringify([norm(x.name),norm(x.congregation)]);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const weekend=t=>['주말','주말 집회','공개 강연','공개 강연 및 파수대 연구','WEEKEND','특별 강연','순회 방문 공개 강연'].includes(t);
const weekday=t=>['평일','평일 집회','WEEKDAY','MIDWEEK'].includes(t);
export const TALK_DB=Object.freeze({topics:'publicTalkTopics',speakers:'externalSpeakers',assignments:'publicTalkAssignments',history:'publicTalkHistory'});
export const DUTIES=Object.freeze({guides:Object.freeze(['실내 안내','출입 안내']),sound:Object.freeze(['PC','앰프','노트','주마이크','청중마이크 1','청중마이크 2'])});
export function validateCatalog(rows,{complete=true}={}){
 check(Array.isArray(rows)&&rows.length>0&&(!complete||rows.length===194),'TOPIC_INVENTORY_REQUIRED');
 const seen=new Set(),out=rows.map(x=>{
  check(Number.isInteger(x.number)&&x.number>=1&&x.number<=194&&!seen.has(x.number)&&str(x.title,500)&&typeof x.active==='boolean','INVALID_TOPIC');seen.add(x.number);
  check(x.active!==['(사용하지 않음)','사용하지 않음'].includes(x.title),'TOPIC_STATUS_MISMATCH');
  check(!Object.keys(x).some(k=>!['number','title','active'].includes(k)),'TOPIC_DATES_ARE_DERIVED');
  return {number:x.number,title:x.title,active:x.active};
 }).sort((a,b)=>a.number-b.number);
 return out;
}
// Never infer identity across congregations or from a name alone. An explicit
// reviewed selection is required even for one matching external speaker.
export function speakerCandidates(speakers,{name,congregation}){
 check(str(norm(name))&&str(norm(congregation)),'SPEAKER_IDENTITY_REQUIRED');
 return speakers.filter(s=>key(s)===key({name,congregation})).map(clone);
}
export function emptyTalkState(topics){return {schema:'atasst-public-talk-v1',topics:validateCatalog(topics),speakers:[],assignments:[],history:[]};}
export function validateTalkState(state){
 check(state?.schema==='atasst-public-talk-v1'&&['topics','speakers','assignments','history'].every(k=>Array.isArray(state[k])),'TALK_STATE_INVALID');
 const topics=new Map(validateCatalog(state.topics).map(t=>[t.number,t])),speakers=new Map(),assignments=new Map(),history=new Map();
 for(const s of state.speakers){check(id(s.speaker_id)&&!speakers.has(s.speaker_id)&&str(s.name)&&str(s.congregation),'INVALID_SPEAKER');speakers.set(s.speaker_id,s);}
 function row(a){
  check(date(a.date)&&Number.isSafeInteger(a.revision)&&a.revision>=1&&['SCHEDULED','HELD','CANCELLED'].includes(a.status)&&str(a.speaker_name)&&str(a.congregation)&&str(a.title,500)&&topics.has(a.topic_number)&&['EXTERNAL','LOCAL'].includes(a.speaker_kind)&&id(a.speaker_id),'INVALID_TALK_ASSIGNMENT');
  if(a.speaker_kind==='EXTERNAL')check(speakers.has(a.speaker_id),'UNKNOWN_EXTERNAL_SPEAKER');
  check(id(a.operation_id),'INVALID_OPERATION');
 }
 const ops=new Set();
 for(const h of state.history){row(h);check(!ops.has(h.operation_id),'DUPLICATE_OPERATION');ops.add(h.operation_id);const k=h.date+'#'+h.revision;check(!history.has(k),'DUPLICATE_TALK_HISTORY');history.set(k,h);}
 for(const a of state.assignments){row(a);check(!assignments.has(a.date)&&same(history.get(a.date+'#'+a.revision),a),'TALK_POINTER_MISMATCH');assignments.set(a.date,a);}
 for(const h of history.values()){const a=assignments.get(h.date);check(a&&h.revision<=a.revision&&(h.revision===1||history.has(h.date+'#'+(h.revision-1))),'INCOMPLETE_TALK_HISTORY');}
 return true;
}
export function planTalkChange(state,input,{meetingDates,people,expectedRevision=0,operationId,confirmed=false,speakerSelection}={}){
 validateTalkState(state);check(date(input?.date)&&id(operationId)&&Number.isSafeInteger(expectedRevision)&&expectedRevision>=0,'INVALID_TALK_REQUEST');
 check(Array.isArray(meetingDates)&&meetingDates.some(d=>d.date===input.date&&weekend(d.meeting_type)),'WEEKEND_DATE_REQUIRED');
 const topic=state.topics.find(x=>x.number===input.topic_number),old=state.assignments.find(x=>x.date===input.date);
 check(topic&&topic.active,'INACTIVE_OR_UNKNOWN_TOPIC');
 check(!input.title||titleMatches(input.title,topic.title),'TITLE_NUMBER_MISMATCH');
 const name=norm(input.speaker_name),congregation=norm(input.congregation),status=input.status??'SCHEDULED';
 check(str(name)&&str(congregation)&&['SCHEDULED','HELD','CANCELLED'].includes(status),'INVALID_TALK_INPUT');
 const next=clone(state);let speakerId,kind;
 if(speakerSelection?.kind==='LOCAL'){
  kind='LOCAL';speakerId=speakerSelection.id;
  check(Array.isArray(people)&&people.some(p=>p.person_id===speakerId&&norm(p.display_name)===name),'LOCAL_SPEAKER_MISMATCH');
 }else{
  kind='EXTERNAL';speakerId=speakerSelection?.id;
  check(id(speakerId),'EXPLICIT_SPEAKER_SELECTION_REQUIRED');
  const existing=state.speakers.find(s=>s.speaker_id===speakerId);
  if(existing)check((speakerSelection.kind==='EXISTING'||(speakerSelection.kind==='NEW'&&speakerSelection.confirmNew===true&&state.history.some(h=>h.operation_id===operationId&&h.speaker_id===speakerId)))&&key(existing)===key({name,congregation}),'EXTERNAL_SPEAKER_MISMATCH');
  else{check(speakerSelection.kind==='NEW'&&speakerSelection.confirmNew===true,'NEW_SPEAKER_CONFIRMATION_REQUIRED');next.speakers.push({speaker_id:speakerId,name,congregation});}
 }
 const fields={date:input.date,topic_number:topic.number,title:topic.title,speaker_kind:kind,speaker_id:speakerId,speaker_name:name,congregation,status};
 const previous=state.history.find(h=>h.operation_id===operationId);
 if(previous){check(Object.entries(fields).every(([k,v])=>previous[k]===v)&&previous.revision===expectedRevision+1,'OPERATION_ID_CONFLICT');return {state:clone(state),result:'REPLAY',row:clone(previous)};}
 check((old?.revision??0)===expectedRevision,'STALE_TALK_REVISION');
 if(old&&Object.entries(fields).every(([k,v])=>old[k]===v))return {state:clone(state),result:'UNCHANGED',row:clone(old)};
 check(!old||confirmed===true,'DATE_REPLACEMENT_CONFIRMATION_REQUIRED');
 // A future schedule never becomes a held event solely because its date passed.
 const row={...fields,revision:expectedRevision+1,operation_id:operationId};
 next.assignments=next.assignments.filter(x=>x.date!==row.date).concat(row).sort((a,b)=>a.date.localeCompare(b.date));next.history.push(row);
 validateTalkState(next);return {state:next,result:old?'REPLACED':'ADDED',row:clone(row)};
}
export function talkReports(state){
 validateTalkState(state);
 const rows=state.assignments.filter(x=>x.status!=='CANCELLED').sort((a,b)=>a.date.localeCompare(b.date));
 const project=r=>({date:r.date,congregation:r.congregation,speaker_name:r.speaker_name,topic_number:r.topic_number,title:r.title,status:r.status});
 const summarize=items=>({scheduled:items.filter(x=>x.status==='SCHEDULED').length,held:items.filter(x=>x.status==='HELD').length,latest_held:items.filter(x=>x.status==='HELD').at(-1)?.date??null,dates:items.map(project)});
 return {topics:state.topics.map(t=>({...t,...summarize(rows.filter(x=>x.topic_number===t.number))})),speakers:state.speakers.map(s=>({...s,...summarize(rows.filter(x=>x.speaker_kind==='EXTERNAL'&&x.speaker_id===s.speaker_id))}))};
}
export function topicExcelRows(state,minSlots=20){
 check(Number.isSafeInteger(minSlots)&&minSlots>=20,'DATE_SLOT_MINIMUM');
 const reports=talkReports(state).topics,slots=Math.max(minSlots,...reports.map(t=>t.dates.length));
 return {slots,rows:reports.map(t=>[t.number,t.title,t.active?'사용':'미사용',...Array.from({length:slots},(_,i)=>t.dates[i]?.date??'')])};
}
// Horizontal guide/sound worksheets -> existing normalized appointment rows.
// Blank duty cells mean unassigned, never a made-up member. All-blank rows
// are blocked to avoid silent deletion; explicit whole-date clearing is separate.
export function expandDutyRows(rows,scope,{people,meetingDates,resolveName}={}){
 const roles=DUTIES[scope];check(roles&&Array.isArray(rows)&&Array.isArray(people)&&Array.isArray(meetingDates),'INVALID_DUTY_WORKBOOK');
 const dates=new Set(),result=[];
 for(const [i,r] of rows.entries()){
  check(date(r.date)&&!dates.has(r.date),'DUPLICATE_OR_INVALID_DUTY_DATE');dates.add(r.date);
  const existing=meetingDates.find(d=>d.date===r.date),type=r.meeting_type;
  check(weekday(type)||weekend(type),'UNKNOWN_MEETING_TYPE');
  if(existing)check((weekday(type)&&weekday(existing.meeting_type))||(weekend(type)&&weekend(existing.meeting_type)),'MEETING_TYPE_CONFLICT');
  const meeting_type=existing?.meeting_type??(weekday(type)?'평일 집회':'주말 집회');
  check(roles.some(role=>norm(r[role])),'EMPTY_DUTY_DATE_REVIEW_REQUIRED');
  for(const [j,role] of roles.entries()){
   for(const value of String(r[role]??'').split(/\r?\n/).map(norm).filter(Boolean)){
   const annotated=/^(.+) \[([A-Za-z0-9_-]{1,120})\]$/.exec(value),name=annotated?annotated[1]:value;
   const matches=people.filter(p=>norm(p.display_name)===name);
   const selected=annotated?matches.find(p=>p.person_id===annotated[2]):matches.length===1?matches[0]:matches.find(p=>p.person_id===resolveName?.({date:r.date,role,name,candidates:matches.map(clone)}));
   check(selected&&id(selected.person_id),'UNRESOLVED_MEMBER: '+name);
   result.push({date:r.date,meeting_type,person_id:selected.person_id,assignment_text:role,source_row:i+2,source_column:j+3});
   }
  }
 }
 return result;
}
