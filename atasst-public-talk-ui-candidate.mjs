// Read-only UI candidate. No production reads unless separately enabled.
// Both appointment views share the same canonical assignment and title snapshot.
import {publicTalkViews,isLegacyPublicTalkAssignment} from './atasst-final-excel-candidate.mjs';
import {decodeTalk} from './atasst-spark-weekend-commit-candidate.mjs';
import {buildFutureAppointmentPacket} from './atasst-future-appointment-packet-candidate.mjs';
const check=(x,c)=>{if(!x)throw Error(c)};
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const rev=x=>Number.isSafeInteger(x)&&x>=0;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const fields=x=>[x?.schema,x?.sha256,x?.revision,x?.catalog_sha256,x?.source_sha256,x?.source_revision];
const statusLabel={SCHEDULED:'예정',HELD:'실시',CANCELLED:'취소'};
const heading=x=>'제'+x.topic_number+'번. '+x.title;
const matches=(x,q)=>!q||[x.date,x.speaker_name,x.congregation,x.title,x.topic_number].some(v=>String(v??'').toLocaleLowerCase('ko').includes(q));
export function createPublicTalkReaderCandidate({db,sdk,getUid,sessionValid,readSource,enabled=false}={}){
 const {doc,getDocFromServer}=sdk??{};
 const guard=u=>check(enabled===true&&typeof u==='string'&&u&&getUid()===u&&sessionValid(u),'PUBLIC_TALK_NOT_AUTHORIZED');
 const read=async(u,...path)=>{guard(u);const s=await getDocFromServer(doc(db,...path));guard(u);check(s.metadata?.fromCache===false&&s.metadata.hasPendingWrites===false&&s.exists(),'PUBLIC_TALK_UNVERIFIED');return s.data();};
 async function load(){
  const u=getUid?.();guard(u);
  const source=await readSource(),ptr=await read(u,'publicTalkState','current');guard(u);
  check(source?.raw?.sha256===source.sha256&&sha(source.sha256)&&rev(source.revision)&&source.revision>0&&ptr?.schema==='atasst-public-talk-pointer-v1'&&sha(ptr.sha256)&&sha(ptr.catalog_sha256)&&rev(ptr.revision),'PUBLIC_TALK_POINTER_INVALID');
  // Until independent source imports are integrated with talk-state rebinding,
  // refuse mixed source versions instead of publishing a stale joined view.
  check(ptr.source_sha256===source.sha256&&ptr.source_revision===source.revision,'PUBLIC_TALK_SOURCE_REBIND_REQUIRED');
  const [raw,anchor]=await Promise.all([read(u,'publicTalkVersionBatches',ptr.sha256),read(u,'publicTalkCatalogAnchor','current')]);
  check(raw.sha256===ptr.sha256&&raw.catalog_sha256===ptr.catalog_sha256&&anchor?.schema==='atasst-public-talk-catalog-anchor-v1'&&anchor.sha256===ptr.catalog_sha256,'PUBLIC_TALK_CATALOG_INVALID');
  const talk=await decodeTalk(raw),data=await globalThis.AtRealSource103.decode(source.raw);
  check(same(source.data,data),'PUBLIC_TALK_SOURCE_VIEW_INVALID');
  const again=await read(u,'publicTalkState','current'),sourceAgain=await readSource();guard(u);
  check(same(fields(ptr),fields(again))&&sourceAgain.sha256===source.sha256&&sourceAgain.revision===source.revision,'PUBLIC_TALK_SNAPSHOT_CHANGED');
  return {source:data,talk,sourceRevision:source.revision,talkRevision:ptr.revision,sourceState:{data,raw:source.raw,sha256:source.sha256,revision:source.revision},talkSha:ptr.sha256};
 }
 return Object.freeze({load});
}
export function renderPublicTalkCandidate(parent,{source,talk,section='appointments',initialView,month='',query='',make}={}){
 check(['appointments','statistics'].includes(section)&&parent&&typeof make==='function','PUBLIC_TALK_VIEW_INVALID');
 const views=publicTalkViews(source,talk),names=new Map(source.people.map(x=>[x.person_id,x.display_name])),multiple=globalThis.AtRealSource103.multipleAppointments(source.appointments);
 const root=make('section',undefined,'real-public-talk-candidate'),nav=make('div',undefined,'modes'),out=make('div'),controls=make('div',undefined,'real-quickbar');
 const options=section==='appointments'?[['weekend','주말 집회 프로'],['talks','공개 강연']]:[['topics','공개 강연 통계'],['speakers','외부 연사 통계']];
 let selected=options.some(x=>x[0]===initialView)?initialView:options[0][0];
 const search=make('input'),monthInput=make('input');search.type='search';search.placeholder='강연 번호·제목·연사·회중 검색';search.value=query;search.setAttribute('aria-label','공개 강연 검색');monthInput.type='month';monthInput.value=month;monthInput.setAttribute('aria-label','공개 강연 조회 월');
 controls.append(monthInput,search);
 const nodes=options.map(([key,label])=>{const b=make('button',label);b.type='button';b.onclick=()=>{selected=key;draw()};nav.append(b);return [key,b]});
 function card(row){const e=make('section',undefined,'real-public-talk-card');e.dataset.talkDate=row.date;e.append(make('strong',heading(row)),make('p',row.date+' · '+row.speaker_name+' · '+row.congregation),make('p',statusLabel[row.status],'hint'));return e;}
 function draw(){
  for(const [key,b] of nodes)b.setAttribute('aria-pressed',String(selected===key));
  out.replaceChildren();const q=search.value.trim().toLocaleLowerCase('ko'),m=monthInput.value,within=r=>!m||r.date.startsWith(m+'-'),filter=r=>within(r)&&matches(r,q);
  if(selected==='weekend'){
   for(const day of views.weekends.filter(within)){
    const ordinary=day.program.filter(r=>!isLegacyPublicTalkAssignment(r.assignment_text)&&!globalThis.AtRealSource103.appointmentRole(r.assignment_text)&&!globalThis.AtRealSource103.soundRole(r.assignment_text));
    const legacy=day.program.filter(r=>isLegacyPublicTalkAssignment(r.assignment_text));
    if(q&&!matches(day.publicTalk??{},q)&&!ordinary.some(r=>String(names.get(r.person_id)??'').toLocaleLowerCase('ko').includes(q)||r.assignment_text.toLocaleLowerCase('ko').includes(q)))continue;
    const item=make('section');item.append(make('h3',day.date+' · '+day.meeting_type));
    if(globalThis.AtRealSource103.appointmentOrderPlan(ordinary).unresolved.length)item.append(make('p','진행 순서 확인 필요 · 임명 내용 보존','hint'));
    for(const r of ordinary){const name=names.get(r.person_id)??'확인 필요',line=make('p',r.assignment_text+' · '+name);globalThis.AtRealSource103.appendAppointmentBadge(line,{index:multiple,day:r.date,personId:r.person_id,name,make});item.append(line);}
    if(day.publicTalk)item.append(card(day.publicTalk));else item.append(make('p','공개 강연 정보 미등록','hint'));
    for(const r of legacy)item.append(make('p','기존 원본 · 확인 필요: '+r.assignment_text+' · '+(names.get(r.person_id)??'확인 필요'),'hint'));
    out.append(item);
   }
  }else if(selected==='talks'){
   for(const row of views.publicTalks.filter(filter).sort((a,b)=>a.date.localeCompare(b.date)))out.append(card(row));
  }else if(selected==='topics'){
   for(const topic of views.reports.topics){
    const rows=topic.dates.filter(within),topicHit=!q||[topic.number,topic.title].some(v=>String(v).toLocaleLowerCase('ko').includes(q));
    if(!topicHit&&!rows.some(r=>matches(r,q)))continue;
    const item=make('details');item.append(make('summary','제'+topic.number+'번. '+topic.title+' · '+(topic.active?'실시 '+rows.filter(r=>r.status==='HELD').length+'회 / 예정 '+rows.filter(r=>r.status==='SCHEDULED').length+'회':'미사용')));
    for(const row of rows.filter(r=>topicHit||matches(r,q)))item.append(card(row));out.append(item);
   }
  }else{
   for(const speaker of views.reports.speakers){
    const rows=speaker.dates.filter(within),hit=!q||[speaker.name,speaker.congregation].some(v=>v.toLocaleLowerCase('ko').includes(q));if(!hit&&!rows.some(r=>matches(r,q)))continue;
    const item=make('details');item.append(make('summary',speaker.name+' · '+speaker.congregation+' · 방문 '+rows.filter(r=>r.status==='HELD').length+'회 / 예정 '+rows.filter(r=>r.status==='SCHEDULED').length+'회'));for(const row of rows.filter(r=>hit||matches(r,q)))item.append(card(row));out.append(item);
   }
  }
  if(!out.childNodes.length)out.append(make('p','조회 결과 없음','hint'));
 }
 monthInput.onchange=draw;search.oninput=draw;root.append(nav,controls,out);parent.append(root);draw();return root;
}
export function createPublicTalkUICandidate({reader,authorized,make,button,today,independentExcel=null}={}){
 let epoch=0,selectedMonth=null;
 const exportPacket=packet=>{const blob=new Blob([JSON.stringify(packet,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=make('a');a.href=url;a.download='AtAsst_임명변경요청.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);};
 return {clear(){epoch++;selectedMonth=null;independentExcel?.clear()},render(parent,section){
  if(!authorized())return;
  if(section==="appointments"&&reader.month){
   const label=make("label","임명 조회 월"),input=make("input"),out=make("div");
   input.type="month";input.value=selectedMonth??today().slice(0,7);label.append(input);
   async function load(){const e=++epoch;selectedMonth=input.value;out.textContent="서버 확인 중";
    try{const x=await reader.month(selectedMonth);if(e!==epoch||!authorized()||!out.isConnected)return;
     out.replaceChildren();const names=new Map(x.people.map(p=>[p.person_id,p.display_name])),multiple=globalThis.AtRealSource103.multipleAppointments(x.appointments);
     for(const day of [...x.meeting_dates].sort((a,b)=>a.date.localeCompare(b.date))){out.append(make("h3",day.date+" · "+day.meeting_type));
      const independent=x.independentDays?.[day.date];
      if(independent)out.append(make('p','독립 임명자료 버전 '+independent.revision+' · 격리 시험','hint'));
      if(independent&&independentExcel&&day.date>today()){
       const form=make('details'),action=make('select'),row=make('select'),person=make('select'),assignment=make('input'),reason=make('input'),feedback=make('p');
       form.append(make('summary','미래 임명 추가·수정·취소 요청'));
       for(const [v,label] of [['ADD','추가'],['UPDATE','수정'],['CANCEL','취소']]){const o=make('option',label);o.value=v;action.append(o);}
       const dayRows=x.appointments.filter(a=>a.date===day.date);for(const a of globalThis.AtRealSource103.sortAppointmentRows(dayRows)){const i=dayRows.indexOf(a);if(!independent.editableIds.includes('r'+i))continue;const o=make('option',a.assignment_text+' · '+names.get(a.person_id));o.value='r'+i;row.append(o);}
       for(const p of x.people){const o=make('option',p.display_name+' · '+p.group_name);o.value=p.person_id;person.append(o);}
       for(const [el,label] of [[action,'변경 종류'],[row,'기존 임명 선택'],[person,'새 담당 성원'],[assignment,'새 임명 내용'],[reason,'변경 사유']])el.setAttribute('aria-label',day.date+' '+label);
       const refresh=()=>{row.disabled=action.value==='ADD';person.disabled=assignment.disabled=action.value==='CANCEL';};action.onchange=refresh;refresh();
       const request=button('임명 변경 요청 파일 생성',async()=>{if(request.disabled||!authorized()||e!==epoch||!confirm('명시적으로 선택한 임명 변경 요청을 만들까요? DB 저장은 관리자 도구에서 별도 검토합니다.'))return;
        request.disabled=true;try{const op={action:action.value,day:day.date,reason:reason.value.trim()};if(op.action!=='ADD')op.rowId=row.value;if(op.action!=='CANCEL'){op.personId=person.value;op.assignment=assignment.value.trim();}
         const packet=await independentExcel.manualStructural({month:x,operation:op,confirmed:true});if(e!==epoch||!authorized()||!form.isConnected)return;exportPacket(packet);feedback.textContent='비공개 요청 파일 생성 · 아직 저장되지 않음';
        }catch{feedback.textContent='요청 생성 실패 · 최신 자료와 변경 내용을 확인하세요.';}finally{request.disabled=false;}});
       form.append(action,row,person,assignment,reason,request,feedback);out.append(form);
      }
      const rawDayRows=x.appointments.filter(a=>a.date===day.date);const ordered=globalThis.AtRealSource103.appointmentOrderPlan(rawDayRows);if(ordered.unresolved.length)out.append(make('p','진행 순서 확인 필요 '+ordered.unresolved.length+'건','hint'));for(const a of ordered.rows){const index=x.appointments.indexOf(a);
       const rowId='r'+rawDayRows.indexOf(a);
       const direct=reader.reassignAppointment&&independent?.editableIds.includes(rowId);
       const name=names.get(a.person_id)??"확인 필요",line=make("p",a.assignment_text+" · "+name);globalThis.AtRealSource103.appendAppointmentBadge(line,{index:multiple,day:a.date,personId:a.person_id,name,make});out.append(line);
       if((!reader.updateAppointment&&!direct)||isLegacyPublicTalkAssignment(a.assignment_text)||x.registeredSource&&a.date<=today())continue;
       const editor=make("details"),select=make("select"),field=make("input"),feedback=make("p");
       editor.append(make("summary","임명 수정"));select.setAttribute("aria-label","담당 성원");field.setAttribute("aria-label","임명 내용");field.value=a.assignment_text;field.readOnly=!!direct||x.registeredSource===true;
       for(const p of x.people){const option=make("option",p.display_name+" · "+p.group_name);option.value=p.person_id;select.append(option)}select.value=a.person_id;
       const save=button("월별 임명 저장",async()=>{
        if(save.disabled||!authorized()||!confirm(a.date+" 임명을 수정할까요?"))return;
        save.disabled=true;
        try{
         const target=select.value;
         const res=direct?await reader.reassignAppointment({day:a.date,sourceSha:independent.sourceSha,rowId,expectedRevision:independent.revision,expectedPersonId:a.person_id,personId:target,operationId:crypto.randomUUID(),confirmed:true}):await reader.updateAppointment({period:x.month,index,revision:x.revision,...(x.registeredSource?{sourceSha:x.sourceSha,expected:a}:{}),personId:target,assignment:field.value,operationId:crypto.randomUUID(),confirmed:true});
         const actual=await reader.month(x.month),row=actual.appointments[index];
         if((direct?actual.independentDays?.[a.date]?.revision!==res.revision:actual.revision!==res.sourceRevision)||row?.person_id!==target||row.assignment_text!==(direct?a.assignment_text:field.value.trim()))throw Error("REFERENCE_COMMIT_UNKNOWN");
         if(e===epoch&&authorized())await load();
        }catch{feedback.textContent="저장 결과 확인 필요 · 월별 임명 조회 후 다시 확인하세요.";}
       });
       editor.append(select,field,save,feedback);out.append(editor);
      }
      if(x.registeredSource&&reader.addAppointment&&day.date>today()){
       const add=make('details'),scope=make('select'),person=make('select'),role=make('input'),feedback=make('p');add.append(make('summary','미래 임명 추가'));
       for(const [v,label] of [['program_weekday','평일 프로'],['program_weekend','주말 프로'],['guides','안내인'],['sound','확성부']]){const o=make('option',label);o.value=v;scope.append(o);}
       for(const p of x.people){const o=make('option',p.display_name+' · '+p.group_name);o.value=p.person_id;person.append(o);}
       for(const [el,name] of [[scope,'임명 분야'],[person,'담당 성원'],[role,'임명 내용']])el.setAttribute('aria-label',day.date+' '+name);
       const save=button('신규 임명 저장',async()=>{if(save.disabled||e!==epoch||!authorized()||!add.isConnected||!role.value.trim()||!confirm(day.date+' '+role.value.trim()+' 임명을 추가할까요?'))return;save.disabled=true;
        try{await reader.addAppointment({period:x.month,revision:x.revision,sourceSha:x.sourceSha,date:day.date,scope:scope.value,personId:person.value,assignment:role.value.trim(),confirmed:true});if(e===epoch&&authorized()&&add.isConnected)await load();}
        catch{if(add.isConnected)feedback.textContent='추가 결과 확인 필요 · 중복, 집회 종류 및 최신 자료를 확인하세요.';}
       });add.append(scope,person,role,save,feedback);out.append(add);
      }
      const talk=x.talks.find(t=>t.date===day.date);if(talk)out.append(make("p",heading(talk)+" · "+talk.speaker_name));
      if(independent&&reader.historical){const history=make('div'),open=button('당시 임명자료 조회',async()=>{if(open.disabled||!authorized())return;open.disabled=true;history.textContent='서버 확인 중';try{const result=await reader.historical(day.date);if(e!==epoch||!authorized()||!history.isConnected)return;history.replaceChildren(make('p','집회 당시 임명자료 버전 '+result.pin.revision));const historicalNames=new Map(result.people.map(p=>[p.person_id,p.display_name]));const historicalMultiple=globalThis.AtRealSource103.multipleAppointments(result.appointments);for(const a of globalThis.AtRealSource103.sortAppointmentRows(result.appointments)){const name=historicalNames.get(a.person_id)??'확인 필요',line=make('p','당시: '+a.assignment_text+' · '+name);globalThis.AtRealSource103.appendAppointmentBadge(line,{index:historicalMultiple,day:a.date,personId:a.person_id,name,make});history.append(line);}}catch{if(e===epoch&&authorized()&&history.isConnected)history.textContent='집회 당시 임명자료 확인 불가 · 기존 기록을 변경하지 않았습니다.';}finally{open.disabled=false;}});out.append(open,history);}
     }
     if(!x.meeting_dates.length)out.textContent="조회 결과 없음";
    }catch{if(e===epoch)out.textContent="월별 자료 조회 실패";}
   }
   input.onchange=()=>{independentExcel?.clear();void load();};parent.append(label,button("월별 임명 조회",()=>load()));
   if(independentExcel){
    const tools=make('details'),scope=make('select'),file=make('input'),status=make('p'),apply=button('담당자 교체 확정',async()=>{const p=preview;preview=null;apply.disabled=true;try{if(!p||!authorized()||!confirm(p.changes.map(c=>c.day+' '+c.assignment+' · '+c.before+' → '+c.after).join('\n')+(p.atomic?'\n모두 함께 저장할까요?':'\n서로 다른 날짜는 최대 2건, 같은 날짜는 1건씩 순차 저장합니다. 중단 시 이미 완료된 건은 유지됩니다. 계속할까요?')))return;const result=await independentExcel.apply(p.token,{confirmed:true});if(authorized()&&tools.isConnected){status.textContent=result.state==='STOPPED_UNCONFIRMED'?'확인된 저장 '+result.count+'건 · '+result.stoppedDates.join(', ')+'에서 중단 · 서버 조회 및 최신 Excel 재검토 필요':'담당자 교체 저장 확인 · '+result.count+'건';await load();}}catch{if(tools.isConnected)status.textContent='저장 결과 확인 필요 · 서버 조회 후 다시 확인하세요.';}});
    let preview=null;tools.append(make('summary','월별 Excel · 격리 시험'));scope.setAttribute('aria-label','Excel 임명 종류');
    for(const [id,name] of [['program_weekday','평일 프로'],['program_weekend','주말 프로'],['guides','안내인'],['sound','확성부']]){const o=make('option',name);o.value=id;scope.append(o);}
    const selection=make('div');
    const reset=()=>{preview=null;apply.disabled=true;independentExcel.clear();status.textContent='';selection.replaceChildren();};
    scope.onchange=reset;file.type='file';file.accept='.xlsx';file.setAttribute('aria-label','월별 Excel 파일');file.onchange=reset;apply.disabled=true;
    const download=button('현재 월 Excel 내보내기',async()=>{if(download.disabled||!authorized())return;download.disabled=true;try{const period=input.value,part=scope.value,result=await independentExcel.exportMonth(period,part);if(!authorized()||!tools.isConnected||input.value!==period||scope.value!==part)return;const url=URL.createObjectURL(result.blob),a=document.createElement('a');a.href=url;a.download=result.filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);status.textContent='검증된 월별 Excel · 비공개 보관';}catch{if(tools.isConnected)status.textContent='내보내기 실패 · 자료 확인 필요';}finally{download.disabled=false;}});
    const inspect=button('Excel 변경 검토',async()=>{if(inspect.disabled||!authorized())return;reset();inspect.disabled=true;try{const f=file.files?.[0],period=input.value,part=scope.value;if(!f||f.size>8*1024*1024)throw Error('FILE_REQUIRED');const result=await independentExcel.preview(period,part,await f.arrayBuffer());if(!authorized()||!tools.isConnected||input.value!==period||scope.value!==part||file.files?.[0]!==f)return;preview=result.state==='PREVIEW'?result:null;apply.disabled=!preview;status.textContent=preview?preview.changes.map(c=>c.day+' · '+c.assignment+' · '+c.before+' → '+c.after+(c.multipleCount>1?' · 복수 임명 '+c.multipleCount+'건':'')).join('\n'):'변경 없음 · 저장하지 않음';}catch{if(tools.isConnected)status.textContent='검토 중단 · 최신 월별 파일과 담당자 교체 내용을 확인하세요.';}finally{inspect.disabled=false;}});
    const structural=button('추가·삭제 차이 조회 (읽기 전용)',async()=>{if(structural.disabled||!authorized())return;reset();structural.disabled=true;try{const f=file.files?.[0],period=input.value,part=scope.value;if(!f||f.size>8*1024*1024)throw Error('FILE_REQUIRED');const result=await independentExcel.previewStructural(period,part,await f.arrayBuffer());if(!authorized()||!tools.isConnected||input.value!==period||scope.value!==part||file.files?.[0]!==f)return;status.textContent=result.state==='UNCHANGED'?'변경 없음 · 저장하지 않음':['읽기 전용 · 추가 '+result.added.length+'건 / 삭제 후보 '+result.removed.length+'건 · 저장 불가',...(result.emptyReplacement?['빈 파일 · 기존 자료 삭제 금지']:[]),...result.added.map(c=>'+ '+c.day+' · '+c.assignment+' · '+c.name+(c.multipleCount>1?' · 복수 임명 '+c.multipleCount+'건':'')),...result.removed.map(c=>'− '+c.day+' · '+c.assignment+' · '+c.name+(c.past?' · 과거 기록 보존':''))].join('\n');
    if(result.state==='STRUCTURAL_REVIEW_ONLY'){
     const chosen=[],reason=make('input');reason.placeholder='선택한 변경의 사유';reason.setAttribute('aria-label','Excel 구조 변경 사유');
     for(const item of [...result.added,...result.removed]){const l=make('label'),c=make('input');c.type='checkbox';c.checked=false;c.disabled=!item.selectable;l.append(c,document.createTextNode((item.action==='ADD'?'추가 ':'명시적 취소 ')+item.day+' · '+item.assignment+' · '+item.name));selection.append(l);chosen.push({c,id:item.id});}
     const save=button('선택 변경 요청 파일 생성',async()=>{if(save.disabled||!authorized())return;const ids=chosen.filter(z=>z.c.checked&&!z.c.disabled).map(z=>z.id);if(!ids.length||!confirm('선택한 '+ids.length+'건만 요청합니다. 미선택 임명은 보존합니다.'))return;save.disabled=true;try{const packet=await independentExcel.selectStructural({selectionId:result.selectionId,selectedIds:ids,reason:reason.value.trim(),confirmed:true});if(!authorized()||!selection.isConnected||input.value!==period||scope.value!==part||file.files?.[0]!==f)return;exportPacket(packet);status.textContent='비공개 변경 요청 파일 생성 · 아직 저장되지 않음';selection.replaceChildren();}catch{status.textContent='요청 생성 실패 · 다시 조회하세요.';}finally{save.disabled=false;}});
     selection.append(reason,save);
    }
    }catch{if(tools.isConnected)status.textContent='구조 변경 조회 중단 · 최신 월별 Excel과 원본을 확인하세요.';}finally{structural.disabled=false;}});
    tools.append(scope,download,file,inspect,structural,status,selection,apply);parent.append(tools);
   }
   if(reader.exportMonth){
    const exportScope=make('select'),feedback=make('p');exportScope.setAttribute('aria-label','내보낼 임명 종류');
    for(const [v,label] of [['program_weekday','평일 프로'],['program_weekend','주말 프로'],['guides','안내인'],['sound','확성부']]){const o=make('option',label);o.value=v;exportScope.append(o);}
    const download=button('월별 표준 Excel 내보내기',async()=>{const e=epoch,period=input.value,scope=exportScope.value;if(download.disabled||!authorized())return;download.disabled=true;
     try{const x=await reader.exportMonth(period,scope);if(e!==epoch||!authorized()||!download.isConnected||input.value!==period||exportScope.value!==scope)return;const url=URL.createObjectURL(x.blob),a=make('a');a.href=url;a.download=x.filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);feedback.textContent='비공개 표준 Excel 내보내기 완료';}
     catch{if(download.isConnected)feedback.textContent='내보내기 실패 · 최신 자료 확인 필요';}finally{download.disabled=false;}
    });parent.append(exportScope,download,feedback);
   }
   parent.append(out);void load();return;
  }
  const current=++epoch,wrap=make('section'),status=make('p','공개 강연 자료 서버 확인 필요','hint'),out=make('div');
  const load=button('공개 강연 자료 조회',async()=>{const request=++epoch;load.disabled=true;out.replaceChildren();status.textContent='서버 확인 중';
   try{const x=await reader.load();if(request!==epoch||!authorized()||!wrap.isConnected)return;renderPublicTalkCandidate(out,{source:x.source,talk:x.talk,section,month:today().slice(0,7),make});status.textContent='검증된 자료 · 강연 버전 '+x.talkRevision;}
   catch{if(request===epoch&&authorized()&&wrap.isConnected)status.textContent='공개 강연 자료 검증 실패 · 이전 결과 표시 안 함';}
   finally{if(request===epoch&&authorized()&&wrap.isConnected)load.disabled=false;}
  });wrap.append(load,status,out);parent.append(wrap);
 }};
}
