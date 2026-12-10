// One official input family, no database I/O. Six stable v1 source sheets,
// dedicated talk and membership scopes. Do not treat input as a full backup.
import {validateCatalog,validateTalkState,emptyTalkState,planTalkChange} from './public-talk-db-candidate.mjs';
export const TALK_INPUT_SCHEMA='atasst-public-talk-input-xlsx-v1';
export const TALK_SPECS=Object.freeze([
 ['공개 강연 제목','topics',['number','title','active']],
 ['외부 연사','speakers',['speaker_id','name','congregation']],
 ['공개 강연 일정','assignments',['date','topic_number','speaker_kind','speaker_id','speaker_name','congregation','status']]
]);
const check=(v,c)=>{if(!v)throw Error(c)},same=(a,b)=>JSON.stringify(a)===JSON.stringify(b),id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
const str=(x,n=200)=>typeof x==='string'&&x.length>0&&x.length<=n&&x.trim()===x;
const date=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
const int=x=>typeof x==='string'&&/^(0|[1-9]\d*)$/.test(x)&&Number.isSafeInteger(Number(x));
const norm=x=>String(x??'').normalize('NFC').trim().replace(/\s+/g,' ');
const weekend=t=>['주말','주말 집회','공개 강연','공개 강연 및 파수대 연구','WEEKEND','특별 강연','순회 방문 공개 강연'].includes(t);
const clone=x=>structuredClone(x);
export function officialInputRegistry(intake=globalThis.AtSourceIntake105){
 check(intake?.PARTS?.length===6,'OFFICIAL_INPUT_SOURCE_REGISTRY');
 return [...intake.PARTS.map(p=>({id:p.id,filename:p.filename,schema:'atasst-initial-part-xlsx-v2'})),{id:'talk',filename:'05_공개강연.xlsx',schema:TALK_INPUT_SCHEMA},{id:'membership',filename:'06_소속이력.xlsx',schema:'atasst-membership-input-xlsx-v2'}];
}
export function exportOfficialInputTemplate(id,intake=globalThis.AtSourceIntake105){
 check(officialInputRegistry(intake).some(p=>p.id===id),'OFFICIAL_INPUT_SCOPE');
 if(id==='membership')return intake.exportMembershipInputTemplate();
 if(id!=='talk')return intake.exportInitialTemplate(id);
 return intake.workbook([['안내',[['schema',TALK_INPUT_SCHEMA],['spec_version','1.0'],['part','talk'],['주의','비공개 입력 전용 · 기존 이력 자동 삭제 금지 · 백업 파일 아님'],['topics','제목 목록은 1~194 완전 목록 · 최초 162개 사용 · TRUE/FALSE 텍스트'],['speakers','실제 확인된 외부 연사 ID · 이름과 회중 함께 확인'],['assignments','YYYY-MM-DD · LOCAL/EXTERNAL · SCHEDULED/HELD/CANCELLED · 실제 상태만 입력'],['review','기존 자료 변경은 별도 검토 · 강연 제목은 번호에서 조회 · 실시일은 자동 추정 금지'],...intake.inputGuideRows(TALK_SPECS,'talk')]],...TALK_SPECS.map(([name,key,cols])=>[name,[cols]])],{inputTemplate:true});
}
export async function readTalkInput({meta,partId,sheetNames,table}){
 check(partId==='talk'&&meta.schema===TALK_INPUT_SCHEMA&&meta.spec_version==='1.0'&&meta.part==='talk','TALK_INPUT_SCOPE');
 check(sheetNames.length===4&&['안내',...TALK_SPECS.map(x=>x[0])].every(n=>sheetNames.includes(n)),'TALK_INPUT_SHEETS');
 const out={schema:TALK_INPUT_SCHEMA,topics:[],speakers:[],assignments:[]};
 for(const [name,key,cols] of TALK_SPECS){
  const rows=await table(name),head=rows.find(r=>r.n===1)?.values??[];check(cols.every((c,i)=>head[i]===c)&&head.slice(cols.length).every(v=>!v),'TALK_INPUT_HEADER');
  out[key]=rows.filter(r=>r.n>1&&r.values.some(v=>v!==''&&v!==undefined)).map(({values})=>{check(values.slice(cols.length).every(v=>!v),'TALK_INPUT_EXTRA_COLUMN');const row=Object.fromEntries(cols.map((c,i)=>[c,values[i]??'']));
   if(key==='topics'){check(int(row.number)&&['TRUE','FALSE'].includes(row.active),'TALK_INPUT_TOPIC');row.number=Number(row.number);row.active=row.active==='TRUE';}
   if(key==='speakers')check(id(row.speaker_id)&&str(row.name)&&str(row.congregation),'TALK_INPUT_SPEAKER');
   if(key==='assignments'){check(date(row.date)&&int(row.topic_number)&&Number(row.topic_number)>=1&&Number(row.topic_number)<=194&&['LOCAL','EXTERNAL'].includes(row.speaker_kind)&&id(row.speaker_id)&&str(row.speaker_name)&&str(row.congregation)&&['SCHEDULED','HELD','CANCELLED'].includes(row.status),'TALK_INPUT_ASSIGNMENT');row.topic_number=Number(row.topic_number);}
   return row;});check(out[key].length<=(key==='topics'?194:1500),'TALK_INPUT_LIMIT');
 }
 if(out.topics.length)out.topics=validateCatalog(out.topics);
 check(new Set(out.speakers.map(s=>s.speaker_id)).size===out.speakers.length&&new Set(out.assignments.map(a=>a.date)).size===out.assignments.length,'TALK_INPUT_DUPLICATE');
 return out;
}
// Source verification and explicit review are prerequisites, not claims of
// authority. This plan never replaces a missing row or writes to Firestore.
export async function planTalkInput(candidate,{source,current=null,confirmed=false,operationId,decide=()=>false}={}){
 check(candidate?.schema===TALK_INPUT_SCHEMA&&confirmed===true&&id(operationId)&&operationId.length<=100&&Array.isArray(candidate.topics)&&Array.isArray(candidate.speakers)&&Array.isArray(candidate.assignments)&&candidate.speakers.length<=1500&&candidate.assignments.length<=1500,'TALK_INPUT_REVIEW_REQUIRED');
 check(Array.isArray(source?.people)&&Array.isArray(source?.meeting_dates),'TALK_INPUT_SOURCE_REQUIRED');
 check(new Set(candidate.speakers.map(s=>s.speaker_id)).size===candidate.speakers.length&&new Set(candidate.assignments.map(a=>a.date)).size===candidate.assignments.length,'TALK_INPUT_DUPLICATE');
 let state;
 if(current){validateTalkState(current);state=clone(current);if(candidate.topics.length)check(same(validateCatalog(candidate.topics),state.topics),'TALK_CATALOG_MIGRATION_REQUIRED');}
 else{const topics=validateCatalog(candidate.topics);check(topics.filter(t=>t.active).length===162,'INITIAL_CATALOG_MISMATCH');state=emptyTalkState(topics);}
 const speakerMap=new Map(state.speakers.map(s=>[s.speaker_id,s]));
 for(const row of candidate.speakers){
  check(id(row.speaker_id)&&str(row.name)&&str(row.congregation),'TALK_INPUT_SPEAKER');
  const old=speakerMap.get(row.speaker_id);
  if(old)check(old.name===row.name&&old.congregation===row.congregation,'TALK_INPUT_SPEAKER_CONFLICT');
  else{check(await decide({kind:'NEW_SPEAKER',row:clone(row)})===true,'TALK_INPUT_NEW_SPEAKER_REVIEW');const s={speaker_id:row.speaker_id,name:row.name,congregation:row.congregation};state.speakers.push(s);speakerMap.set(s.speaker_id,s);}
 }
 const decisions=[];
 for(const [i,row] of [...candidate.assignments].sort((a,b)=>a.date.localeCompare(b.date)).entries()){
  check(date(row.date)&&Number.isSafeInteger(row.topic_number)&&['LOCAL','EXTERNAL'].includes(row.speaker_kind)&&id(row.speaker_id)&&str(row.speaker_name)&&str(row.congregation)&&['SCHEDULED','HELD','CANCELLED'].includes(row.status),'TALK_INPUT_ASSIGNMENT');
  check(source.meeting_dates.some(d=>d.date===row.date&&weekend(d.meeting_type)),'TALK_INPUT_WEEKEND_DATE');
  if(row.speaker_kind==='LOCAL')check(source.people.some(p=>p.person_id===row.speaker_id&&norm(p.display_name)===norm(row.speaker_name)),'TALK_INPUT_LOCAL_ID');
  else{const s=speakerMap.get(row.speaker_id);check(s&&norm(s.name)===norm(row.speaker_name)&&norm(s.congregation)===norm(row.congregation),'TALK_INPUT_EXTERNAL_ID');}
  const old=state.assignments.find(a=>a.date===row.date);
  const exact=old&&['topic_number','speaker_kind','speaker_id','speaker_name','congregation','status'].every(k=>old[k]===row[k]);
  if(exact){decisions.push({date:row.date,result:'UNCHANGED'});continue;}
  check(old||row.status!=='CANCELLED','TALK_INPUT_CANCEL_UNKNOWN');
  if(await decide({kind:old?'CHANGE_ASSIGNMENT':'NEW_ASSIGNMENT',before:clone(old??null),row:clone(row)})!==true){decisions.push({date:row.date,result:'KEPT'});continue;}
  const result=planTalkChange(state,row,{meetingDates:source.meeting_dates,people:source.people,expectedRevision:old?.revision??0,operationId:operationId+'-'+i,confirmed:true,speakerSelection:{kind:row.speaker_kind==='LOCAL'?'LOCAL':'EXISTING',id:row.speaker_id}});
  state=result.state;decisions.push({date:row.date,result:result.result});
 }
 validateTalkState(state);
 return {schema:'atasst-talk-input-plan-v1',state,decisions,writes:0,operationalWriteAllowed:false};
}
// Reuse six existing sheet definitions without converting names or inventing
// IDs. Initial and additive update share the same file. Any changed identity
// is blocked for explicit review via the existing management workflows.
export async function planOfficialSourcePart(base,candidate,id,{intake=globalThis.AtSourceIntake105,initial=false}={}){
 check(intake.PARTS.some(p=>p.id===id)&&['atasst-initial-part-xlsx-v1','atasst-initial-part-xlsx-v2'].includes(candidate?.import_schema)&&candidate.part===id,'OFFICIAL_SOURCE_PART');
 const next=intake.mergeInitialPart(base??intake.blankInitialSource(),candidate,id);
 if(!initial){check(base,'OFFICIAL_SOURCE_BASE');const raw=await intake.envelope(next);return {data:JSON.parse(raw.payload_json),raw,writes:0};}
 return {data:next,writes:0};
}
