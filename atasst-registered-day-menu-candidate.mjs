// Registered source day preparation UI. Existing Firebase accounts and
// registered owner self-review (AT-DEC-12013-001 A); independent review remains available.
export function createRegisteredDayMenu({publisher,preparation,session,today,canWrite,make,button,refresh,setBusy=()=>{},confirmAction=msg=>globalThis.confirm(msg)}){
 let date=null,preview=null,review=null,message='',busy=false,generation=0;
 const clear=()=>{generation++;date=null;preview=review=null;message='';busy=false;setBusy(false);};
 const render=parent=>{
  const root=make('section'),d=make('input');d.type='date';d.min=today();d.value=date??today();d.setAttribute('aria-label','집회 준비 날짜');d.disabled=busy;
  root.append(make('h3','집회 준비 및 검토'),d);
  const status=make('p',message||'집회 날짜를 선택하여 자료를 준비하거나 기존 검토 상태를 조회하세요.');status.setAttribute('role','status');root.append(status);
  d.onchange=()=>{if(busy)return;date=d.value;preview=review=null;message='날짜 변경 · 서버 확인 필요';refresh();};
  const action=(label,fn,{write=false,ask=null,disabled=false}={})=>{
   const el=button(label,async()=>{
    const g=session(),n=generation;if(busy||!g?.same())return;
    if(write&&!canWrite()){message='미저장 입력 또는 다른 작업 확인 필요';refresh();return;}
    if(ask&&!confirmAction(ask))return;
    busy=true;setBusy(true);
    try{const text=await fn(g);if(g.same()&&generation===n)message=text;}
    catch(e){if(g.same()&&generation===n){preview=review=null;message='작업 중단 · '+String(e.message??e).slice(0,140)+' · 서버 상태를 다시 확인하세요.';}}
    finally{if(generation===n){busy=false;setBusy(false);if(g.same())refresh();}}
   });el.disabled=busy||disabled;root.append(el);
  };
  const day=()=>date??today();
  action('집회 자료 미리 확인',async g=>{const p=await publisher.preview(day());if(!g.same())throw Error('SESSION_CHANGED');preview=p;review=null;return '기초자료 확인 완료 · 아직 저장되지 않음';});
  if(preview){root.append(make('p',preview.day+' · '+preview.envelope.binding.meetingType+' · 성원 '+preview.anchor.manifest.roster_ids.length+'명 · 좌석 '+preview.anchor.manifest.seat_ids.length+'개 · 임명 '+Object.keys(preview.typed.rows).length+'건'));
   action('검토 요청 자료 저장',async g=>{await publisher.publish(preview,{confirmed:true});if(!g.same())throw Error('SESSION_CHANGED');review=await preparation.inspectDayReview(day());preview=null;return '준비 자료 저장 완료 · MASTER 검토 후 연결';},{write:true,ask:'표시된 집회 자료를 검토 요청으로 저장할까요?'});
  }
  action('저장된 집회 검토 자료 조회',async g=>{const r=await preparation.inspectDayReview(day());const verified=await preparation.verifyDayProposal({day:day(),uid:g.uid,stillCurrent:g.same,registeredSource:true});if(!g.same()||verified.receiptId!==r.envelope.binding.receiptId)throw Error('DAY_CHANGED');review=r;preview=null;return '현재 등록 원본과 저장 자료의 일치 확인 · 공식 집회 개설 전';});
  if(review){const g=session(),a=review.envelope,own=a.preparedBy===g.uid;root.append(make('p',review.day+' · '+a.binding.meetingType+' · '+(own?'내가 준비한 자료':'다른 MASTER가 준비한 자료')));
   if(!own)action('별도 MASTER 검토 승인',async g=>{await preparation.approveDay({review,actorUid:a.preparedBy,reviewerUid:g.uid,confirmed:true,stillCurrent:g.same});return '검토 승인 저장 완료 · 준비 담당 MASTER가 연결합니다.';},{write:true,ask:'현재 원본과 검토 자료가 일치함을 승인할까요?'});
   else {action('내 집회 자료 검토 승인',async g=>{await preparation.approveDay({review,actorUid:g.uid,reviewerUid:g.uid,confirmed:true,stillCurrent:g.same});return '동일 MASTER 검토 승인 저장 완료 · 참석관리에 연결하세요.';},{write:true,ask:'현재 등록 원본·집회 명세·임명 자료를 확인하였습니까? 동일 MASTER 검토 기록을 저장합니다.'});
    action('검토 완료 자료 연결',async()=>{await preparation.prepareDay(review.day);return '집회 준비 연결 완료 · 참석관리에서 집회를 개설하세요.';},{write:true,ask:'검토가 완료된 자료를 참석관리에 연결할까요?'});}
  }
  parent.append(root);
 };
 return Object.freeze({render,clear,current:()=>({busy})});
}
