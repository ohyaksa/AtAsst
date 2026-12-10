// ADMIN minimal read-only screen, no MASTER tools or raw source access.
// The existing authenticated client must provide server-confirmed projection.
export function createAdminReadMenu({client,session,make,button,refresh,mode1=null,mode2=null,mode3=null}){
 let active=mode2?2:1;const modes={1:mode1,2:mode2,3:mode3};let rows=null,message='참석자 명단을 조회하세요.',busy=false,generation=0;
 function clear(){generation++;rows=null;busy=false;message='참석자 명단을 조회하세요.';for(const m of Object.values(modes))m?.clear();active=mode2?2:1;}
 function invalidate(reason='서버 권한을 다시 확인하세요.'){generation++;rows=null;busy=false;message=reason;for(const m of Object.values(modes))m?.invalidate(reason);refresh();}
 function render(parent){
  const g=session();if(!g?.same())return;
  const root=make('section');root.append(make('h2','참석관리 · ADMIN'),make('p',mode1?'당일 집계 및 허용 명단 조회 · 관리자 설정 제외':'허용된 성원 명단 조회 · 참석 입력과 관리자 설정은 아직 연결되지 않았습니다.','hint'));
  const load=button('서버 명단 조회',async()=>{
   if(busy||!g.same())return;const n=++generation;busy=true;rows=null;message='서버 권한 및 명단 확인 중';refresh();
   try{const x=await client.readParticipants();if(!g.same()||n!==generation)return;if(x.role!=='ADMIN'||x.readOnly!==true||!Array.isArray(x.participants))throw Error('ADMIN_PROJECTION_INVALID');rows=x.participants;message='조회 완료 · '+rows.length+'명';}
   catch{if(g.same()&&n===generation){rows=null;message='조회 실패 · 서버 연결 및 권한 확인 필요';}}
   finally{if(g.same()&&n===generation){busy=false;refresh();}}
  });load.disabled=busy;root.append(load,make('p',message,'at-intake-status'));
  if(rows)for(const p of rows)root.append(make('p',p.displayName,'trial-person'));
  parent.append(root);if(mode1){const bar=make('div',undefined,'modes');for(const [n,m] of Object.entries(modes)){if(!m)continue;const b=button('모드 '+n,()=>{if(busy||modes[active]?.current().busy||modes[active]?.current().dirty)return;active=Number(n);refresh();});b.setAttribute('aria-pressed',String(active===Number(n)));b.disabled=busy||!!modes[active]?.current().busy||!!modes[active]?.current().dirty;bar.append(b);}parent.append(bar);if(modes[active]?.current().dirty)parent.append(make('p','모드 전환 전 저장 또는 서버 재조회가 필요합니다.','hint'));modes[active]?.render(parent);}
 }
 return Object.freeze({render,clear,invalidate,current:()=>({busy:busy||Object.values(modes).some(m=>m?.current().busy),dirty:Object.values(modes).some(m=>m?.current().dirty),hasRows:rows!==null})});
}
