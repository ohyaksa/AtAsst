// ADMIN mode1 uses the existing shared observation. Keep unsaved numbers
// in memory only. On ambiguous save retry the same operation; on stale or
// denied state require explicit refresh, never silently overwrite.
const labels=['연단','왼쪽 청중석','가운데 청중석','오른쪽 청중석','나머지 공간','줌 참석'];
const clone=x=>[...x];
export function createAdminMode1Menu({client,session,make,button,refresh,confirmAction=msg=>globalThis.confirm(msg),operationId=()=>crypto.randomUUID()}){
 let view=null,values=null,attempt=null,busy=false,message='오늘 집회 서버 상태를 확인하세요.',generation=0,blocked=false;
 const dirty=()=>!!view&&!!values&&values.some((v,i)=>v!==String(view.counts[i]));
 const valid=()=>values&&values.every(v=>/^\d{1,4}$/.test(v)&&Number(v)<=9999);
 function clear(){generation++;view=values=attempt=null;busy=false;blocked=false;message='오늘 집회 서버 상태를 확인하세요.';}
 // Retain unsaved non-identifying counts on temporary invalidation; disallow
 // saving until an explicit server refresh. Account removal/logout clears all.
 function invalidate(reason){generation++;busy=false;blocked=true;message=reason+' · 서버 상태를 다시 확인하세요.';}
 function render(parent){
  const g=session();if(!g?.same())return;
  const root=make('section');root.append(make('h3','오늘 집회 · 모드 1'));
  const status=make('p',message,'at-intake-status');status.setAttribute('role','status');root.append(status);
  async function run(fn){if(busy||!g.same())return;const n=++generation;busy=true;refresh();const live=()=>g.same()&&generation===n;
   try{await fn(live);}
   catch{if(live())message='서버 확인 실패 · 기존 입력 보존 · 저장 여부를 다시 확인하세요.';}
   finally{if(live()){busy=false;refresh();}}
  }
  const load=button('오늘 집회 서버 조회',()=>{if((dirty()||attempt)&&!confirmAction('현재 미확정 입력을 지우고 서버 값을 불러올까요?'))return;return run(async live=>{const next=await client.load();if(!live())return;view=next;values=next.counts.map(String);attempt=null;blocked=false;message=next.revision?'서버 저장값 확인 완료':'미수집 · 아직 저장된 집계 없음';});});load.disabled=busy;root.append(load);
  if(view&&values){
   root.append(make('p',view.day+' · 서버 저장 버전 '+view.revision,'hint'));
   const grid=make('div');grid.className='counts';
   const total=make('p','','total'),state=make('p','','hint');
   const save=button('숫자 집계 저장',()=>{
    if(busy||blocked||!valid()||(!dirty()&&view.revision>0&&!attempt)||!g.same())return;
    if(!confirmAction('현재 숫자를 공동 참석 집계에 저장할까요?'))return;
    if(!attempt)attempt={id:operationId(),next:values.map(Number),base:view};
    return run(async live=>{const result=await client.save(attempt.base,attempt.next,{confirmed:true,operationId:attempt.id});if(!live())return;if(!result.confirmed)throw Error('SAVE_UNCONFIRMED');view=result;values=result.counts.map(String);attempt=null;message='서버 저장 및 재확인 완료';});
   });
   const update=()=>{total.textContent=valid()?'대면 '+values.slice(0,5).reduce((a,b)=>a+Number(b),0)+'명 · 줌 '+Number(values[5])+'명':'숫자 입력을 확인하세요.';state.textContent=attempt?'저장 결과 확인 필요 · 동일 작업으로 재시도':dirty()?'미저장 입력 있음':view.revision===0?'미수집 · 0명 저장과 구분됩니다.':'저장된 숫자';save.disabled=busy||blocked||!valid()||(!dirty()&&view.revision>0&&!attempt);};
   labels.forEach((label,i)=>{
    const cell=make('div');cell.className='counter';cell.append(make('label',label));const input=make('input');input.type='text';input.inputMode='numeric';input.maxLength=4;input.value=values[i];input.setAttribute('aria-label',label);input.disabled=busy||blocked||!!attempt;
    input.oninput=()=>{if(!g.same()||busy||blocked||attempt)return;values[i]=input.value;update();};
    const controls=make('div');controls.className='steps';
    for(const d of [-1,1]){const b=button(d<0?'−':'+',()=>{if(!g.same()||busy||blocked||attempt||!/^\d{1,4}$/.test(values[i]))return;values[i]=String(Math.max(0,Math.min(9999,Number(values[i])+d)));input.value=values[i];globalThis.AtHaptic?.play(d<0?'minus':'plus');update();});b.disabled=busy||blocked||!!attempt;controls.append(b);}
    cell.append(input,controls);grid.append(cell);
   });
   root.append(grid,total,state,save);update();
  }
  parent.append(root);
 }
 return Object.freeze({render,clear,invalidate,current:()=>({busy,dirty:dirty()||!!attempt,blocked})});
}
