/* Section-based settings navigation, uses existing authorized source editor. No new server writes. */
(function(root){"use strict";
 const entries=[
 ["people","성원 및 집단 관리","성원 추가·수정, 소속 변경","users"],
 ["vehicles","차량 자료 관리","등록 차량 추가·수정","car"],
 ["meeting_dates","집회 일정 관리","날짜 및 집회 유형","calendar"],
 ["seats","좌석 배치 관리","좌석 및 기타 공간 자료","seat"],
 ["appointments","임명표 관리","프로·안내인·확성부 임명 추가·수정","calendar"],
 ["excel","Excel 자료 관리","6종 파일 백업 및 불러오기","file"],
 ["versions","데이터 버전 관리","현재 서버 버전 및 자료 확인","database"],
 ["haptic","진동 설정 및 시험","버튼별 진동 작동 확인","vibrate"],
 ["permissions","사용자 및 권한 관리","현재 관리자 권한 확인","shield"]];
 const dataKeys=["people","vehicles","meeting_dates","seats","appointments"];
 const paths={users:"M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M22 21v-2a4 4 0 0 0-3-3.9 M16 3.2a4 4 0 0 1 0 7.6 M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8",car:"M5 17h14 M3 17v3 M21 17v3 M3 17V9l3-6h12l3 6v8H3 M3 9h18 M7 13h2 M15 13h2",calendar:"M3 5h18v16H3z M7 2v6 M17 2v6 M3 10h18",seat:"M5 12V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v7 M3 12h18v7H3z M5 19v3 M19 19v3",file:"M5 2h10l4 4v16H5z M14 2v5h5 M8 12h8 M8 16h8",database:"M3 6a9 4 0 1 0 18 0 9 4 0 1 0-18 0 M3 6v12a9 4 0 0 0 18 0V6 M3 12a9 4 0 0 0 18 0",vibrate:"M8 3h8v18H8z M4 7v10 M20 7v10 M2 9v6 M22 9v6",shield:"M12 2l9 4v6c0 5-4 8-9 10-5-2-9-5-9-10V6z M8 12l3 3 5-6"};
 function icon(k){const ns="http://www.w3.org/2000/svg",svg=document.createElementNS(ns,"svg"),p=document.createElementNS(ns,"path");svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("aria-hidden","true");svg.setAttribute("fill","none");svg.setAttribute("stroke","currentColor");svg.setAttribute("stroke-width","1.7");svg.setAttribute("stroke-linecap","round");svg.setAttribute("stroke-linejoin","round");p.setAttribute("d",paths[k]);svg.append(p);return svg;}
 function create({make,button,authorized,refresh,intake,readState,checkRole,adminManager=null,versionManager=null}){
  let current="home",epoch=0,version=null,history=[],versionStatus="",roleStatus="",busy=false;
  function clear(){epoch++;current="home";version=null;history=[];versionStatus="";roleStatus="";busy=false;}
  async function showVersion(){const e=epoch;busy=true;version=null;history=[];versionStatus="서버 확인 중";refresh();try{const v=await readState();const rows=versionManager&&v.data?await versionManager.versions():[];if(e===epoch&&authorized()){version=v;history=rows;versionStatus=v.data?"현재 서버 자료 확인 완료":"등록된 자료 없음";}}catch{if(e===epoch&&authorized())versionStatus="서버 자료 확인 실패";}finally{if(e===epoch&&authorized()){busy=false;refresh();}}}
  async function role(){const e=epoch;busy=true;roleStatus="권한 확인 중";refresh();try{const s=await checkRole();if(e===epoch&&authorized())roleStatus=s;}catch{if(e===epoch&&authorized())roleStatus="권한 재확인 실패";}finally{if(e===epoch&&authorized()){busy=false;refresh();}}}
  function go(k){if(!authorized()||busy||intake.isBusy())return;root.AtHaptic?.play("select");current=k;refresh();if(dataKeys.includes(k))void intake.openSection(k);else if(k==="versions")void showVersion();}
  function renderRestore(parent){
   if(!versionManager){parent.append(make("p","이전 버전은 서버에 보존됩니다. 이전 버전 목록·복원 기능은 아직 연결되지 않았습니다.","hint"));return;}
   const candidates=history.filter(row=>!row.current&&/^[a-f0-9]{64}$/.test(row.sha256));
   if(!candidates.length){parent.append(make("p","복원할 이전 버전이 없습니다."));return;}
   const select=make("select"),reason=make("input"),status=make("p","","hint");
   select.setAttribute("aria-label","복원할 원본 버전");reason.setAttribute("aria-label","원본 복원 사유");reason.maxLength=300;
   for(const row of candidates){const stamp=row.created_ms==null?"":new Intl.DateTimeFormat("ko-KR",{timeZone:"Asia/Seoul",dateStyle:"short",timeStyle:"short"}).format(row.created_ms)+" · ";
    const option=make("option",stamp+row.sha256.slice(0,12));option.value=row.sha256;option.title=row.sha256;select.append(option);}
   const apply=button("선택한 버전 복원",async()=>{
    const e=epoch,why=reason.value.trim(),sha256=select.value;
    if(!why){status.textContent="복원 사유를 입력하세요.";return;}
    if(busy||!authorized()||!root.confirm("현재 자료를 선택한 버전으로 복원할까요?"))return;
    const req={sha256,expectedRevision:version.revision,expectedSha:version.sha256,reason:why,operationId:root.crypto.randomUUID()};
    busy=true;apply.disabled=true;
    try{const result=await versionManager.restore(req);if(e!==epoch||!authorized())return;
     if(result.sha256!==sha256||result.revision!==req.expectedRevision+1)throw Error("UNVERIFIED_RESTORE");
     await showVersion();
    }catch{if(e===epoch&&authorized())status.textContent="복원 결과 미확인 · 현재 서버 버전을 다시 확인하세요.";}
    finally{if(e===epoch)busy=false;}
   });
   const form=make("div",undefined,"at-version-restore");reason.placeholder="복원 사유";form.append(select,reason,apply,status);parent.append(form);
  }
  function renderAdmin(parent){
   if(!adminManager){parent.append(make("p","ADMIN 관리 서버 연결 전 · 계정 변경 비활성화","hint"));return;}
   const e=epoch,box=make("section"),uid=make("input"),result=make("div"),status=make("p","","hint");let seq=0;
   const active=()=>epoch===e&&current==="permissions"&&authorized()&&box.isConnected;
   uid.type="text";uid.placeholder="기존 ADMIN UID";uid.setAttribute("aria-label","기존 ADMIN UID");uid.autocomplete="off";uid.maxLength=120;
   const query=button("관리자 상태 조회",async()=>{const k=++seq,targetUid=uid.value.trim();result.replaceChildren();status.textContent="서버 확인 중";query.disabled=true;
    try{const a=await adminManager.inspect({targetUid});if(!active()||k!==seq)return;if(a.uid!==targetUid||a.role!=="ADMIN"||!["ACTIVE","SUSPENDED"].includes(a.account_status)||!Number.isSafeInteger(a.version)||a.version<0)throw Error("INVALID_ADMIN_RESPONSE");
     result.append(make("p","ADMIN · "+(a.account_status==="ACTIVE"?"활성":"정지")+" · 버전 "+a.version));
     const reason=make("textarea");reason.rows=2;reason.maxLength=300;reason.placeholder="변경 사유";reason.setAttribute("aria-label","관리자 변경 사유");
     const next=a.account_status==="ACTIVE"?"SUSPENDED":"ACTIVE",label=next==="SUSPENDED"?"관리자 권한 정지":"관리자 권한 복구";
     const apply=button(label,async()=>{if(!active()||k!==seq)return;const why=reason.value.trim();if(!why){status.textContent="변경 사유를 입력하세요.";return;}
      if(!root.confirm(label+"을 실행하시겠습니까?"))return;const operationId=root.crypto.randomUUID();apply.disabled=true;query.disabled=true;uid.disabled=true;
      try{const x=await adminManager.change({targetUid,expectedStatus:a.account_status,expectedVersion:a.version,nextStatus:next,operationId,reason:why});if(!active()||k!==seq)return;
       result.replaceChildren();status.textContent=x.account_status===next&&x.version===a.version+1?"서버 변경 확인 완료 · 다시 조회하세요.":"변경 상태 재조회 필요";
      }catch{if(active()&&k===seq){result.replaceChildren();status.textContent="변경 결과 미확인 · 다시 조회하세요. 자동 재시도하지 않습니다.";}}
      finally{if(active()&&k===seq){uid.disabled=false;query.disabled=false;}}
     });apply.disabled=next==="ACTIVE"&&!a.person_active;result.append(reason,apply);
     if(adminManager.permission){
      const perm=await adminManager.permission({targetUid});if(!active()||k!==seq)return;
      const label=perm.allow?"임명 편집 권한 회수":"임명 편집 권한 부여";
      const toggle=button(label,async()=>{if(!active()||k!==seq||!root.confirm(label+"를 적용할까요?"))return;
       toggle.disabled=true;try{await adminManager.setPermission({targetUid,allow:!perm.allow,expectedVersion:perm.version});
        if(active()&&k===seq){result.replaceChildren();status.textContent="권한 변경 완료 · 다시 조회하세요.";}}
       catch{if(active()&&k===seq)status.textContent="권한 변경 결과 재조회 필요";}
      });result.append(toggle);
     }status.textContent="조회 완료";
    }catch{if(active()&&k===seq)status.textContent="관리자 조회 실패";}finally{if(active()&&k===seq)query.disabled=false;}
   });
   uid.oninput=()=>{seq++;result.replaceChildren();query.disabled=false;status.textContent="";};box.append(make("h4","기존 ADMIN 관리"),uid,query,result,status);parent.append(box);
  }
  function render(parent){if(!authorized())return;
   if(current==="home"){const grid=make("div",undefined,"at-settings-menu");for(const [key,label,desc,symbol] of entries){const b=button("",()=>go(key));b.dataset.settingsSection=key;b.className="at-settings-tile";const mark=make("span",undefined,"at-settings-icon");mark.append(icon(symbol));const body=make("span",undefined,"at-settings-label");body.append(make("strong",label),make("small",desc));b.append(mark,body,make("span","›","at-settings-chevron"));grid.append(b);}parent.append(grid);return;}
   const back=button("‹ 설정 목록",()=>go("home"));back.className="at-settings-back";back.disabled=busy||intake.isBusy();parent.append(back,make("h3",entries.find(x=>x[0]===current)[1]));
   if(dataKeys.includes(current)||current==="excel"){intake.render(parent,current);return;}
   if(current==="haptic"){root.AtHaptic?.render(parent);return;}
   if(current==="versions"){parent.append(make("p",versionStatus,"at-intake-status"));if(version?.data){parent.append(make("p","현재 버전: "+version.revision),make("p","성원 "+version.data.people.length+"명 · 차량 "+version.data.vehicles.length+"건 · 집회일 "+version.data.meeting_dates.length+"건 · 좌석/공간 "+version.data.seats.length+"개"));renderRestore(parent);}const b=button("현재 서버 버전 다시 확인",showVersion);b.disabled=busy;parent.append(b);return;}
   if(current==="permissions"){parent.append(make("p","현재 로그인: MASTER_ADMIN · ACTIVE"),make("p","신규 계정 발급·인증 복구·세부 업무 권한은 별도 연결 대상입니다.","hint"));const b=button("현재 권한 서버 재확인",role);b.disabled=busy;parent.append(b,make("p",roleStatus||"서버 재확인 대기","at-intake-status"));renderAdmin(parent);}
  }
  return {clear,section:()=>current,render};
 }
 root.AtSettings=Object.freeze({create});
})(globalThis);
