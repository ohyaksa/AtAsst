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

// Local-only standard input desk, usable without a registration writer or
// new Firestore permissions. Structural validation is NOT registration
// readiness. Never retain parsed personal data, upload or invoke a save.
export function renderOfficialInputDesk(parent,{make,button,authorized,stillCurrent=()=>true,intake=globalThis.AtSourceIntake105,readState=null,checkRole=null,today=()=>new Date(Date.now()+9*3600000).toISOString().slice(0,10)}={}){
 const box=make('section'),status=make('p','파일별 형식 검사 · 서버 저장 없음','hint');
 box.dataset.officialInputDesk='true';
 const registry=officialInputRegistry(intake),inputs=new Map();let version=0,busy=false;
 const summary=make('p','8종 파일을 선택하면 연계 검사를 진행할 수 있습니다.','hint');
 summary.dataset.officialLinkage='true';
 const parse=async(p,selected)=>{
  check(selected&&/\.xlsx$/i.test(selected.name)&&selected.size>0&&selected.size<=8*1024*1024,'OFFICIAL_FILE_SIZE');
  const bytes=await selected.arrayBuffer();
  const data=p.id==='talk'?await intake.readXlsx(bytes,'talk',{officialTalk:true}):p.id==='membership'?await intake.readXlsx(bytes,null,{membershipEvidence:true}):await intake.readXlsx(bytes,p.id,{officialSourcePart:true});
  check(p.id==='talk'?data.schema===TALK_INPUT_SCHEMA:p.id==='membership'?data.schema==='atasst-membership-input-xlsx-v2':data.import_schema===p.schema&&data.part===p.id,'OFFICIAL_FILE_VERSION');
  return data;
 };
 let linkage=null;
 const update=()=>{if(linkage)linkage.disabled=busy||inputs.size!==registry.length||[...inputs.values()].some(x=>!['FORMAT_OK','EMPTY_TEMPLATE'].includes(x.result.dataset.state));};
 const active=()=>box.isConnected&&authorized()&&stillCurrent();
 box.append(make('h4','표준 Excel 8종 · 양식 및 파일 검사'),make('p','현재 표준 입력양식 다운로드. 각 파일의 구조를 기기에서만 확인합니다. 8종 연계 검증, 기존 자료 대조 및 실제 등록은 별도 절차입니다.','hint'));
 for(const p of registry){
  const row=make('div'),label=make('label',p.filename),file=make('input'),result=make('p','선택 전','hint');let generation=0;
  row.dataset.officialInputScope=p.id;result.dataset.officialInputResult=p.id;
  file.type='file';file.accept='.xlsx';file.setAttribute('aria-label','표준 파일 검사 '+p.id);
  const download=button('표준 양식 다운로드',()=>{
   if(!active())return;
   try{const blob=exportOfficialInputTemplate(p.id,intake);if(!active())return;
    const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=p.filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
    status.textContent='양식 다운로드 요청 완료 · 기기 저장 여부 확인';
   }catch{if(active())status.textContent='양식 생성 실패';}
  });
  inputs.set(p.id,{file,result});
  file.onchange=async()=>{
   version++;summary.textContent='선택 변경 · 8종 연계 검사 필요';delete summary.dataset.state;
   const n=++generation,selected=file.files?.[0],current=()=>active()&&generation===n&&file.files?.[0]===selected;
   if(!active())return;
   result.textContent='선택 전';delete result.dataset.state;
   update();if(!selected)return;
   result.textContent='파일 검사 중';
   try{
    const data=await parse(p,selected);if(!current())return;
    const groups=p.id==='talk'?[data.topics,data.speakers,data.assignments]:p.id==='membership'?Object.values(data.evidence):intake.PARTS.find(x=>x.id===p.id).keys.map(k=>data[k]);
    check(groups.every(Array.isArray),'OFFICIAL_FILE_ROWS');
    const count=groups.reduce((sum,rows)=>sum+rows.length,0);
    result.dataset.state=count?'FORMAT_OK':'EMPTY_TEMPLATE';
    result.textContent=count?'파일 형식 확인 · 입력 행 '+count+'개 · 등록 전 연계 검증 필요':'빈 표준양식 확인 · 등록할 자료 없음';
   }catch{if(current()){result.dataset.state='BLOCKED';result.textContent='파일 형식 또는 버전 불일치 · 현재 표준양식을 확인하세요.';}}finally{if(current())update();}
  };
  row.append(label,download,file,result);box.append(row);
 }
 if(typeof readState==='function'&&typeof checkRole==='function'){
  linkage=button('8종 자료 연계 검사',async()=>{
   if(!active()||busy||linkage.disabled)return;
   const n=version,current=()=>active()&&version===n;
   busy=true;update();summary.textContent='서버 원본 및 파일 간 연결 검사 중';delete summary.dataset.state;
   try{
    await checkRole();if(!current())return;
    const before=await readState();if(!current())return;
    check(before?.data&&before.raw&&before.revision>=1,'FIRST_INPUT_SOURCE_REQUIRED');
    const rows={};for(const p of registry){rows[p.id]=await parse(p,inputs.get(p.id).file.files?.[0]);if(!current())return;}
    const {previewFirstInputLinkage}=await import('./atasst-first-registration-candidate.mjs');if(!current())return;
    const {talk,membership,...parts}=rows;
    const report=await previewFirstInputLinkage({sourceState:before,parts,talk,membership,referenceDay:today(),operationId:crypto.randomUUID(),confirmed:true,intake});if(!current())return;
    const after=await readState();if(!current())return;await checkRole();if(!current())return;
    check(after.sha256===before.sha256&&after.revision===before.revision,'FIRST_INPUT_SOURCE_CHANGED');
    summary.dataset.state='LINKAGE_OK';
    const c=report.counts;summary.textContent='자료 연계 확인 · 성원 '+c.people+'명 · 차량 '+c.vehicles+'건 · 집회일 '+c.meetings+'건 · 임명 '+c.appointments+'건 · 좌석 '+c.seats+'개 · 강연 '+c.talks+'건 · 소속이력 '+c.memberships+'건 · 실제 계정·등록 권한 미검증 · 서버 저장 없음';
   }catch{if(current()){summary.dataset.state='BLOCKAGE';summary.textContent='연계 확인 실패 · 기존 원본, 성원 ID, 집회일, 강연 및 소속이력 자료를 확인하세요. 서버 저장 없음';}}
   finally{busy=false;if(active())update();}
  });box.append(linkage,summary);update();
 }
 box.append(status);parent.append(box);return box;
}
