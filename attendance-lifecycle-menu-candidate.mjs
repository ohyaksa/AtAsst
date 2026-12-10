// Explicitly enabled isolated UI. The workflow, not the menu, owns server authority.
const labels={MISSING:'미생성',OPEN:'입력 가능',LOCKED_REVIEW:'검증 잠금',CLOSED:'공식 확정',COPY_IN_PROGRESS:'재개방 복사 중'};
const key=s=>s&&s.meetingId+'|'+s.revisionId+'|'+s.version;
export function createAttendanceLifecycleMenu({flow,enabled=false,registeredSource=false,session,canMutate,dirty,today,modes,source,connectInput,leaveInput,clearDraft,refresh,setBusy,make,button,confirmAction=msg=>globalThis.confirm(msg)}){
 let approval=null,approvalChecked=false,selection=null,review=null,copy=null,official=null,opened=null,day=null,busy=false,message='',epoch=0;
 function clear(){epoch++;approvalChecked=false;approval=selection=review=copy=official=opened=day=null;busy=false;message='';setBusy(false);flow.clear();}
 function inputReady(){return enabled===true&&selection?.state==='OPEN'&&opened===key(selection);}
 function modeFixed(){return enabled===true&&selection!==null&&selection.state!=='MISSING';}
 const check=(v,c)=>{if(!v)throw Error(c)};
 const change=s=>{if(key(s)!==key(selection)||s.state!==selection?.state){opened=null;review=null;copy=null;official=null;}selection=s;};
 function render(parent){
  if(!enabled)return;
  const root=make('div',undefined,'trial-result');
  root.dataset.lifecycleCandidate='true';root.append(make('h3','참석 확정·재개방 (격리 시험)'));
  const date=make('input');date.type='date';date.max=today().date;date.value=day??today().date;
  const l=make('label','집회 조회일');l.append(date);root.append(l);
  date.disabled=busy;date.onchange=()=>{if(busy)return;if(dirty()){date.value=day??today().date;message='미저장 입력을 먼저 저장하세요.';refresh();return;}day=date.value;approvalChecked=false;approval=selection=review=copy=official=opened=null;message='날짜 변경 · 서버 조회 필요';refresh();};
  const status=make('p',message||'서버 상태를 먼저 조회하세요.');status.setAttribute('role','status');status.dataset.lifecycleStatus='true';root.append(status);
  if(selection)root.append(make('p',selection.day+' · '+labels[selection.state]+(selection.revisionNo?' · 버전 '+selection.revisionNo:''),'hint'));
  if(review){
   const e=review.evidence,t=e.totals;
   root.append(make('p',t?'검증 결과: 대면 '+t.inPerson+' · 줌 '+t.zoom+' · 총 '+t.total+'명':'검증 합계 미확정'));
   root.append(make('p','미완료 '+e.blockers.length+'건 · 불일치 '+e.discrepancies.length+'건 · 공식 확정 아님'));
   for(const x of e.blockers)root.append(make('p',x,'hint'));
   for(const x of e.discrepancies)root.append(make('p',x.pair+' · '+x.label+': '+x.a+' / '+x.b+' ('+x.state+')','hint'));
   root.append(make('p','증빙 '+review.progress.nextIndex+'/'+review.progress.totalSteps));
  }
  if(copy)root.append(make('p','복사 '+copy.nextIndex+'/'+copy.total));
  if(official)root.append(make('p','공식 기록: 버전 '+official.revisionId+' · 총 '+official.totals.total+'명'));
  function action(label,fn,{write=false,ask=null,disabled=false}={}){
   const b=button(label,async()=>{
    if(busy||!enabled)return;
    const g=session(),n=epoch;
    if(!g?.same())return;
    if(write&&!canMutate()){message='미저장 입력 또는 다른 처리 확인 필요';refresh();return;}
    if(ask&&!confirmAction(ask))return;
    busy=true;setBusy(true);
    try{const result=await fn();if(g.same()&&epoch===n)message=result;}
    catch(e){if(g.same()&&epoch===n){message='작업 중단 · '+e.message+' · 서버 상태를 다시 조회하세요.';if(write){review=null;copy=null;opened=null;approval=null;approvalChecked=false;}}}
    finally{if(epoch===n){busy=false;setBusy(false);if(g.same())refresh();}}
   });b.disabled=busy||disabled;root.append(b);
  }
  const currentDay=()=>day??today().date;
  action('집회 상태 조회',async()=>{check(!dirty(),'미저장 입력 확인 필요');approvalChecked=false;approval=null;change(await flow.inspect(currentDay()));approval=selection.state==='MISSING'&&selection.day===today().date?await flow.inspectProjectedApproval(selection.day):null;approvalChecked=true;review=null;copy=null;return '서버 상태 확인 · '+labels[selection.state];});
  if(!selection){parent.append(root);return;}
  if(selection.officialRevisionId)action('기존 공식 기록 조회',async()=>{official=await flow.readOfficial(selection.day);check(official.official===true,'공식 기록 확인 실패');return '기존 공식 기록 확인';});
  if(selection.state==='MISSING'&&selection.day===today().date){
   if(!approvalChecked)root.append(make('p','신규 집회 원본 확인 필요 · 서버 상태를 다시 조회하세요.','hint'));
   if(approval)root.append(make('p','사전 승인 원본 · '+approval.meetingType+' · 기초자료 버전 '+approval.fullSourceRevision,'hint'));
   if(approval?.appointmentPin)root.append(make('p','독립 임명자료 버전 '+approval.appointmentPin.revision+' · 집회 생성 시 고정','hint'));
   action('신규 집회 생성',async()=>{
    check(approvalChecked,'집회 원본 확인 필요');
    if(approval){change(await flow.provision({projectedApproval:true,meetingDate:approval.day,meetingType:approval.meetingType,selectedModes:modes(),expectedReceiptId:approval.receiptId,expectedFullSourceSha:approval.fullSourceSha,expectedFullSourceRevision:approval.fullSourceRevision,expectedAppointmentPin:approval.appointmentPin??null},{confirmed:true}));approval=null;}
    else{const d=today(),s=await source();check(d.state==='ONE'&&d.date===selection.day,'오늘 집회 일정 확인 필요');
     change(await flow.provision({meetingDate:d.date,meetingType:d.types[0],selectedModes:modes(),expectedSourceSha:s.sha256,expectedSourceRevision:s.revision},{confirmed:true}));}
    return '신규 집회 생성 완료 · 원본 연결 필요';
   },{write:true,disabled:!approvalChecked||registeredSource&&!approval,ask:'승인된 오늘 집회와 선택 모드로 신규 기록을 생성할까요?'});
  }
  if(selection.state==='OPEN'){
   action('집회 입력 원본 연결',async()=>{check(!dirty(),'미저장 입력 확인 필요');const p=await flow.pinnedInput(selection);await connectInput(p.selection);opened=key(selection);return '집회 당시 입력 원본 연결 완료';});
   action('검증 잠금',async()=>{clearDraft();change(await flow.lock(selection,{confirmed:true}));return '검증 잠금 완료 · 공식 확정 아님';},{write:true,ask:'저장된 입력을 잠그고 검증할까요?'});
  }
  if(selection.state==='LOCKED_REVIEW'){
   action('잠긴 참석 검증 조회',async()=>{review=await flow.review(selection);return '잠긴 입력 상호 검증 확인';});
   action('검증 증빙 진행',async()=>{check(review?.evidence.observationReady,'검증 미완료');review={...review,progress:await flow.advanceProof(selection,{steps:12})};return review.progress.observationProofComplete?'검증 증빙 완료':'검증 증빙 계속 필요';},{write:true,disabled:!review?.evidence.observationReady||review?.progress.observationProofComplete});
   action('공식 참석 확정',async()=>{check(review?.progress.observationProofComplete,'증빙 미완료');const out=await flow.close(selection,{token:review.token,confirmed:true});check(out.official===true,'공식 확정 미확인');change(await flow.inspect(selection.day));official=out;clearDraft();return '공식 확정 완료';},{write:true,disabled:!review?.progress.observationProofComplete||!review?.evidence.observationReady,ask:'표시된 모드 비교 및 차이를 확인했습니다. 공식 참석 기록으로 확정할까요?'});
   action('검증 잠금 취소',async()=>{change(await flow.abortReview(selection,{confirmed:true}));clearDraft();return '검증 취소 · 입력 원본 다시 연결 필요';},{write:true,ask:'검증 잠금을 취소하고 입력을 다시 허용할까요?'});
  }
  if(selection.state==='CLOSED')action('확정 기록 재개방',async()=>{change(await flow.beginReopen(selection,{confirmed:true}));clearDraft();return '재개방 시작 · 기존 공식 기록 유지';},{write:true,ask:'기존 공식 기록을 보존하고 새 수정 버전을 생성할까요?'});
  if(selection.state==='COPY_IN_PROGRESS'){
   action('재개방 복사 진행',async()=>{copy=await flow.advanceCopy(selection,{steps:12});return copy.copyComplete?'복사 완료 · 활성화 확인 필요':'복사 계속 필요';},{write:true,disabled:copy?.copyComplete===true});
   action('수정 버전 활성화',async()=>{check(copy?.copyComplete,'복사 완료 확인 필요');change(await flow.activateCopy(selection,{confirmed:true}));clearDraft();return '수정 버전 활성화 · 입력 원본 연결 필요';},{write:true,disabled:!copy?.copyComplete,ask:'복사가 확인된 수정 버전을 활성화할까요?'});
  }
  if(selection.revisionNo>=2&&['OPEN','LOCKED_REVIEW','COPY_IN_PROGRESS'].includes(selection.state))action('수정 중단 · 기존 공식 기록 유지',async()=>{clearDraft();change(await flow.abandon(selection,{confirmed:true}));return '수정 중단 · 기존 공식 기록 유지';},{write:true,ask:'새 수정 버전을 중단하고 기존 공식 기록을 유지할까요?'});
  action('오늘 화면으로 돌아가기',async()=>{check(!dirty(),'미저장 입력 확인 필요');await leaveInput();approvalChecked=false;approval=selection=review=copy=official=opened=day=null;return '오늘 화면 · 서버 상태 조회 필요';});
  parent.append(root);
 }
 return Object.freeze({render,clear,inputReady,modeFixed,current:()=>({busy,selection})});
}
