// Read-only UI candidate. No production reads unless separately enabled.
// Both appointment views share the same canonical assignment and title snapshot.
import {publicTalkViews,isLegacyPublicTalkAssignment} from './atasst-final-excel-candidate.mjs';
import {decodeTalk} from './atasst-spark-weekend-commit-candidate.mjs';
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
 const views=publicTalkViews(source,talk),names=new Map(source.people.map(x=>[x.person_id,x.display_name]));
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
    for(const r of ordinary)item.append(make('p',r.assignment_text+' · '+(names.get(r.person_id)??'확인 필요')));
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
export function createPublicTalkUICandidate({reader,authorized,make,button,today}={}){
 let epoch=0,selectedMonth=null;
 return {clear(){epoch++;selectedMonth=null},render(parent,section){
  if(!authorized())return;
  if(section==="appointments"&&reader.month){
   const label=make("label","임명 조회 월"),input=make("input"),out=make("div");
   input.type="month";input.value=selectedMonth??today().slice(0,7);label.append(input);
   async function load(){const e=++epoch;selectedMonth=input.value;out.textContent="서버 확인 중";
    try{const x=await reader.month(selectedMonth);if(e!==epoch||!authorized()||!out.isConnected)return;
     out.replaceChildren();const names=new Map(x.people.map(p=>[p.person_id,p.display_name]));
     for(const day of x.meeting_dates){out.append(make("h3",day.date+" · "+day.meeting_type));
      const independent=x.independentDays?.[day.date];let dayIndex=0;
      if(independent)out.append(make('p','독립 임명자료 버전 '+independent.revision+' · 격리 시험','hint'));
      for(const [index,a] of x.appointments.entries()){
       if(a.date!==day.date)continue;
       const rowId='r'+dayIndex++;
       const direct=reader.reassignAppointment&&independent?.editableIds.includes(rowId);
       out.append(make("p",a.assignment_text+" · "+names.get(a.person_id)));
       if((!reader.updateAppointment&&!direct)||isLegacyPublicTalkAssignment(a.assignment_text))continue;
       const editor=make("details"),select=make("select"),field=make("input"),feedback=make("p");
       editor.append(make("summary","임명 수정"));select.setAttribute("aria-label","담당 성원");field.setAttribute("aria-label","임명 내용");field.value=a.assignment_text;field.readOnly=!!direct;
       for(const p of x.people){const option=make("option",p.display_name+" · "+p.group_name);option.value=p.person_id;select.append(option)}select.value=a.person_id;
       const save=button("월별 임명 저장",async()=>{
        if(save.disabled||!authorized()||!confirm(a.date+" 임명을 수정할까요?"))return;
        save.disabled=true;
        try{
         const target=select.value;
         const res=direct?await reader.reassignAppointment({day:a.date,sourceSha:independent.sourceSha,rowId,expectedRevision:independent.revision,expectedPersonId:a.person_id,personId:target,operationId:crypto.randomUUID(),confirmed:true}):await reader.updateAppointment({period:x.month,index,revision:x.revision,personId:target,assignment:field.value,operationId:crypto.randomUUID(),confirmed:true});
         const actual=await reader.month(x.month),row=actual.appointments[index];
         if((direct?actual.independentDays?.[a.date]?.revision!==res.revision:actual.revision!==res.sourceRevision)||row?.person_id!==target||row.assignment_text!==(direct?a.assignment_text:field.value.trim()))throw Error("REFERENCE_COMMIT_UNKNOWN");
         if(e===epoch&&authorized())await load();
        }catch{feedback.textContent="저장 결과 확인 필요 · 월별 임명 조회 후 다시 확인하세요.";}
       });
       editor.append(select,field,save,feedback);out.append(editor);
      }
      const talk=x.talks.find(t=>t.date===day.date);if(talk)out.append(make("p",heading(talk)+" · "+talk.speaker_name));
      if(independent&&reader.historical){const history=make('div'),open=button('당시 임명자료 조회',async()=>{if(open.disabled||!authorized())return;open.disabled=true;history.textContent='서버 확인 중';try{const result=await reader.historical(day.date);if(e!==epoch||!authorized()||!history.isConnected)return;history.replaceChildren(make('p','집회 당시 임명자료 버전 '+result.pin.revision));const historicalNames=new Map(result.people.map(p=>[p.person_id,p.display_name]));for(const a of result.appointments)history.append(make('p','당시: '+a.assignment_text+' · '+historicalNames.get(a.person_id)));}catch{if(e===epoch&&authorized()&&history.isConnected)history.textContent='집회 당시 임명자료 확인 불가 · 기존 기록을 변경하지 않았습니다.';}finally{open.disabled=false;}});out.append(open,history);}
     }
     if(!x.meeting_dates.length)out.textContent="조회 결과 없음";
    }catch{if(e===epoch)out.textContent="월별 자료 조회 실패";}
   }
   input.onchange=()=>load();parent.append(label,button("월별 임명 조회",()=>load()),out);void load();return;
  }
  const current=++epoch,wrap=make('section'),status=make('p','공개 강연 자료 서버 확인 필요','hint'),out=make('div');
  const load=button('공개 강연 자료 조회',async()=>{const request=++epoch;load.disabled=true;out.replaceChildren();status.textContent='서버 확인 중';
   try{const x=await reader.load();if(request!==epoch||!authorized()||!wrap.isConnected)return;renderPublicTalkCandidate(out,{source:x.source,talk:x.talk,section,month:today().slice(0,7),make});status.textContent='검증된 자료 · 강연 버전 '+x.talkRevision;}
   catch{if(request===epoch&&authorized()&&wrap.isConnected)status.textContent='공개 강연 자료 검증 실패 · 이전 결과 표시 안 함';}
   finally{if(request===epoch&&authorized()&&wrap.isConnected)load.disabled=false;}
  });wrap.append(load,status,out);parent.append(wrap);
 }};
}
