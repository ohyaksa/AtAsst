// Approved A smartphone orchestration. One bounded action per click, no
// client persistence of private data. Never exposes the old atomic writer.
import {createMaintenanceFenceCandidate} from './atasst-maintenance-fence-candidate.mjs';
import {createRosterApplyCandidate} from './atasst-roster-apply-candidate.mjs';
import {createRosterPublicationCandidate} from './atasst-roster-publication-candidate.mjs';
import {sealRosterMaterialization} from './atasst-roster-materialization-candidate.mjs';
const check=(x,c)=>{if(!x)throw Error(c)};
export function createRosterMaintenanceWorkflow({db,sdk,session,planner,canWrite=()=>true,enabled=false}={}){
 check(enabled===true&&db?.app?.options?.projectId==='demo-atasst-draft-010','ROSTER_MAINTENANCE_DEMO_ONLY');
 const common={db,sdk,session,canWrite,enabled:true},fence=createMaintenanceFenceCandidate({...common,canWrite:()=>true}),apply=createRosterApplyCandidate(common),publication=createRosterPublicationCandidate(common);
 let busy=false;
 const guarded=async fn=>{check(!busy&&canWrite(),'ROSTER_MAINTENANCE_BUSY');const g=session();check(g?.uid&&g.same(),'ROSTER_MAINTENANCE_SESSION');busy=true;try{const r=await fn();check(g.same(),'ROSTER_MAINTENANCE_SESSION_CHANGED');return r;}finally{busy=false;}};
 async function status(){const f=await fence.status();if(!f.owned||f.phase==='IDLE')return {...f,busy};if(f.phase==='APPLYING'&&canWrite()&&!busy){const a=await apply.status();return {...f,next:a.next,count:a.count,busy};}return {...f,busy};}
 async function reserve(plan,{confirmed=false}={}){
  check(confirmed===true,'ROSTER_MAINTENANCE_CONFIRMATION');
  return guarded(async()=>{const reviewed=await planner.revalidate(plan);await sealRosterMaterialization(reviewed);const r=await fence.acquire(reviewed,{confirmed:true});return {phase:r.phase,jobId:r.jobId,reserved:true};});
 }
 async function advance({confirmed=false}={}){
  check(confirmed===true,'ROSTER_MAINTENANCE_CONFIRMATION');
  return guarded(async()=>{
   const f=await fence.status();check(f.owned&&f.phase!=='IDLE','ROSTER_MAINTENANCE_NOT_OWNED');
   if(f.phase==='REVIEWED')return apply.start({confirmed:true});
   if(f.phase==='APPLYING'){const p=await apply.status();return p.next<5?apply.advance({maxSteps:5-p.next}):publication.publish({confirmed:true});}
   if(f.phase==='VERIFYING')return publication.finish({confirmed:true});
   throw Error('ROSTER_MAINTENANCE_UNKNOWN_PHASE');
  });
 }
 async function cancel({confirmed=false}={}){
  check(confirmed===true,'ROSTER_MAINTENANCE_CONFIRMATION');
  return guarded(async()=>{const f=await fence.status();check(f.owned&&f.phase==='REVIEWED','ROSTER_MAINTENANCE_CANCEL_FORBIDDEN');return fence.cancelBeforeStart(f.jobId,{confirmed:true});});
 }
 return Object.freeze({options:planner.options,preview:planner.preview,reserve,status,advance,cancel,isBusy:()=>busy});
}
export function renderRosterMaintenanceRecovery(parent,{client,session,make,button,onChanged=()=>{},initialStatus=null}={}){
 const g=session();if(!g?.same())return;
 const box=make('section'),title=make('h3','성원·소속 변경 보호 작업'),status=make('p','서버 상태 확인 필요','at-intake-status'),detail=make('div'),controls=make('div');box.append(title,status,detail,controls);parent.append(box);
 let active=true,running=false,current=null;
 const alive=()=>active&&g.same()&&box.isConnected;
 const run=async fn=>{if(running||!alive()||client.isBusy())return;running=true;for(const b of controls.querySelectorAll('button'))b.disabled=true;try{await fn();}catch(e){if(alive()){status.textContent='작업 확인 필요 · 보호 유지: '+String(e.message).slice(0,130);}}finally{running=false;if(alive()){refresh.disabled=false;if(current){next.disabled=!current.owned||current.phase==='IDLE'||current.phase==='UNKNOWN'||client.isBusy();cancel.disabled=!current.owned||current.phase!=='REVIEWED'||client.isBusy();}}}};
 const refresh=button('서버 진행 상태 다시 확인',()=>run(async()=>draw(await client.status())));controls.append(refresh);
 const next=button('보호 작업 계속',()=>run(async()=>{if(!current?.owned||!confirm('현재 확인된 단계부터 작업을 계속할까요?'))return;const r=await client.advance({confirmed:true});if(alive()){draw(await client.status());}onChanged(r);}));
 const cancel=button('저장 시작 전 작업 취소',()=>run(async()=>{if(current?.phase!=='REVIEWED'||!current.owned||!confirm('아직 자료 저장을 시작하지 않은 작업만 취소합니다.'))return;const r=await client.cancel({confirmed:true});if(alive())draw(await client.status());onChanged(r);}));
 controls.append(next,cancel);next.disabled=cancel.disabled=true;
 function draw(x){if(!alive())return;current=x;detail.replaceChildren();const names={IDLE:'정상 운영 가능',REVIEWED:'검토된 작업 보존 · 자료 저장 전',APPLYING:'보호된 단계별 저장',VERIFYING:'최종 서버 확인 및 잠금 해제',UNKNOWN:'서버 상태 미확인'};
  status.textContent=names[x.phase]??names.UNKNOWN;
  if(x.phase==='APPLYING'&&Number.isInteger(x.next))detail.append(make('p','저장 진행: '+x.next+' / '+x.count+' 단계'));
  if(x.phase!=='IDLE')detail.append(make('p',x.owned?'동일 MASTER가 이어서 진행할 수 있습니다.':'다른 MASTER의 보호 작업이거나 서버 확인이 필요합니다.','hint'));
  detail.append(make('p','앱을 종료해도 보호 상태는 서버에 유지됩니다. 저장 완료 전 일반 자료는 표시하지 않습니다.','hint'));
  next.textContent=x.phase==='REVIEWED'?'단계별 저장 시작':x.phase==='APPLYING'&&x.next===5?'최종 원본 확정':x.phase==='VERIFYING'?'검증 및 보호 잠금 해제':'보호 작업 계속';
  next.disabled=!x.owned||x.phase==='IDLE'||x.phase==='UNKNOWN'||!!x.busy;cancel.disabled=!x.owned||x.phase!=='REVIEWED'||!!x.busy;refresh.disabled=false;
 }
 if(initialStatus)draw(initialStatus);
 void run(async()=>draw(await client.status()));
 return {clear(){active=false;},renderStatus:draw};
}
