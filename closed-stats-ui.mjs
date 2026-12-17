/* Read-only candidate. No live activation until production authorization. */
import {closedPeriodReport,closedGroupReport,monthlyBounds} from './server/closed-statistics.mjs';
import {projectSparkClosed} from './attendance-spark-statistics-candidate.mjs';
const check=(ok,code)=>{if(!ok)throw Error(code);};
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
const displayCount=n=>n==null?'미수집':n+'명';
const fingerprint=rows=>JSON.stringify(rows.map(m=>[m.meeting_id,m.meeting_date,m.meeting_type,m.latest_finalized_revision_id??null]).sort((a,b)=>a[0].localeCompare(b[0])));
export function createClosedStatsReader({db,sdk,authorized,sparkReader=null}){
 const {collection,doc,query,where,getDocsFromServer,getDocFromServer}=sdk;
 const guard=()=>check(authorized(),'STATS_NOT_AUTHORIZED');
 const read=s=>{check(!s.metadata.fromCache&&!s.metadata.hasPendingWrites,'UNVERIFIED_READ');return s.exists()?s.data():null;};
 const list=async q=>{guard();const s=await getDocsFromServer(q);guard();check(!s.metadata.fromCache&&!s.metadata.hasPendingWrites,'UNVERIFIED_READ');return s.docs.map(x=>({id:x.id,data:read(x)}));};
 const meetings=async (from,to)=>(await list(query(collection(db,'attendanceMeetings'),where('meeting_date','>=',from),where('meeting_date','<=',to)))).map(x=>{check(x.id===x.data?.meeting_id,'MEETING_ID_MISMATCH');return x.data;});
 const get=async (...p)=>{guard();const s=await getDocFromServer(doc(db,...p));guard();return read(s);};
 // Opt-in only. Legacy readers do not silently accept unsupported records.
 async function project(m,v){
  if(v?.official_contract!=='spark-locked-v1')return {revision:v,items:null};
  check(typeof sparkReader?.readClosed==='function','SPARK_STATS_NOT_ENABLED');guard();
  const e=await sparkReader.readClosed({meetingId:m.meeting_id,revisionId:v.revision_id});guard();return projectSparkClosed(m,v,e);
 }
 async function period({from,to,view='all'}){
  const days=(Date.parse(to)-Date.parse(from))/86400000;check(Number.isInteger(days)&&days>=0&&days<=366,'PERIOD_LIMIT');const first=await meetings(from,to);check(first.length<=800,'PERIOD_TOO_LARGE');const pairs=[];
  for(const m of first){const rid=m.latest_finalized_revision_id;if(rid!=null){check(id(m.meeting_id)&&id(rid),'INVALID_FINALIZED_POINTER');const v=await get('attendanceMeetings',m.meeting_id,'attendanceRevisions',rid),p=await project(m,v);pairs.push({meeting:m,revision:p.revision});}else pairs.push({meeting:m,revision:null});}
  check(fingerprint(first)===fingerprint(await meetings(from,to)),'REPORT_CHANGED_RETRY');guard();return closedPeriodReport(pairs,{from,to,view});
 }
 async function group({meetingId,revisionId,groupId}){
  guard();check([meetingId,revisionId].every(id)&&typeof groupId==='string'&&groupId.length>0,'INVALID_GROUP_REQUEST');
  const m=await get('attendanceMeetings',meetingId);check(m?.latest_finalized_revision_id===revisionId,'REPORT_CHANGED_RETRY');
  const rev=await get('attendanceMeetings',meetingId,'attendanceRevisions',revisionId);check(rev?.state==='CLOSED','NOT_CLOSED');
  const p=await project(m,rev);
  const items=p.items??(await list(collection(db,'attendanceMeetings',meetingId,'attendanceRevisions',revisionId,'items'))).map(x=>{check(x.id===x.data?.participant_key,'ITEM_KEY_MISMATCH');return x.data;});
  const current=await get('attendanceMeetings',meetingId);check(current?.latest_finalized_revision_id===revisionId,'REPORT_CHANGED_RETRY');guard();return closedGroupReport(m,p.revision,items,groupId);
 }
 return {period,group};
}
export function createClosedStatsUI({make,button,authorized,reader,today,copy=text=>navigator.clipboard.writeText(text)}){
 let epoch=0;function clear(){epoch++;}
 function render(parent){
  const e=++epoch,wrap=make('section',undefined,'at-closed-stats'),live=()=>e===epoch&&authorized()&&wrap.isConnected;
  const controls=make('div',undefined,'real-quickbar'),month=make('input'),from=make('input'),to=make('input'),view=make('select'),out=make('div'),status=make('p','공식 CLOSED 기록만 조회','hint');status.setAttribute('role','status');
  month.type='month';month.value=today().slice(0,7);month.setAttribute('aria-label','통계 조회 월');for(const [el,label] of [[from,'통계 시작일'],[to,'통계 종료일']]){el.type='date';el.setAttribute('aria-label',label);}const setMonth=()=>{const x=monthlyBounds(month.value);from.value=x.from;to.value=x.to;};setMonth();month.onchange=()=>{try{setMonth();}catch{status.textContent='월을 선택하세요.';}};
  view.setAttribute('aria-label','통계 대상');for(const [v,label] of [['all','임시 참석 포함'],['regular','정규 성원만']]){const opt=make('option',label);opt.value=v;view.append(opt);}let request=0;
  const search=button('통계 조회',async()=>{const q=++request;out.replaceChildren();status.textContent='서버 확인 중';search.disabled=true;try{const r=await reader.period({from:from.value,to:to.value,view:view.value});if(!live()||q!==request)return;status.textContent='서버 확인 완료 · CLOSED '+r.meetingCount+'건';out.append(make('p','평일 '+r.weekday+'회 · 주말 '+r.weekend+'회 · 기타 '+r.other+'회'),make('strong','총 참석 '+displayCount(r.total)+' · 평균 '+(r.average===null?'—':r.average.toFixed(1))+'명'),make('p','대면 '+displayCount(r.totals.in_person_count)+' · 줌 '+displayCount(r.totals.zoom_count)+' · 미참석 '+displayCount(r.totals.absent_count)));
   for(const row of r.records){const item=make('details');item.append(make('summary',row.meeting_date+' · '+row.meeting_type+' · '+displayCount(row.finalized_summary[r.view]?row.finalized_summary[r.view].in_person_count+row.finalized_summary[r.view].zoom_count:null)));const g=make('input');g.placeholder='집단 ID';g.setAttribute('aria-label','집단 ID '+row.meeting_date);const text=make('textarea');text.readOnly=true;text.rows=5;text.hidden=true;const info=make('p','','hint');let seq=0;const cb=button('보고서 복사',async()=>{if(!live()||text.hidden)return;try{await copy(text.value);if(live())info.textContent='복사 완료 · 직접 전달';}catch{if(live()){text.focus();text.select();info.textContent='직접 복사해 주세요.';}}});cb.disabled=true;
    const report=button('집단별 보고서',async()=>{const k=++seq;text.value='';text.hidden=true;cb.disabled=true;info.textContent='조회 중';try{const x=await reader.group({meetingId:row.meeting_id,revisionId:row.revision_id,groupId:g.value.trim()});if(!live()||q!==request||k!==seq)return;text.value=x.text;text.hidden=false;cb.disabled=false;info.textContent='집회 당시 집단 기준';}catch{if(live()&&q===request&&k===seq)info.textContent='집단 보고서 확인 실패';}});g.oninput=()=>{seq++;text.value='';text.hidden=true;cb.disabled=true;};item.append(g,report,text,cb,info);out.append(item);}
  }catch{if(live()&&q===request)status.textContent='통계 확인 실패 · 이전 결과 표시 안 함';}finally{if(live()&&q===request)search.disabled=false;}});
  controls.append(month,from,to,view,search);wrap.append(controls,status,out);parent.append(wrap);
 }
 return {clear,render};
}
