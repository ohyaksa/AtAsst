// ADMIN minimal read-only screen, no MASTER tools or raw source access.
// The existing authenticated client must provide server-confirmed projection.
export function createAdminReadMenu({client,session,make,button,refresh}){
 let rows=null,message='참석자 명단을 조회하세요.',busy=false,generation=0;
 function clear(){generation++;rows=null;busy=false;message='참석자 명단을 조회하세요.';}
 function invalidate(reason='서버 권한을 다시 확인하세요.'){clear();message=reason;refresh();}
 function render(parent){
  const g=session();if(!g?.same())return;
  const root=make('section');root.append(make('h2','참석관리 · ADMIN'),make('p','허용된 성원 명단 조회 · 참석 입력과 관리자 설정은 아직 연결되지 않았습니다.','hint'));
  const load=button('서버 명단 조회',async()=>{
   if(busy||!g.same())return;const n=++generation;busy=true;rows=null;message='서버 권한 및 명단 확인 중';refresh();
   try{const x=await client.readParticipants();if(!g.same()||n!==generation)return;if(x.role!=='ADMIN'||x.readOnly!==true||!Array.isArray(x.participants))throw Error('ADMIN_PROJECTION_INVALID');rows=x.participants;message='조회 완료 · '+rows.length+'명';}
   catch{if(g.same()&&n===generation){rows=null;message='조회 실패 · 서버 연결 및 권한 확인 필요';}}
   finally{if(g.same()&&n===generation){busy=false;refresh();}}
  });load.disabled=busy;root.append(load,make('p',message,'at-intake-status'));
  if(rows)for(const p of rows)root.append(make('p',p.displayName,'trial-person'));
  parent.append(root);
 }
 return Object.freeze({render,clear,invalidate,current:()=>({busy,hasRows:rows!==null})});
}
