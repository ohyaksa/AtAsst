// Reuse the existing mode2/3 renderer with the verified, minimal day view.
// Independent mode records, same stored documents. Changes are explicitly
// saved in bounded individual operations; no silent partial completion.
import './real-source-103.js';
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const status=x=>x==null?'UNSELECTED':x==='ZOOM'||x==='ABSENT'?x:'IN_PERSON';
export function createAdminNamedMenu({mode,client,session,make,button,refresh,confirmAction=m=>globalThis.confirm(m),operationId=()=>crypto.randomUUID()}){
 if(![2,3].includes(mode))throw Error('ADMIN_NAMED_MODE');
 let view=null,busy=false,dirty=false,queue=null,generation=0,message='오늘 집회 자료를 조회하세요.',statusEl=null,saveEl=null;
 const update=()=>{if(statusEl)statusEl.textContent=message;if(saveEl)saveEl.disabled=busy||!view||(!dirty&&!queue);};
 const ops=globalThis.AtRealSource103.create({make,button,refresh,authorized:()=>!!session()?.same()&&!!view,read:async()=>{throw Error('RAW_SOURCE_DENIED');},displayOnly:true,vibrate:d=>globalThis.AtHaptic?.play(d<0?'minus':'plus'),onInput:()=>{if(busy||queue)return;dirty=true;message='미저장 입력 있음';update();},linked:()=>false});
 function clear(){generation++;ops.clear();view=null;queue=null;busy=false;dirty=false;message='오늘 집회 자료를 조회하세요.';}
 // No private data retained on background/offline/authority invalidation.
 // If input was pending, report it was discarded rather than claim saved.
 function invalidate(reason){const was=dirty||!!queue||busy;clear();message=reason+(was?' · 미확정 입력은 폐기되었습니다. 서버 저장값을 다시 조회하세요.':' · 서버 재조회 필요');}
 function install(v){view=v;ops.setDayDisplay(v);const values=new Map(v.items.filter(x=>x.status!=='UNSELECTED').map(x=>[x.personId,mode===3&&x.status==='IN_PERSON'?x.positionId:x.status]));ops.restoreDraft(mode,{mode,values,counts:v.counts,guestCounts:v.guestCounts});dirty=false;queue=null;}
 function plan(){
  const draft=ops.captureDraft(mode),old=new Map(view.items.map(x=>[x.personId,x])),changes=[];
  for(const p of view.participants){const k=p.personId,b=old.get(k),v=draft.values.get(k)??null,next=status(v),seat=mode===3&&next==='IN_PERSON'?v:null;
   if(mode===3&&next==='IN_PERSON'&&(!view.seatIds.includes(seat)))throw Error('좌석 미배정 성원을 확인하세요.');
   if(next===(b?.status??'UNSELECTED')&&seat===(b?.positionId??null))continue;
   changes.push({personId:k,status:next,positionId:seat,expectedRevision:b?.revision??0,oldSeat:b?.positionId??null});
  }
  // Release/move into vacant seats first. A cycle needs a deliberate user
  // correction; reject it before any write rather than silently swap.
  if(mode===3){const occupied=new Map(view.items.filter(x=>x.positionId).map(x=>[x.positionId,x.personId])),ordered=[];
   while(changes.length){const i=changes.findIndex(x=>!x.positionId||!occupied.has(x.positionId)||occupied.get(x.positionId)===x.personId);
    if(i<0)throw Error('서로 점유된 좌석 교환은 먼저 한 좌석을 해제한 뒤 저장하세요.');
    const x=changes.splice(i,1)[0];if(x.oldSeat)occupied.delete(x.oldSeat);if(x.positionId)occupied.set(x.positionId,x.personId);ordered.push(x);
   }changes.push(...ordered);
  }
  if(draft.guestCounts&&!same(draft.guestCounts,view.guestCounts))changes.push({guestCounts:draft.guestCounts,expectedRevision:view.countRevision});
  if(!draft.guestCounts&&view.guestCounts)throw Error('기존 임시 참석자 분류를 확인하세요.');
  if(mode===2&&!draft.guestCounts&&!same(draft.counts,view.counts))throw Error('임시 참석자 6종 입력 적용을 먼저 실행하세요.');
  return changes.map(change=>({change,id:operationId()}));
 }
 async function run(g,fn){if(busy||!g.same())return;const n=++generation;busy=true;refresh();const live=()=>g.same()&&n===generation;
  try{await fn(live);}catch(e){if(live())message=String(e?.message??'서버 확인 실패').slice(0,100)+(queue?' · 미완료 저장은 동일 작업으로 재시도하거나 서버 재조회':' · 서버 자료 확인 필요');}
  finally{if(live()){busy=false;refresh();}}
 }
 function render(parent){
  const g=session();if(!g?.same())return;
  const root=make('section');root.append(make('h3','오늘 집회 · 모드 '+mode));
  statusEl=make('p',message,'at-intake-status');statusEl.setAttribute('role','status');root.append(statusEl);
  const load=button('오늘 집회 자료 조회',()=>{if((dirty||queue)&&!confirmAction('미확정 입력을 버리고 서버 값으로 다시 조회할까요?'))return;return run(g,async live=>{const v=await client.load();if(!live())return;install(v);message='서버 자료 확인 완료';});});load.disabled=busy;root.append(load);
  if(view){
   const editor=make('div');editor.inert=busy||!!queue;ops.renderMode(editor,mode);root.append(editor);
   saveEl=button('참석 입력 저장',()=>{
    if(busy||!g.same()||(!dirty&&!queue))return;
    if(!confirmAction('현재 입력을 공동 참석기록에 저장할까요?'))return;
    if(!queue){try{queue=plan();}catch(e){message=e.message;update();return;}}
    return run(g,async live=>{while(queue.length){const x=queue[0],res=await client.save(view,x.change,{confirmed:true,operationId:x.id});if(!live())return;if(!res.confirmed)throw Error('서버 저장 미확인');queue.shift();}
     const next=await client.load();if(!live())return;install(next);message='서버 저장 및 재조회 완료';});
   });root.append(saveEl);update();
  }else saveEl=null;
  parent.append(root);
 }
 return Object.freeze({render,clear,invalidate,current:()=>({busy,dirty:dirty||!!queue})});
}
