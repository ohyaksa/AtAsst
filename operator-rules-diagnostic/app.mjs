import {PROJECT,SCOPE,validateReadOnlyGrant,inspectPublishedRules,compareSingleRules} from './readonly-rules.mjs';
// Deployment configuration intentionally empty. Never enable on shared
// ohyaksa.github.io or by entering a client ID in the application.
const approvedOrigin='',clientId='';
const el=id=>document.getElementById(id),status=el('status'),read=el('read'),clear=el('clear'),result=el('result');
let generation=0,controller=null,snapshot=null;
const reset=()=>{generation++;controller?.abort();controller=null;snapshot=null;el('summary').textContent='';el('comparison').textContent='';el('local').value='';result.hidden=true;clear.disabled=true;};
function ready(){return approvedOrigin.startsWith('https://')&&location.origin===approvedOrigin&&location.hostname!=='ohyaksa.github.io'&&window.top===window.self&&/^[0-9]+-[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(clientId);}
clear.onclick=()=>{reset();read.disabled=!ready();status.textContent='조회 결과 삭제 · 이 기기의 표시 자료만 삭제했습니다.';};
window.addEventListener('pagehide',reset);
function initialize(){
 if(!ready())return;
 const script=document.createElement('script');script.src='https://accounts.google.com/gsi/client';script.async=true;
 script.onerror=()=>{status.textContent='Google 인증 연결 실패';};
 script.onload=()=>{
  if(!ready())return;
  status.textContent='관리 인증 필요 · 읽기 전용';read.disabled=false;
  read.onclick=()=>{
   reset();const n=generation;controller=new AbortController();clear.disabled=false;read.disabled=true;
   status.textContent='Google 계정에서 읽기 권한을 확인하세요.';
   const same=()=>n===generation&&ready();
   const finish=()=>{if(same())read.disabled=false;};
   const client=google.accounts.oauth2.initTokenClient({client_id:clientId,scope:SCOPE,include_granted_scopes:false,prompt:'select_account consent',error_callback:()=>{if(same()){status.textContent='관리 인증 취소 또는 실패';finish();}},callback:async response=>{
    let grant=null;
    try{
     if(!same())return;
     grant=validateReadOnlyGrant(response);
     status.textContent='게시 Rules 조회 중';
     const checked=await inspectPublishedRules({grant,signal:controller.signal,stillCurrent:same});if(!same())return;
     snapshot=checked;
     el('summary').textContent=JSON.stringify({project:PROJECT,ruleset:checked.ruleset,updateTime:checked.updateTime,checkedAt:checked.checkedAt,manifestSha:checked.manifestSha,files:checked.files.map(({name,sha256})=>({name,sha256})),writes:0},null,2);
     result.hidden=false;status.textContent='게시 Rules 조회 완료 · 변경 없음';
    }catch(e){if(same())status.textContent='조회 실패 · 인증 범위, 권한 또는 연결 상태 확인';}
    finally{if(grant)grant.token='';if(response)response.access_token='';finish();}
   }});
   try{client.requestAccessToken();}catch{status.textContent='관리 인증 실행 실패';finish();}
  };
 };
 document.head.append(script);
}
el('download').onclick=()=>{if(!snapshot||!ready()||!confirm('보안 Rules 원본을 기기에 비공개 저장하시겠습니까?'))return;
 const blob=new Blob([JSON.stringify(snapshot,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='AtAsst-published-rules.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
el('local').onchange=async()=>{const file=el('local').files?.[0],current=snapshot,n=generation;el('comparison').textContent='';if(!file||!current||!ready())return;
 try{if(file.size>512*1024)throw Error('LIMIT');const report=await compareSingleRules(current,await file.text());if(n===generation&&el('local').files?.[0]===file)el('comparison').textContent=JSON.stringify(report,null,2);}catch{if(n===generation)el('comparison').textContent='비교 불가 · 파일 또는 복수 Rules 원본 확인';}};
initialize();
