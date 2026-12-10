/* AtAsst 103: authenticated source migration review; no operational writes, no localStorage, no embedded roster. */
(function(root){"use strict";
 const PATH=["migrationSources","seatattend-v0292-103"], SCHEMA="atasst-private-source-v1";
 const assert=(x)=>{if(!x)throw Error("SOURCE_INVALID");};
 const id=x=>typeof x==="string"&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
 const str=(x,n=200)=>typeof x==="string"&&x.length>0&&x.length<=n;
 const date=x=>typeof x==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(x);
 const referenceLimit=root.location?.hostname==="127.0.0.1"&&root.document?.documentElement?.hasAttribute("data-reference-excel-lab")?2097152:262143;
 async function decode(doc,limit=referenceLimit){
  assert(doc?.schema===SCHEMA&&typeof doc.payload_json==="string"&&/^[a-f0-9]{64}$/.test(doc.sha256));
  const bytes=new TextEncoder().encode(doc.payload_json);assert(bytes.length<=limit);
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),b=>b.toString(16).padStart(2,"0")).join("");assert(hash===doc.sha256);
  const v=JSON.parse(doc.payload_json);assert(v.schema===SCHEMA&&Array.isArray(v.people)&&v.people.length>0&&v.people.length<=150&&Array.isArray(v.vehicles)&&Array.isArray(v.appointments)&&Array.isArray(v.meeting_dates)&&Array.isArray(v.seats));
  const people=new Set();for(const p of v.people){assert(id(p.person_id)&&str(p.display_name,60)&&["남자","여자"].includes(p.gender)&&id(p.group_id)&&str(p.group_name,60)&&!people.has(p.person_id));people.add(p.person_id);}
  for(const x of v.vehicles){assert(people.has(x.person_id)&&/^\d{4}$/.test(x.plate_last4));for(const k of ["color","vehicle_type","manufacturer","model"])assert(x[k]===undefined||typeof x[k]==="string");assert(!x.vehicle_type||["승용차","SUV","트럭","기타"].includes(x.vehicle_type));}
  for(const x of v.appointments)assert(people.has(x.person_id)&&date(x.date)&&str(x.assignment_text,2000));
  const seats=new Set();for(const x of v.seats){assert(id(x.seat_id)&&!seats.has(x.seat_id)&&["left","center","right","stage","podium","auxpodium","sound","mic","attendant","eldersOther"].includes(x.kind)&&str(x.label,100)&&Number.isInteger(x.source_row)&&x.source_row>0&&x.source_row<=100&&Number.isInteger(x.source_col)&&x.source_col>0&&x.source_col<=100&&Number.isInteger(x.source_col_span)&&x.source_col_span>0&&x.source_col_span<=10);seats.add(x.seat_id);}
  for(const kind of ["left","center","right"])assert(v.seats.some(x=>x.kind===kind));
  return v;
 }
 function vehicleMatches(vehicles,query){const q=String(query??"").normalize("NFC").toLowerCase().replace(/\s/g,"");if(!q)return null;const numeric=/^\d+$/.test(q);if(numeric&&(q.length<2||q.length>4))return null;return vehicles.filter(v=>numeric?String(v.plate_last4).includes(q):["color","vehicle_type","manufacturer","model"].some(k=>String(v[k]??"").normalize("NFC").toLowerCase().replace(/\s/g,"").includes(q)));}
 const sort=(a,b)=>a.display_name.localeCompare(b.display_name,"ko")||a.person_id.localeCompare(b.person_id);
 // Keep the physical source order: row ascending, column ascending, same kind only.
 function seatSequence(seats,startId){
  const start=seats.find(s=>s.seat_id===startId);if(!start)return [];
  const ordered=seats.filter(s=>s.kind===start.kind).sort((a,b)=>a.source_row-b.source_row||a.source_col-b.source_col||a.seat_id.localeCompare(b.seat_id));
  return ordered.slice(ordered.findIndex(s=>s.seat_id===startId)).map(s=>s.seat_id);
 }
 function nextVacant(sequence,cursor,assignments){
  const occupied=new Set(assignments.values());for(let i=cursor;i<sequence.length;i++)if(!occupied.has(sequence[i]))return {id:sequence[i],index:i};return null;
 }
 // Mode 2: absence can be explicitly selected or confirmed for the entire unchecked roster.
 function mode2Unselected(people,assignments){return people.filter(p=>!assignments.has(p.person_id)).map(p=>p.person_id);}
 function mode2Complete(people,assignments,consent){
  const missing=mode2Unselected(people,assignments);
  if(missing.length&&!consent)return null;
  const result=new Map(assignments);for(const id of missing)result.set(id,"ABSENT");return result;
 }
 function mode2NameToggle(assignments,id){
  if(assignments.get(id)==="ABSENT")assignments.delete(id);else assignments.set(id,"ABSENT");
 }
 function appointmentRole(text){const v=String(text??"").trim().replace(/[\s·]/g,"");return ["실내안내","실내안내인","청중석안내","청중석안내인"].includes(v)?"inside":["출입안내","출입안내인","출입구안내","출입구안내인"].includes(v)?"entrance":null;}
 const SOUND_ROLES=Object.freeze(["PC","앰프","노트","주마이크","청중마이크 1","청중마이크 2"]);
 function soundRole(text){
  const v=String(text??"").trim().replace(/[ \t·]/g,"").replace(/^확성부[:：]?/,"").toUpperCase();
  return SOUND_ROLES.find(label=>label.replace(/ /g,"").toUpperCase()===v)??null;
 }

 // AT-1004-TO-12011-010. Presentation order only; raw rows and IDs stay unchanged.
 const appointmentType=t=>{const v=String(t??"").normalize("NFC").trim();return /평일|주간 집회|MIDWEEK|WEEKDAY/i.test(v)?"weekday":/주말|공개 강연|WEEKEND|특별 강연/i.test(v)?"weekend":"unknown";};
 function appointmentOrderInfo(row){
  const raw=String(row.assignment_text??"").normalize("NFC").trim(),v=raw.replace(/\s+/g," ").replace(/[‐‑‒–—―]/g,"-"),compact=v.replace(/[\s·:：()\-]/g,""),type=appointmentType(row.meeting_type);
  const guide=appointmentRole(raw),sound=soundRole(raw);
  if(guide)return {kind:"duty",rank:[800,guide==="inside"?0:1,0],known:true};
  if(sound)return {kind:"duty",rank:[810,SOUND_ROLES.indexOf(sound),0],known:true};
  const ordinal=/^([1-9]\d*)[.)]\s*(.+)$/.exec(v),body=ordinal?ordinal[2]:v,c=body.replace(/[\s·:：()\-]/g,""),number=ordinal&&Number.isSafeInteger(Number(ordinal[1]))?Number(ordinal[1]):null;
  const result=(rank,known=true)=>({kind:"program",rank,known,ordinal:number});
  if(/^(?:(?:주간|평일|주말)집회)?사회자?$/.test(compact)||compact==="공개강연사회자")return result([0,0,0]);
  if(/^(?:시작기도|기도시작|개회기도)$/.test(compact))return result([10,0,0]);
  if(/^(?:마침기도|맺음말기도|기도맺음말|기도마침|폐회기도|끝기도)$/.test(compact))return result([700,0,0]);
  if(type==="weekday"){
   if(/^성경에담긴보물(?:연설)?$/.test(c))return result([20,0,0]);
   if(c==="영적보물찾기")return result([30,0,0]);
   if(/^성경낭독(?:학생)?$/.test(c))return result([40,0,0]);
   const student=/^학생\s*과제\s*([1-9]\d*)\s*(?:[-:：]\s*)?(전도인|학생|보조자|보조)?$/.exec(body);
   if(student&&Number.isSafeInteger(Number(student[1])))return result([50,Number(student[1]),/^보조/.test(student[2]??"")?1:0]);
   const program=/^프로그램\s*([1-9]\d*)$/.exec(body);
   if(program&&Number.isSafeInteger(Number(program[1])))return result([60,Number(program[1]),0]);
   if(/^회중성서연구사회자?$/.test(c))return result([70,0,0]);
   if(/^회중성서연구낭독자?$/.test(c))return result([70,0,1]);
  }
  if(type==="weekend"){
   if(/^(?:공개강연(?:연사|연설자)?)(?:\([^)]*\))?$/.test(body.replace(/\s/g,"")))return result([20,0,0]);
   if(/^(?:파수대연구|파수대)사회자?$/.test(c))return result([30,0,0]);
   if(/^(?:파수대연구|파수대)낭독자?$/.test(c))return result([30,0,1]);
  }
  // Unknown special/visit roles are preserved and flagged rather than guessed.
  return result([600,number??0,0],false);
 }
 function appointmentOrderPlan(rows){
  const grouped=new Map();
  for(const [index,row] of rows.entries()){const k=JSON.stringify([row.date,row.meeting_type??""]),g=grouped.get(k)??[];g.push({row,index,info:appointmentOrderInfo(row)});grouped.set(k,g);}
  const result=[],unresolved=[];
  for(const [,g] of [...grouped].sort(([a],[b])=>a.localeCompare(b))){
   // Use explicit printed numbers only when ALL middle roles have them.
   const middle=g.filter(x=>x.info.kind==="program"&&x.info.rank[0]>10&&x.info.rank[0]<700);
   const numbered=middle.length>0&&middle.every(x=>Number.isSafeInteger(x.info.ordinal)&&x.info.ordinal>0);
   const ranks=x=>numbered&&middle.includes(x)?[20,x.info.ordinal,x.info.rank[2]]:x.info.rank;
   g.sort((a,b)=>{const x=ranks(a),y=ranks(b);return x[0]-y[0]||x[1]-y[1]||x[2]-y[2]||a.index-b.index;});
   for(const x of g){result.push(x.row);if(!x.info.known&&!(numbered&&middle.includes(x)))unresolved.push(x.row);}
  }
  return {rows:result,unresolved};
 }
 const sortAppointmentRows=rows=>appointmentOrderPlan(rows).rows;
 function monthEnd(day){const [y,m,d]=day.split("-").map(Number),last=new Date(Date.UTC(y,m+1,0)).getUTCDate();return new Date(Date.UTC(y,m,Math.min(d,last))).toISOString().slice(0,10);}
 // Count distinct duties across the whole date, not the current filter, name or section.
 function multipleAppointments(rows){
  const groups=new Map();
  for(const a of rows){if(!id(a.person_id)||!date(a.date)||!str(a.assignment_text))continue;const k=JSON.stringify([a.date,a.person_id]),duties=groups.get(k)??new Set();duties.add(a.assignment_text);groups.set(k,duties);}
  return groups;
 }
 function appendAppointmentBadge(parent,{index,day,personId,name,make}){
  const duties=[...(index.get(JSON.stringify([day,personId]))??[])];
  if(duties.length<2)return;
  const wrap=make("span",undefined,"at-appointment-multiple"),b=make("button",String(duties.length),"at-appointment-multiple-badge"),detail=make("span",undefined,"at-appointment-multiple-detail");
  b.type="button";b.setAttribute("aria-label",name+" 당일 임명 "+duties.length+"건");b.setAttribute("aria-expanded","false");detail.hidden=true;
  detail.append(make("strong",name+" · 당일 임명 "+duties.length+"건"));
  for(const duty of duties)detail.append(make("span",duty));
  b.onclick=()=>{detail.hidden=!detail.hidden;b.setAttribute("aria-expanded",String(!detail.hidden));};
  wrap.append(b,detail);parent.append(wrap);
 }
 function appointmentPlan(source,day,month=null){const key=x=>JSON.stringify([x.date,x.meeting_type||""]),end=monthEnd(day);const dates=new Map([...source.meeting_dates,...source.appointments].filter(x=>month?x.date.startsWith(month+"-"):x.date>=day&&x.date<=end).map(x=>[key(x),x]));const ordered=[...dates.values()].sort((a,b)=>a.date.localeCompare(b.date)||String(a.meeting_type).localeCompare(String(b.meeting_type)));const type=x=>x.meeting_type==="평일 집회"?"weekday":["공개 강연","주말 집회","공개 강연 및 파수대 연구"].includes(x.meeting_type)?"weekend":null;const first=new Set(["weekday","weekend"].map(k=>ordered.find(x=>x.date>=day&&type(x)===k)).filter(Boolean).map(key));return ordered.map(d=>({date:d.date,meeting_type:d.meeting_type,open:first.has(key(d)),rows:sortAppointmentRows(source.appointments.filter(a=>key(a)===key(d)))}));}
 function todayFromSource(source,day){const types=[...new Set((source?.meeting_dates??[]).filter(x=>x.date===day&&typeof x.meeting_type==="string"&&x.meeting_type.trim()).map(x=>x.meeting_type.trim()))];return {state:types.length===1?"ONE":types.length>1?"AMBIGUOUS":"NONE",date:day,types};}
 // Display projection only: original independent input maps stay unchanged on mode entry.
 function projectModes(two,three,enabled=true){
  const m2=new Map(two),m3=new Map(three);
  if(enabled){for(const [p,v] of two)if(!three.has(p))m3.set(p,v);
   for(const [p,v] of three)m2.set(p,v==="ZOOM"||v==="ABSENT"?v:"IN_PERSON");}
  return {two:m2,three:m3};
 }
 function modePriority(modes){return [3,2,1].find(n=>modes.includes(n))??null;}
 function create({make,button,refresh,authorized,read,vibrate,onInput=()=>{},linked=()=>false,allowLinkedEdit=()=>true,displayOnly=false}){
  let source=null,sourceSha=null,epoch=0,state="idle",mode2=new Map(),mode3=new Map(),temp=[0,0],guest2=null,guest3=null,guestEdits=new Map(),picker=null,query="",vehicleQuery="",vehicleSearched=false,mode2Query="",mode2Pending=false,mode2Done=null,undo3=null,view3=null,view3Snapshot=null,live3=null,live2=null;
  const clear=()=>{epoch++;source=null;sourceSha=null;state="idle";mode2.clear();mode3.clear();temp=[0,0];guest2=null;guest3=null;guestEdits.clear();picker=null;query="";vehicleQuery="";vehicleSearched=false;mode2Query="";mode2Pending=false;mode2Done=null;undo3=null;view3=null;view3Snapshot=null;live3=null;live2=null;};
  const msg=(s)=>make("p",s,"hint");
  const allowed=()=>authorized()&&!!source;
  const update=()=>{if(authorized())refresh();};
  const pulse=k=>root.AtHaptic?.play(k);
  const warn=()=>pulse("warning");
  async function load(){if(displayOnly)return;if(!authorized()||state==="loading")return;clear();const e=epoch;state="loading";update();try{const raw=await read(PATH);if(e!==epoch||!authorized())return;const decoded=await decode(raw);if(e!==epoch||!authorized())return;source=decoded;sourceSha=raw.sha256;state="ready";}catch(err){if(e!==epoch||!authorized())return;source=null;state=err?.code==="permission-denied"?"denied":err?.message==="SOURCE_MISSING"?"missing":"error";}update();}
  function setDayDisplay(view){if(!displayOnly||!authorized()||!view?.display||!Array.isArray(view.display.people)||!Array.isArray(view.display.seats))throw Error("DAY_DISPLAY_REQUIRED");clear();source=view.display;sourceSha=view.sourceSha;state="ready";}
  function gate(parent){if(!authorized()){parent.append(msg("실제 개인정보는 등록된 관리자 로그인 후에만 조회할 수 있습니다."));return false;}if(state==="ready"&&source)return true;parent.append(msg(({idle:"로그인 후 실제 원본 명단을 자동으로 불러옵니다.",loading:"서버 원본 확인 중",denied:"Firebase 원본 읽기 권한이 아직 활성화되지 않았습니다.",missing:"Firebase에 이관 원본이 아직 등록되지 않았습니다.",error:"원본 검증 실패 · 데이터 표시 차단"})[state]));const b=button(state==="loading"?"확인 중":"서버 자료 다시 확인",load);b.disabled=state==="loading";parent.append(b);return false;}
  function summary(parent,arr){const t=make("div",undefined,"at-mode1-total");t.setAttribute("aria-live","polite");t.append(make("strong","대면 "+arr[0]+"명"),make("strong","줌 "+arr[1]+"명"),make("strong","총 참석 "+(arr[0]+arr[1])+"명"));parent.append(t);return t;}
  function counters(parent,values,labels,onchange){const grid=make("div",undefined,"at-mode1-grid at-temp-grid");for(let i=0;i<labels.length;i++){const label=labels[i],card=make("div",undefined,"at-count-card"),title=make("strong",label,"at-count-label"),input=make("input",undefined,"at-count-value"),steps=make("div",undefined,"at-count-steps");input.type="number";input.inputMode="numeric";input.min="0";input.max="9999";input.step="1";input.value=values[i];input.setAttribute("aria-label",label);const set=n=>{if(!allowed())return;values[i]=n;input.value=String(n);onchange();};input.oninput=()=>{if(/^\d+$/.test(input.value)&&Number(input.value)<=9999)set(Number(input.value));};input.onchange=()=>{if(!/^\d+$/.test(input.value)||Number(input.value)>9999)warn();input.value=values[i];};for(const delta of [-1,1]){const b=button(delta===1?"+":"−",()=>{if(!allowed())return;const n=Math.max(0,Math.min(9999,values[i]+delta));if(n===values[i]){warn();root.AtMode1Feedback?.finish(b,"limit");return;}set(n);vibrate(delta);root.AtMode1Feedback?.finish(b,"success");});b.className="at-round-step";b.dataset.step=String(delta);b.setAttribute("aria-label",label+(delta===1?" 증가":" 감소"));root.AtMode1Feedback?.bind(b);steps.append(b);}card.append(title,input,steps);grid.append(card);}parent.append(grid);}
  const projection=()=>projectModes(mode2,mode3,linked());
  // An explicit lower-priority change requires confirmation. Connected cross-mode mutations stay
  // blocked until there is an atomic server operation for both independent records.
  function setMode2(pid,value){
   const upper=mode3.get(pid),upperStatus=upper==="ZOOM"||upper==="ABSENT"?upper:upper?"IN_PERSON":null;
   if(linked()&&upperStatus&&value!==upperStatus){
    warn();if(!allowLinkedEdit()){root.alert("서버 연결 중에는 모드 3에서 우선 기록을 수정해 주세요.");return false;}
    if(!root.confirm("모드 3에 우선 기록이 있습니다. 기존 좌석 또는 참석 상태를 해제하고 모드 2에서 변경할까요?"))return false;
    mode3.delete(pid);undo3=null;onInput(3);
   }
   if(value==null)mode2.delete(pid);else mode2.set(pid,value);return true;
  }
  const guestCategories=["순감부부","전파자학교학생","공강연사","타회중 방문","관심자","기타"];
  const guestSum=details=>details?details.reduce((a,v,i)=>(a[i%2]+=v,a),[0,0]):null;
  function guestEditor(n,onchange){
   const wrapper=make("details",undefined,"real-guest-editor"),heading=make("summary"),status=make("p",undefined,"hint"),fields=make("div",undefined,"real-guest-fields"),actions=make("div",undefined,"real-quickbar");
   wrapper.dataset.guestMode=String(n);wrapper.append(heading,status,fields,actions);
   const stored=()=>n===2?guest2:guest3;
   const base=()=>guestEdits.get(n)??stored()??Array(12).fill(0);
   const inputs=[];
   function show(){const v=stored(),a=guestSum(v),pending=guestEdits.has(n);heading.textContent="임시 참석자 6종 · "+(a?"대면 "+a[0]+" / 줌 "+a[1]:"미분류");status.textContent=pending?"편집 중 · 아래 적용 버튼을 눌러야 저장 대상이 됩니다.":v?"분류 수량 확인됨 · 저장 버튼으로 서버 반영":"미확인 · 0명인 경우에도 직접 적용해야 합니다.";}
   fields.append(make("strong","분류"),make("strong","대면"),make("strong","줌"));
   for(const [i,label] of guestCategories.entries()){fields.append(make("span",label));for(const k of [0,1]){const idx=i*2+k,input=make("input");input.type="number";input.inputMode="numeric";input.min="0";input.max="9999";input.step="1";input.value=String(base()[idx]);input.setAttribute("aria-label",label+" "+(k===0?"대면":"줌"));input.dataset.guestIndex=String(idx);input.oninput=()=>{if(!allowed())return;const values=Array.from(base());values[idx]=/^\d+$/.test(input.value)&&Number(input.value)<=9999?Number(input.value):null;guestEdits.set(n,values);show();onInput(n);};inputs.push(input);fields.append(input);}}
   const apply=button("6종 입력 적용",()=>{if(!allowed())return;const v=base();if(v.length!==12||!v.every(x=>Number.isSafeInteger(x)&&x>=0&&x<=9999)||guestSum(v).some(x=>x>9999)){warn();status.textContent="수량 입력 오류 · 0~9999 정수만 허용";return;}
    const totals=guestSum(v);if(n===2&&(totals[0]!==temp[0]||totals[1]!==temp[1])&&(temp[0]||temp[1])&&!root.confirm("기존 임시 참석 합계 "+temp.join(" / ")+" → "+totals.join(" / ")+"로 변경할까요?"))return;
    if(!stored()&&!totals.some(Boolean)&&!root.confirm("임시 참석자 6종 모두 0명으로 확인할까요?"))return;
    if(n===2){guest2=[...v];temp.splice(0,2,...totals);}else guest3=[...v];guestEdits.delete(n);show();onchange();pulse("success");onInput(n);});
   const cancel=button("편집 취소",()=>{if(!allowed())return;guestEdits.delete(n);sync();onInput(n);});actions.append(apply,cancel);
   function sync(){const v=base();for(let i=0;i<inputs.length;i++)inputs[i].value=v[i]===null?"":String(v[i]);show();}
   sync();if(guestEdits.has(n))wrapper.open=true;return {wrapper,sync};
  }
  function renderMode2(parent){if(!gate(parent))return;
   const shown=()=>projection().two;
   parent.append(msg("이름 터치: 미참석 / 다시 터치: 미선택"));
   const total=make("div"),tools=make("div",undefined,"real-quickbar"),search=make("input"),pending=make("button","미선택만");
   search.type="search";search.placeholder="이름 검색";search.value=mode2Query;search.setAttribute("aria-label","모드 2 이름 검색");
   pending.type="button";pending.setAttribute("aria-pressed",String(mode2Pending));
   const list=make("div",undefined,"real-mode2-groups"),jump=make("div",undefined,"real-group-jump");tools.append(search,pending);parent.append(total,tools,jump,list);
   const finishBar=make("div",undefined,"real-mode2-finish"),finishStatus=make("p",undefined,"hint");
   finishStatus.setAttribute("aria-live","polite");
   const finish=button("카운팅 완료하기",()=>{
    if(!allowed()||mode2Done)return;
    const missing=mode2Unselected(source.people,shown());
    if(missing.length){warn();if(!root.confirm("아직 대면·줌 버튼을 선택하지 않고 미참석도 선택하지 않은 성원이 "+missing.length+"명입니다.\n이 성원들을 모두 미참석으로 처리하고 카운팅을 완료하시겠습니까?"))return;}
    for(const id of missing)mode2.set(id,"ABSENT");mode2Done=new Map(shown());
    mode2Query="";search.value="";mode2Pending=false;pending.setAttribute("aria-pressed","false");names();totals();pulse("success");onInput();
   });
   function totals(){const visible=shown();
    if(mode2Done&&(visible.size!==mode2Done.size||[...mode2Done].some(([id,status])=>visible.get(id)!==status)))mode2Done=null;
    const a=[...visible.values()];const f=a.filter(x=>x==="IN_PERSON").length,z=a.filter(x=>x==="ZOOM").length;const missing=mode2Unselected(source.people,shown()).length;
    total.replaceChildren();summary(total,[f+temp[0],z+temp[1]]);total.append(msg("정규 대면 "+f+"명 · 줌 "+z+"명 · 미참석 "+a.filter(x=>x==="ABSENT").length+"명 · 미선택 "+missing+"명"));
    finish.textContent=mode2Done?"카운팅 완료":"카운팅 완료하기";finish.disabled=!!mode2Done;finishStatus.textContent=mode2Done?"화면 집계 완료 · 수정 시 완료 상태 해제 · 서버 저장 아님":"미선택 "+missing+"명 · 완료 시 미참석 확인";
   }
   function attendanceIcon(status){
    const ns="http://www.w3.org/2000/svg",svg=document.createElementNS(ns,"svg");svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("aria-hidden","true");svg.setAttribute("fill","none");svg.setAttribute("stroke","currentColor");svg.setAttribute("stroke-width","2");svg.setAttribute("stroke-linecap","round");svg.setAttribute("stroke-linejoin","round");svg.classList.add("real-attendance-icon");
    const shape=(tag,attrs)=>{const e=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);svg.append(e);};
    if(status==="IN_PERSON"){svg.dataset.symbol="in-person";shape("circle",{cx:12,cy:7,r:3});shape("path",{d:"M5 21v-2a7 7 0 0 1 14 0v2"});}
    else{svg.dataset.symbol="video-meeting";shape("rect",{x:2,y:2.5,width:20,height:15,rx:2});shape("circle",{cx:12,cy:7.5,r:2.2});shape("path",{d:"M7.5 14.5v-.5a4.5 4.5 0 0 1 9 0v.5M12 17.5v4M7.5 21.5h9"});}
    return svg;
   }
   function syncRow(p,row,name,inputs){const current=shown().get(p.person_id);row.dataset.origin=linked()&&mode3.has(p.person_id)?"mode3":"mode2";row.dataset.status=current||"UNSELECTED";name.classList.toggle("is-absent",current==="ABSENT");name.setAttribute("aria-pressed",String(current==="ABSENT"));name.setAttribute("aria-label",p.display_name+(current==="ABSENT"?" · 미참석, 터치하여 해제":" · 미참석 지정"));for(const i of inputs){const selected=i.dataset.status===current;i.setAttribute("aria-pressed",String(selected));if(!i.querySelector(".real-switch-cap")){const cap=make("span",undefined,"real-switch-cap");cap.append(attendanceIcon(i.dataset.status));i.replaceChildren(cap);}}}
   function legendRow(){
    const legend=make("div",undefined,"real-mode2-key");legend.setAttribute("aria-label","버튼 설명: 사람 아이콘 대면, 모니터 아이콘 줌, 이름 터치 미참석");
    const absence=make("span",undefined,"real-mode2-key-absence");absence.append(make("span","이름 터치"),make("span","미참석"));legend.append(absence);
    const controls=make("div",undefined,"real-mode2-key-controls");
    for(const [s,l] of [["IN_PERSON","대면"],["ZOOM","줌"]]){const cell=make("span",undefined,"real-mode2-key-icon");cell.dataset.status=s;cell.append(attendanceIcon(s),make("span",l));controls.append(cell);}
    legend.append(controls);return legend;
   }
   function changed(p,row,name,inputs){mode2Done=null;syncRow(p,row,name,inputs);totals();if(mode2Pending&&shown().has(p.person_id))names();onInput();}
   function names(){
    list.replaceChildren();jump.replaceChildren();const groups=new Map();
    for(const p of source.people){if(!p.display_name.includes(mode2Query)||(mode2Pending&&shown().has(p.person_id)))continue;const key=displayOnly?"오늘 집회":p.group_id;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(p);}
    for(const [k,people] of [...groups].sort((a,b)=>a[0].localeCompare(b[0],"ko",{numeric:true}))){
     const field=make("fieldset",undefined,"real-group real-mode2-group");field.dataset.groupId=k;const title=displayOnly?"오늘 집회":people[0].group_name;field.append(make("legend",title));jump.append(button(title,()=>{pulse("select");field.scrollIntoView({block:"start",behavior:"auto"});}));
     const columns=make("div",undefined,"real-mode2-grid");
     for(const gender of ["남자","여자"]){
      const col=make("div",undefined,"real-mode2-col");col.dataset.gender=gender;col.setAttribute("role","group");col.setAttribute("aria-label",gender);
      if(gender==="남자")col.append(legendRow());
      const members=people.filter(p=>p.gender===gender).sort(sort);
      for(const p of members){
       const row=make("div",undefined,"trial-person real-person real-mode2-person"),radios=make("div",undefined,"trial-radios"),inputs=[];
       const name=button(p.display_name,()=>{if(!allowed())return;const old=shown().get(p.person_id);if(!setMode2(p.person_id,old==="ABSENT"?null:"ABSENT"))return;if(old)warn();else pulse("absent");changed(p,row,name,inputs);});
       name.className="real-mode2-name";row.append(name);
       for(const [s,l] of [["IN_PERSON","대면"],["ZOOM","줌"]]){
        const i=button(l,()=>{if(!allowed())return;const old=shown().get(p.person_id);if(old===s){pulse("select");return;}if(!setMode2(p.person_id,s))return;if(old)warn();else pulse(s==="IN_PERSON"?"success":"zoom");changed(p,row,name,inputs);});
        i.className="real-attendance-button";i.dataset.status=s;i.setAttribute("aria-label",p.display_name+" "+l);
        const release=()=>{delete i.dataset.press;};
        i.addEventListener("pointerdown",e=>{if(e.isPrimary&&e.button===0)i.dataset.press="down";});
        for(const event of ["pointerup","pointercancel","pointerleave","lostpointercapture","blur"])i.addEventListener(event,release);
        i.addEventListener("keydown",e=>{if(e.key===" "||e.key==="Enter")i.dataset.press="down";});i.addEventListener("keyup",release);
        inputs.push(i);radios.append(i);
       }
       row.append(radios);syncRow(p,row,name,inputs);col.append(row);
      }if(!members.length)col.append(msg("해당 이름 없음"));columns.append(col);
     }field.append(columns);list.append(field);
    }if(!groups.size)list.append(msg("해당 이름 없음"));
   }
   search.oninput=()=>{mode2Query=search.value.trim();names();};
   pending.onclick=()=>{mode2Pending=!mode2Pending;pending.setAttribute("aria-pressed",String(mode2Pending));names();};
   parent.append(make("h3","임시참석자"));const legacy=make("div");counters(legacy,temp,["임시 대면","임시 줌"],()=>{mode2Done=null;totals();onInput();});parent.append(legacy);
   function syncLegacy(){legacy.hidden=guest2!==null;for(const [i,input] of [...legacy.querySelectorAll(".at-count-value")].entries())input.value=temp[i];}
   const editor=guestEditor(2,()=>{mode2Done=null;syncLegacy();totals();});parent.append(editor.wrapper);syncLegacy();
   finishBar.append(finishStatus,finish);parent.append(finishBar);totals();names();live2=()=>{if(!list.isConnected)return false;const y=root.scrollY;names();totals();syncLegacy();editor.sync();root.scrollTo(0,y);return true;};
  }
  const zoneLabels={stage:"연단",podium:"연탁",auxpodium:"보조 연탁",left:"왼쪽 청중석",center:"가운데 청중석",right:"오른쪽 청중석",sound:"음향",mic:"마이크",attendant:"안내",eldersOther:"나머지 공간"};
  function renderMode3(parent){if(!gate(parent))return;
   const shown=()=>projection().three;
   
   const byId=new Map(source.people.map(p=>[p.person_id,p])), bySeat=new Map(source.seats.map(s=>[s.seat_id,s]));
   const occupant=pos=>[...mode3].find(([,v])=>v===pos)?.[0];
   const posLabel=pos=>pos==="ZOOM"?"줌 참석":pos==="ABSENT"?"미참석":pos==="IN_PERSON"?"대면 · 좌석 미배정":bySeat.get(pos)?.label||"대면";
   const total=make("div",undefined,"real-mode3-summary"), actions=make("div",undefined,"real-quickbar real-mode3-actions"), hall=make("div",undefined,"real-hall"), seatButtons=new Map(), zones=new Map();
   const zoom=button("줌 참석",()=>open("ZOOM")),absent=button("미참석",()=>open("ABSENT")),undo=button("실행 취소",()=>{if(!allowed()||!undo3)return;if(activeClose)activeClose();mode3=new Map(undo3);undo3=null;warn();sync();onInput();});
   actions.append(zoom,absent,undo);parent.append(total,actions);
   const jump=make("div",undefined,"real-zone-jump"),workspace=make("div",undefined,"real-mode3-workspace"),statusLists=make("div",undefined,"real-mode3-status-lists");workspace.append(hall);parent.append(jump,workspace,statusLists);
   let activeClose=null,activeRefresh=null,pickerSnapshot=null;
   function revealSeat(id){const b=seatButtons.get(id);if(!b)return;const r=b.getBoundingClientRect(),h=hall.getBoundingClientRect();if(r.left<h.left+4)hall.scrollLeft+=r.left-h.left-4;else if(r.right>h.right-4)hall.scrollLeft+=r.right-h.right+4;if(r.top<h.top+4)hall.scrollTop+=r.top-h.top-4;else if(r.bottom>h.bottom-4)hall.scrollTop+=r.bottom-h.bottom+4;}
   function sync(){const a=[...shown().values()],g=guestSum(guest3);total.replaceChildren();summary(total,[a.filter(x=>x!=="ZOOM"&&x!=="ABSENT").length+(g?.[0]??0),a.filter(x=>x==="ZOOM").length+(g?.[1]??0)]);if(!g)total.append(msg("임시 참석 미확인 · 정규 성원만 집계"));total.append(msg("좌석 미배정 "+a.filter(x=>x==="IN_PERSON").length+"명 · 미참석 "+a.filter(x=>x==="ABSENT").length+"명 · 미선택 "+(source.people.length-a.length)+"명"));
    zoom.textContent="줌 "+a.filter(x=>x==="ZOOM").length+"명";absent.textContent="미참석 "+a.filter(x=>x==="ABSENT").length+"명";undo.disabled=!undo3;
    statusLists.replaceChildren();for(const [status,label] of [["ZOOM","줌 참석"],["ABSENT","미참석"]]){
     const members=source.people.filter(p=>shown().get(p.person_id)===status).sort(sort),section=make("section",undefined,"real-mode3-status-list");section.dataset.status=status;
     section.append(make("h4",label+" "+members.length+"명"));const names=make("div",undefined,"real-status-names");for(const p of members)names.append(make("span",p.display_name));if(!members.length)names.append(msg("없음"));section.append(names);statusLists.append(section);
    }
    for(const [id,b] of seatButtons){const person=byId.get(occupant(id)),s=bySeat.get(id);b.replaceChildren();if(person){const name=make("span",person.display_name,"real-seat-name");const chars=Array.from(person.display_name).length;const width=37*s.source_col_span+4*(s.source_col_span-1)-4;name.style.fontSize=Math.min(12,Math.max(7,Math.floor(width*2.7/Math.max(1,chars))))+"px";b.append(name);}b.classList.toggle("occupied",!!person);b.title=person?person.display_name:s.label;b.setAttribute("aria-label",s.label+(person?" "+person.display_name:" 빈 위치"));}}
   for(const kinds of [["stage","podium","auxpodium"],["left","center","right"],["sound","mic","attendant","eldersOther"]]){
    const special=kinds[0]==="sound",area=make("div",undefined,special?"real-hall-row real-other-row":kinds[0]==="left"?"real-hall-row real-audience":"real-hall-row");
    for(const kind of kinds){const seats=source.seats.filter(x=>x.kind===kind);if(!seats.length)continue;const sec=make("section",undefined,"real-seat-zone"),g=make("div",undefined,"real-seat-grid");sec.append(make("h4",zoneLabels[kind]));const min=Math.min(...seats.map(s=>s.source_col)),max=Math.max(...seats.map(s=>s.source_col+s.source_col_span-1));const ordered=special?[...seats].sort((a,b)=>a.source_row-b.source_row||a.source_col-b.source_col||a.seat_id.localeCompare(b.seat_id)):seats;let compactCol=1;g.style.gridTemplateColumns="repeat("+(special?ordered.reduce((n,s)=>n+s.source_col_span,0):max-min+1)+",37px)";
     for(const s of ordered){const b=button("",()=>open(s.seat_id));b.className="real-seat";b.dataset.seatId=s.seat_id;b.style.gridColumn=(special?compactCol:s.source_col-min+1)+" / span "+s.source_col_span;b.style.gridRow=String(special?1:s.source_row);if(special)compactCol+=s.source_col_span;seatButtons.set(s.seat_id,b);g.append(b);}sec.append(g);area.append(sec);zones.set(kind,sec);}hall.append(area);}
   for(const [kind,label] of [["stage","연단"],["left","왼쪽"],["center","가운데"],["right","오른쪽"],["sound","기타"]]){const target=zones.get(kind)||(kind==="stage"?zones.get("podium"):kind==="sound"?zones.get("eldersOther"):null);if(target)jump.append(button(label,()=>target.scrollIntoView({block:"nearest",inline:"center",behavior:"auto"})));}
   const editor=guestEditor(3,sync);parent.append(editor.wrapper);sync();
   function open(pos,resume=null){if(!allowed())return;if(activeClose)activeClose();picker=pos;query=resume?.query??"";
    const selectedSeat=bySeat.get(pos),sequence=selectedSeat?seatSequence(source.seats,pos):[],pick=make("section",undefined,"real-picker real-inline-picker");
    let cursor=resume?.cursor??0,selectedCount=resume?.selectedCount??0,localUndo=null,onlyPending=resume?.onlyPending??false;
    const next=()=>nextVacant(sequence,cursor,mode3);
    pick.id="real-picker";pick.setAttribute("role","region");pick.setAttribute("aria-labelledby","real-picker-title");
    const closePicker=()=>{picker=null;query="";activeClose=null;activeRefresh=null;pickerSnapshot=null;pick.remove();workspace.classList.remove("has-picker");for(const b of seatButtons.values()){b.classList.remove("next-seat","start-seat");}};activeClose=closePicker;
    const bar=make("div",undefined,"real-picker-bar"),title=make("h3",selectedSeat?zoneLabels[selectedSeat.kind]+" · 연속 배정":posLabel(pos)+" · 이름 선택");
    title.id="real-picker-title";const done=button("완료",()=>{pulse("select");closePicker();});bar.append(title,done);
    const search=make("input"),pending=button("미배정·미선택",()=>{onlyPending=!onlyPending;pending.setAttribute("aria-pressed",String(onlyPending));clearWarning();renderNames();});
    search.type="search";search.placeholder="이름 검색";search.setAttribute("aria-label","이름 검색");search.value=query;pending.setAttribute("aria-pressed",String(onlyPending));
    const filter=make("div",undefined,"real-quickbar");filter.append(search,pending);
    const notice=make("div",undefined,"real-conflict");notice.hidden=true;notice.setAttribute("role","alert");
    const selectedInfo=make("p",undefined,"real-picker-selection");selectedInfo.setAttribute("aria-live","polite");
    const correction=make("div",undefined,"real-quickbar real-picker-correction"),body=make("div",undefined,"real-gender-grid");
    const nameButtons=new Map();
    function clearWarning(){notice.hidden=true;notice.replaceChildren();}
    function alertOnly(message){warn();notice.replaceChildren(make("strong",message));notice.hidden=false;}
    function confirmChange(message,apply,label){warn();notice.replaceChildren(make("strong",message));const row=make("div",undefined,"real-quickbar");row.append(button("취소",clearWarning),button(label,apply));notice.append(row);notice.hidden=false;}
    function snapshot(){undo3=new Map(mode3);localUndo={map:new Map(mode3),cursor,selectedCount};}
    function currentInfo(){
     const id=selectedSeat?occupant(pos):null,n=next();for(const [sid,b] of seatButtons){b.classList.toggle("start-seat",!!selectedSeat&&sid===pos);b.classList.toggle("next-seat",!!n&&sid===n.id);}
     if(selectedSeat){const available=sequence.slice(cursor).filter(s=>!occupant(s)).length;
      selectedInfo.textContent="이번 배정 "+selectedCount+"명 · "+(n?"다음 빈 좌석 "+posLabel(n.id)+" · 남은 "+available+"석":"이 구역의 남은 빈 좌석 없음");
     }else{selectedInfo.textContent=posLabel(pos)+" "+[...shown().values()].filter(v=>v===pos).length+"명 · 여러 이름 연속 선택";}
     correction.replaceChildren();
     if(selectedSeat&&id){const clear=button("선택 좌석 해제",()=>{const current=occupant(pos);if(!current)return;confirmChange(byId.get(current).display_name+"의 기존 좌석을 해제할까요?",()=>{if(occupant(pos)!==current){alertOnly("좌석 상태가 변경되었습니다.");return;}commit(current,true);},"해제 적용");});correction.append(clear);}
     const undoLocal=button("직전 취소",()=>{if(!allowed()||!pick.isConnected||!localUndo)return;const old=localUndo;mode3=new Map(old.map);cursor=old.cursor;selectedCount=old.selectedCount;localUndo=null;undo3=null;warn();sync();clearWarning();currentInfo();refreshNames();onInput();});undoLocal.disabled=!localUndo;correction.append(undoLocal);
    }
    function commit(pid,remove=false,expectedTarget=null){
     if(!allowed()||!pick.isConnected)return;
     if(remove){if(!shown().has(pid))return;if(!mode3.has(pid)){alertOnly("모드 2에서 가져온 상태입니다. 모드 2에서 변경해 주세요.");return;}snapshot();mode3.delete(pid);}
     else if(selectedSeat){
      const target=next();if(!target){alertOnly("이 구역의 남은 빈 좌석이 없습니다. 다른 구역을 선택하세요.");return;}
      if(expectedTarget!==null&&target.id!==expectedTarget){alertOnly("다음 좌석이 변경되었습니다. 다시 선택하세요.");return;}
      // A sequential assignment never overwrites an occupied seat.
      if(occupant(target.id)){alertOnly("이미 배정된 좌석입니다.");return;}
      snapshot();mode3.set(pid,target.id);cursor=target.index+1;selectedCount++;
     }else{snapshot();mode3.set(pid,pos);}
     pulse("success");sync();clearWarning();currentInfo();refreshNames();onInput();if(selectedSeat){const target=next();if(target)revealSeat(target.id);}
    }
    function choose(p){if(!allowed()||!pick.isConnected)return;const old=shown().get(p.person_id);
     if(selectedSeat){
      const target=next();
      if(old&&bySeat.get(old)?.kind===selectedSeat.kind){confirmChange(p.display_name+" · 이미 "+posLabel(old)+"에 배정됨. 기존 배정을 해제할까요?",()=>commit(p.person_id,true),"선택 해제");return;}
      if(!target){alertOnly("이 구역의 남은 빈 좌석이 없습니다. 다른 구역을 선택하세요.");return;}
      if(old&&old!=="IN_PERSON"){confirmChange(p.display_name+" · 기존 "+posLabel(old)+" → "+posLabel(target.id)+"로 변경할까요?",()=>commit(p.person_id,false,target.id),"변경 적용");return;}
      commit(p.person_id,false,target.id);return;
     }
     if(old===pos){confirmChange(p.display_name+"의 "+posLabel(pos)+" 선택을 해제할까요?",()=>commit(p.person_id,true),"선택 해제");return;}
     if(old){confirmChange(p.display_name+" · 기존 "+posLabel(old)+" — 변경할까요?",()=>commit(p.person_id),"변경 적용");return;}
     commit(p.person_id);
    }
    function stateOf(pid,values){const v=values.get(pid);return v==="IN_PERSON"?"pending":v==="ZOOM"?"zoom":v==="ABSENT"?"absent":v?"seat":"none";}
    function marker(state){const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");svg.setAttribute("viewBox","0 0 16 16");svg.setAttribute("aria-hidden","true");svg.setAttribute("fill","none");svg.setAttribute("stroke","currentColor");svg.setAttribute("stroke-width","1.5");svg.setAttribute("stroke-linecap","round");svg.setAttribute("stroke-linejoin","round");const path=document.createElementNS(svg.namespaceURI,"path");path.setAttribute("d",({pending:"M8 2a6 6 0 1 0 0 12 6 6 0 0 0 0-12M8 4v4l3 2",seat:"M3 2v8h10V6H3M5 10v4M11 10v4",zoom:"M1 2h14v10H1zM8 12v3M5 15h6M8 4a2 2 0 1 0 0 4 2 2 0 0 0 0-4M5 11a3 3 0 0 1 6 0",absent:"m4 4 8 8m0-8-8 8"})[state]||"");svg.append(path);return svg;}
    function styleName(p,b,values){const current=values.get(p.person_id),st=stateOf(p.person_id,values);b.className="real-name real-name-3d"+(st==="seat"?" is-inperson":st==="zoom"?" is-zoom":st==="absent"?" is-absent":st==="pending"?" is-pending":"");b.dataset.nameState=st;b.dataset.gender=p.gender;b.dataset.personId=p.person_id;b.dataset.origin=mode3.has(p.person_id)?"mode3":current?"mode2":"none";b.setAttribute("aria-pressed",String(["seat","zoom","absent"].includes(st)));b.setAttribute("aria-label",p.display_name+(current?" · "+posLabel(current):" · 미선택"));b.title=current?posLabel(current):"미선택";const stripe=make("span",undefined,"real-name-gender");if(st!=="none")stripe.append(marker(st));const name=make("span",p.display_name,"real-name-text");b.replaceChildren(stripe,name);}
    function renderNames(){const top=pick.scrollTop,values=shown();body.replaceChildren();nameButtons.clear();const rank=p=>({pending:0,none:1,seat:2,zoom:3,absent:4})[stateOf(p.person_id,values)];for(const gender of ["남자","여자"]){const col=make("section",undefined,"real-gender-col");col.dataset.gender=gender;col.append(make("h4",gender));const names=make("div",undefined,"real-name-list");names.style.gridTemplateColumns="repeat("+(gender==="남자"?2:3)+",minmax(0,1fr))";const filtered=source.people.filter(p=>p.gender===gender&&p.display_name.includes(query)&&(!onlyPending||["none","pending"].includes(stateOf(p.person_id,values)))).sort((a,b)=>linked()?rank(a)-rank(b)||sort(a,b):sort(a,b));
     for(const p of filtered){const b=button("",()=>choose(p));styleName(p,b,values);nameButtons.set(p.person_id,b);names.append(b);}if(!filtered.length)names.append(msg("해당 이름 없음"));col.append(names);body.append(col);}pick.scrollTop=top;}
    function refreshNames(){if(linked()||onlyPending){renderNames();return;}const values=shown();for(const [pid,b] of nameButtons)styleName(byId.get(pid),b,values);}
    search.oninput=()=>{query=search.value.trim();clearWarning();renderNames();};pick.addEventListener("keydown",e=>{if(e.key==="Escape"){e.preventDefault();closePicker();}});
    const pickerTools=make("div",undefined,"real-picker-tools");pickerTools.append(filter,selectedInfo,correction,notice);pick.append(bar,pickerTools,body);workspace.append(pick);workspace.classList.add("has-picker");currentInfo();renderNames();
    pickerSnapshot=()=>({pos,query,cursor,selectedCount,onlyPending,top:pick.scrollTop});
    activeRefresh=()=>{const top=pick.scrollTop;localUndo=null;clearWarning();currentInfo();refreshNames();pick.scrollTop=top;};
    if(resume){pick.scrollTop=resume.top;}else{workspace.scrollIntoView({block:"start",inline:"nearest",behavior:"auto"});if(selectedSeat)revealSeat(pos);
     if(selectedSeat&&occupant(pos))alertOnly("선택한 좌석은 이미 배정되었습니다. 기존 좌석은 유지하고 다음 빈 좌석부터 배정합니다.");
     else if(selectedSeat&&!next())alertOnly("이 구역의 남은 빈 좌석이 없습니다.");
     else pulse("select");
    }
   }
   const saved=view3;view3=null;
   if(saved?.picker&&(bySeat.has(saved.picker.pos)||["ZOOM","ABSENT"].includes(saved.picker.pos)))open(saved.picker.pos,saved.picker);
   if(saved){hall.scrollTop=saved.top;hall.scrollLeft=saved.left;}
   view3Snapshot=()=>workspace.isConnected?{top:hall.scrollTop,left:hall.scrollLeft,picker:pickerSnapshot?.()??null}:null;
   live3=()=>{if(!workspace.isConnected)return false;const top=hall.scrollTop,left=hall.scrollLeft;sync();editor.sync();activeRefresh?.();hall.scrollTop=top;hall.scrollLeft=left;return true;};
  }
  function renderPage(parent,page){if(displayOnly)return;if(!gate(parent))return;const people=new Map(source.people.map(p=>[p.person_id,p.display_name]));if(page==="settings"){parent.append(msg("Firebase 비공개 원본 조회 완료 · 원본 등재 "+source.people.length+"명 · 차량 "+source.vehicles.length+"건 · 임명 기재 "+source.appointments.length+"셀 · 좌석/공간 "+source.seats.length+"개"),msg("현재 원본 이관 단계입니다. 기존 사용자 계정과 소속 이력은 아직 병합하지 않았습니다."));return;}
   if(page==="vehicles"){const input=make("input"),results=make("div",undefined,"real-vehicle-results"),clearButton=button("지우기",()=>{vehicleQuery="";vehicleSearched=false;input.value="";results.replaceChildren();input.focus();});input.type="text";input.inputMode="search";input.maxLength=120;input.placeholder="번호(2자리 이상) · 색상 · 차종 · 제조사 · 모델";input.setAttribute("aria-label","차량 통합 검색");input.value=vehicleQuery;const row=make("div",undefined,"real-quickbar");row.append(input,clearButton);parent.append(row,results);
    function searchVehicle(feedback){results.replaceChildren();if(!allowed())return;const matches=vehicleMatches(source.vehicles,vehicleQuery);if(matches===null)return;vehicleSearched=true;results.append(make("p","검색 결과 "+matches.length+"대","hint"));if(!matches.length){results.append(make("p","원본 등록 차량 없음","warning"));if(feedback)warn();}else{if(matches.length>1){results.append(make("p","일치 차량 "+matches.length+"대 · 차량과 소유자 확인","warning"));if(feedback)warn();}for(const v of matches){
     const card=make("section",undefined,"real-vehicle-message");card.append(make("p",v.plate_last4+" · "+people.get(v.person_id)+" · "+[v.manufacturer,v.model,v.color,v.vehicle_type].filter(Boolean).join(" · ")));
     const message=make("textarea");message.rows=3;message.maxLength=500;message.setAttribute("aria-label","차량 안내 메시지");message.value="차량번호 끝 "+v.plate_last4+" 차량 소유자께 안내드립니다. 안내 담당자에게 문의해 주세요.";
     const status=make("p","","hint");status.setAttribute("role","status");const copy=button("안내 메시지 복사",async()=>{if(!allowed())return;const text=message.value.trim();if(!text){status.textContent="메시지를 입력해 주세요.";warn();return;}try{await root.navigator.clipboard.writeText(text);status.textContent="복사 완료 · 직접 전달해 주세요.";pulse("success");}catch{message.focus();message.select();status.textContent="자동 복사 불가 · 선택한 문장을 직접 복사해 주세요.";warn();}});
     card.append(message,copy,status);results.append(card);
    }}}
    input.oninput=()=>{const old=vehicleQuery;vehicleQuery=input.value.slice(0,120);vehicleSearched=false;searchVehicle(old!==vehicleQuery);};searchVehicle(false);parent.append(msg("번호는 2~4자리 부분 검색 · 색상/차종/제조사/모델도 같은 검색창에서 자동 검색"));return;}
   if(page==="appointments"){
    parent.append(msg("등록된 임명 전체 조회 · 안내인 및 확성부 우선 표시"));
    const month=make("input"),query=make("input"),list=make("div"),upcoming=button("오늘부터 1개월",()=>{month.value="";draw();});
    month.type="month";month.setAttribute("aria-label","임명 조회 월");query.type="search";query.placeholder="이름 또는 임명 내용";query.setAttribute("aria-label","임명 검색");
    const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Seoul",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());const today=["year","month","day"].map(k=>parts.find(x=>x.type===k).value).join("-");
    const controls=make("div",undefined,"real-quickbar");controls.append(upcoming,month,query);parent.append(controls,list);
    function draw(){list.replaceChildren();if(!allowed())return;const q=query.value.trim(),entries=appointmentPlan(source,today,month.value||null),multiple=multipleAppointments(source.appointments);
     function appendNames(cell,rows,day){const ids=[...new Set(rows.map(a=>a.person_id))];if(!ids.length){cell.append(make("span","미등록"));return;}for(const personId of ids){const name=people.get(personId)??"확인 필요",line=make("span",name);appendAppointmentBadge(line,{index:multiple,day,personId,name,make});cell.append(line);}}upcoming.setAttribute("aria-pressed",String(!month.value));list.append(msg(month.value?month.value+" 월별 임명표":today+" ~ "+monthEnd(today)));let shown=0;
     for(const d of entries){const matches=a=>!q||(people.get(a.person_id)||"").includes(q)||a.assignment_text.includes(q);if(q&&!d.rows.some(matches))continue;
      const section=make("details",undefined,"real-appointment-meeting");section.dataset.date=d.date;section.dataset.meetingType=d.meeting_type;section.append(make("summary",d.date+" · "+(d.meeting_type||"")+" · "+d.rows.length+"건"));
      const guides=d.rows.filter(a=>appointmentRole(a.assignment_text)),sound=d.rows.filter(a=>soundRole(a.assignment_text)),other=d.rows.filter(a=>!appointmentRole(a.assignment_text)&&!soundRole(a.assignment_text));const strip=make("div",undefined,"real-guide-strip");
      for(const [role,label] of [["inside","실내"],["entrance","출입"]]){const cell=make("div",undefined,"real-guide-cell");cell.append(make("strong",label+" 안내"));appendNames(cell,guides.filter(a=>appointmentRole(a.assignment_text)===role),d.date);strip.append(cell);}section.append(strip);
      const soundBox=make("section",undefined,"real-sound-section");soundBox.append(make("strong","확성부"));const soundGrid=make("div",undefined,"real-sound-grid");
      for(const role of SOUND_ROLES){const cell=make("div",undefined,"real-sound-cell");cell.dataset.soundRole=role;cell.append(make("strong",role));appendNames(cell,sound.filter(a=>soundRole(a.assignment_text)===role),d.date);soundGrid.append(cell);}soundBox.append(soundGrid);section.append(soundBox);
      const programOrder=appointmentOrderPlan(other);if(programOrder.unresolved.length)section.append(make("p","진행 순서 확인 필요: "+programOrder.unresolved.length+"건 · 확인되지 않은 임명은 보존","hint"));for(const a of programOrder.rows.filter(matches)){const name=people.get(a.person_id)??"확인 필요",line=make("p");line.append(make("span",name));appendAppointmentBadge(line,{index:multiple,day:d.date,personId:a.person_id,name,make});line.append(document.createTextNode(" — "+a.assignment_text));section.append(line);}
      if(!d.rows.length)section.append(msg("원본 기재 없음"));section.open=!!q||d.open;list.append(section);shown++;}
     if(!shown)list.append(msg("조건에 맞는 등록 일정 또는 임명 없음"));
    }month.oninput=draw;query.oninput=draw;draw();return;
   }
   parent.append(msg("공식 CLOSED 참석 기록이 연결되기 전에는 통계를 계산하지 않습니다."));
  }
  function draftSource(){if(!allowed())throw Error("SOURCE_UNAVAILABLE");return {source,sourceSha};}
  function captureDraft(n){if(!allowed())throw Error("SOURCE_UNAVAILABLE");if(guestEdits.has(n))throw Error("GUEST_DETAILS_NOT_APPLIED");if(n===2)return {mode:2,values:new Map(mode2),counts:[...temp],...(guest2?{guestCounts:[...guest2]}:{})};if(n===3)return {mode:3,values:new Map(mode3),...(guest3?{guestCounts:[...guest3],counts:guestSum(guest3)}:{})};throw Error("INVALID_MODE");}
  function restoreDraft(n,data){if(!allowed()||data.mode!==n)throw Error("SOURCE_UNAVAILABLE");if(n===2){mode2=new Map(data.values);temp.splice(0,2,...data.counts);guest2=data.guestCounts?[...data.guestCounts]:null;guestEdits.delete(2);mode2Done=null;const a=live2?.()??false;return linked()?(live3?.()??a):a;}if(n===3){mode3=new Map(data.values);guest3=data.guestCounts?[...data.guestCounts]:null;guestEdits.delete(3);undo3=null;const a=live3?.()??false;return linked()?(live2?.()??a):a;}throw Error("INVALID_MODE");}
  function refreshProjection(){live2?.();live3?.();}
  function rememberView(){const v=view3Snapshot?.();if(v)view3=v;view3Snapshot=null;live2=null;live3=null;}
  function hasInput(){return mode2.size>0||mode3.size>0||temp.some(Boolean)||guest2!==null||guest3!==null||guestEdits.size>0;}
  function todayMeeting(day){return allowed()?todayFromSource(source,day):{state:"UNAVAILABLE",date:day,types:[]};}
  return {clear,load,setDayDisplay,renderMode:(parent,n)=>n===2?renderMode2(parent):renderMode3(parent),renderPage,draftSource,captureDraft,restoreDraft,refreshProjection,rememberView,hasInput,todayMeeting};
 }
 root.AtRealSource103=Object.freeze({create,decode,referenceLimit,PATH,vehicleMatches,seatSequence,nextVacant,mode2Unselected,mode2Complete,mode2NameToggle,todayFromSource,appointmentRole,soundRole,SOUND_ROLES,appointmentOrderInfo,appointmentOrderPlan,sortAppointmentRows,appointmentPlan,multipleAppointments,appendAppointmentBadge,monthEnd,projectModes,modePriority});
})(globalThis);
