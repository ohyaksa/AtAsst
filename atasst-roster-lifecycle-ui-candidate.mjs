// Smartphone-only UI. The provided writer is demo-gated and its save
// operation revalidates the exact plan. No persistent local private data.
export function renderRosterLifecycleCandidate(parent,{client,session,today,make,button,onSaved=()=>{}}={}){
 const g=session();if(!g?.same())return;
 const alive=()=>g.same()&&box.isConnected;
 const box=make('details'),title=make('summary','신규 성원 등록 · 현재 소속 이동'),status=make('p','자료 조회 후 변경 내용을 입력하세요.','hint'),body=make('div');
 box.append(title,status,body);parent.append(box);
 let busy=false,plan=null,revision=0;const stagedMode=typeof client.reserve==='function';
 const say=x=>{if(alive())status.textContent=x;};
 const run=async f=>{if(busy||!alive())return;busy=true;try{await f();}catch(e){say('확인 필요: '+String(e.message).slice(0,140));}finally{busy=false;}};
 const option=(s,v,label)=>{const o=make('option',label);o.value=v;s.append(o);};
 const load=button('성원·집단 자료 조회',()=>run(async()=>{const x=await client.options();if(!alive())return;draw(x);say('현재 등록된 자료 확인 완료');}));box.insertBefore(load,body);
 function draw(x){
  body.replaceChildren();plan=null;revision++;
  const mode=make('select'),person=make('select'),personId=make('input'),name=make('input'),gender=make('select'),group=make('select'),attendee=make('input'),reason=make('textarea'),result=make('div');
  option(mode,'REGISTER_PERSON','신규 성원 등록');option(mode,'TRANSFER_CURRENT_GROUP','현재 소속 이동');
  option(person,'','기존 성원 선택');for(const p of x.people)option(person,p.person_id,p.display_name+' · '+p.group_name);
  option(group,'','집단 선택');for(const p of x.groups)option(group,p.group_id,p.group_name);
  option(gender,'남자','남자');option(gender,'여자','여자');
  personId.placeholder='명단에 사용할 고유 성원 ID';personId.maxLength=90;name.maxLength=60;attendee.maxLength=60;reason.maxLength=1000;
  const rows=new Map();
  for(const [el,label] of [[mode,'작업 구분'],[person,'기존 성원'],[personId,'신규 성원 ID'],[name,'성명'],[gender,'성별'],[group,'새 집단'],[attendee,'참석자 유형 (선택)'],[reason,'변경 사유']]){
   const row=make('div');el.setAttribute('aria-label',label);row.append(make('label',label),el);rows.set(el,row);body.append(row);
  }
  body.append(make('p','적용일: '+today()+' (KST 당일 기준)','hint'));
  const save=button('검토한 성원·소속 변경 저장',()=>run(async()=>{
   const item=plan;if(!item||!confirm('표시된 변경을 서버에서 검토 확정할까요? 단계별 저장 중 일반 자료 접근이 제한되며 과거 확정 참석기록과 기존 계정은 유지됩니다.'))return;
   save.disabled=true;const res=stagedMode?await client.reserve(item,{confirmed:true}):await client.save(item,{confirmed:true});if(stagedMode){if(alive()){plan=null;body.replaceChildren(make('p','검토 작업 보존 완료 · 단계별 저장 화면에서 계속하세요.'));say('보호 작업 예약 완료 · 자료 저장 전');}onSaved(res);return;}if(!alive())return;plan=null;body.replaceChildren(make('p','저장 및 서버 재확인 완료: '+res.view.person.display_name+' · '+res.view.person.group_name));say('저장 PASS');onSaved(res);
  }));save.disabled=true;
  function invalidate(){revision++;plan=null;save.disabled=true;result.replaceChildren();const isNew=mode.value==='REGISTER_PERSON';for(const el of [personId,name,gender,attendee])rows.get(el).hidden=!isNew;rows.get(person).hidden=isNew;}
  for(const el of rows.keys()){el.oninput=invalidate;el.onchange=invalidate;}invalidate();
  const review=button('변경 내용 검증',()=>run(async()=>{
   const n=revision,isNew=mode.value==='REGISTER_PERSON',req={kind:mode.value,personId:isNew?personId.value.trim():person.value,groupId:group.value,membershipId:crypto.randomUUID(),effectiveDate:today(),reason:reason.value.trim()};
   if(isNew)Object.assign(req,{displayName:name.value.trim(),gender:gender.value,attendeeType:attendee.value.trim()});
   const p=await client.preview(req);if(!alive()||n!==revision)return;plan=p;result.replaceChildren();
   result.append(make('p',p.personAfter.display_name+' · '+(p.personBefore?p.personBefore.group_name+' → ':'')+p.personAfter.group_name));
   for(const row of p.after)result.append(make('p',row.group_id+' · '+row.valid_from+' ~ '+(row.valid_to??'현재')));
   result.append(make('p','기존 계정과 과거 기록 보존 · 검증 완료, 아직 저장되지 않음','hint'));save.disabled=false;say('MASTER 검토 후 저장하세요.');
  }));
  body.append(review,result,save);
 }
}
