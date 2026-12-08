// Seven exact UI combinations, using a fresh synthetic attendance fixture per case.
import {spawn,spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
if(process.env.ATASST_LIFECYCLE_LAB!=='1'||process.env.ATASST_COMBINATION_FIXTURE!=='1'||process.env.ATASST_DRAFT_CONFIRM!=='demo-atasst-draft-010'||process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.FIREBASE_AUTH_EMULATOR_HOST!=='127.0.0.1:9099')throw Error('DEMO_ONLY');
const {chromium}=await import(pathToFileURL(join(process.env.RUNNER_TEMP,'atasst-browser-102/node_modules/playwright/index.mjs')).href);
const server=spawn(process.execPath,['local-server.mjs'],{stdio:['ignore','pipe','inherit']});
const projected=process.env.ATASST_PROJECTED_FIXTURE==='1';
const combos=projected?[[1,2,3]]:[[1],[2],[3],[1,2],[1,3],[2,3],[1,2,3]],names={1:'1 숫자',2:'2 명단',3:'3 좌석'};
let browser;
try{
 await new Promise((ok,fail)=>{server.stdout.once('data',ok);server.once('exit',code=>fail(Error('server exit '+code)));});
 browser=await chromium.launch();
 for(const [i,modes] of combos.entries()){
  const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  const page=await ctx.newPage();page.setDefaultTimeout(20000);
  await page.route('**/*',async route=>{const u=new URL(route.request().url());
   if(u.hostname==='127.0.0.1'&&['8788','8080','9099'].includes(u.port))return route.continue();
   const sdk=u.href.match(/^https:\/\/www\.gstatic\.com\/firebasejs\/11\.10\.0\/(firebase-(?:app|auth|firestore)\.js)$/);
   if(sdk)return route.fulfill({contentType:'application/javascript',headers:{'access-control-allow-origin':'*'},body:await readFile(join(process.env.RUNNER_TEMP,sdk[1]))});
   return route.abort();
  });
  page.on('dialog',d=>d.accept());page.on('pageerror',e=>console.error(e.message));
  const b=name=>page.getByRole('button',{name,exact:true}),status=page.locator('[data-lifecycle-status]'),sync=page.locator('#at-draft-sync-status');
  const click=async(name,match)=>{await b(name).click();await status.filter({hasText:match}).waitFor();};
  try{
   await page.goto('http://127.0.0.1:8788/');await page.locator('#login').click();
   await page.locator('.at-today').filter({hasText:'WEEKEND'}).waitFor();
   if(projected){
    const badge=await page.evaluate(()=>{const api=globalThis.AtRealSource103,make=(tag,t,c)=>{const e=document.createElement(tag);if(t!==undefined)e.textContent=t;if(c)e.className=c;return e;},rows=[{date:'2035-01-01',person_id:'p1',assignment_text:'사회'},{date:'2035-01-01',person_id:'p1',assignment_text:'실내 안내'},{date:'2035-01-01',person_id:'p1',assignment_text:'음향'},{date:'2035-01-02',person_id:'p1',assignment_text:'사회'},{date:'2035-01-01',person_id:'p2',assignment_text:'사회'}],index=api.multipleAppointments(rows),line=make('p','가상 성원');api.appendAppointmentBadge(line,{index,day:'2035-01-01',personId:'p1',name:'가상 성원',make});const b=line.querySelector('button'),d=line.querySelector('.at-appointment-multiple-detail'),hidden=d.hidden;b.click();const result={count:b.textContent,hidden,expanded:!d.hidden,details:d.textContent,other:index.get(JSON.stringify(['2035-01-01','p2'])).size};b.click();result.closed=d.hidden;return result;});assert.equal(badge.count,'3');assert(badge.hidden&&badge.expanded&&badge.closed&&badge.details.includes('실내 안내')&&badge.details.includes('음향')&&badge.other===1);
    await b('임명관리').click();await page.getByText('합성 갱신 임명 · 시험 성원',{exact:true}).waitFor();
    assert.equal(await page.getByText('합성 원래 임명 · 시험 성원',{exact:true}).count(),0);
    await page.getByText('독립 임명자료 버전 0 · 격리 시험',{exact:true}).waitFor();
    await page.getByText('임명 수정',{exact:true}).click();await page.getByLabel('담당 성원',{exact:true}).selectOption('lab2');
    await b('월별 임명 저장').click();await page.getByText('합성 갱신 임명 · 시험 성원 둘',{exact:true}).waitFor();
    await page.getByText('독립 임명자료 버전 1 · 격리 시험',{exact:true}).waitFor();
    await b('참석관리').click();
   }
   if(modes[0]!==2)await b(names[modes[0]]).click();
   if(modes.length>1){
    await page.locator('.at-mode-options summary').click();
    for(const n of modes.slice(1))await page.locator('.at-mode-options input').nth(n-1).check();
   }
   assert.equal(await page.locator('.at-mode-options summary').textContent(),'동시 사용 설정 · '+modes.join('+'));
   await click('집회 상태 조회','미생성');if(projected){await page.getByText('사전 승인 원본 · WEEKEND · 기초자료 버전 2',{exact:true}).waitFor();await page.getByText('독립 임명자료 버전 1 · 집회 생성 시 고정',{exact:true}).waitFor();}await click('신규 집회 생성','신규 집회 생성 완료');await click('집회 입력 원본 연결','원본 연결 완료');
   for(const n of modes){
    if(await b(names[n]).getAttribute('aria-pressed')!=='true')await b(names[n]).click();
    await b('선택 집회 기록 연결').click();await sync.filter({hasText:'서버 임시 기록 연결 · 모드 '+n}).waitFor();
    if(n===1){await b('왼쪽 청중석 증가').click();if(projected)await b('가운데 청중석 증가').click();}
    if(n===2){await b('시험 성원 대면').click();if(projected)await b('시험 성원 둘 대면').click();}
    if(n===3){
     await page.locator('[data-seat-id="s0"]').click();
     await page.locator('#real-picker [data-person-id="lab"]').click();
     await page.locator('#real-picker').getByRole('button',{name:'완료',exact:true}).click();
     if(projected){await page.locator('[data-seat-id="s1"]').click();await page.locator('#real-picker [data-person-id="lab2"]').click();await page.locator('#real-picker').getByRole('button',{name:'완료',exact:true}).click();}
    }
    if(n!==1){
     await page.locator('[data-guest-mode="'+n+'"] summary').click();
     await b('6종 입력 적용').click();
    }
    await b('모드 '+n+' 임시 저장').click();
    await sync.filter({hasText:'서버 임시 저장 확인'}).waitFor();
   }
   await click('검증 잠금','검증 잠금 완료');await click('잠긴 참석 검증 조회','상호 검증 확인');
   await page.getByText('미완료 0건 · 불일치 0건 · 공식 확정 아님',{exact:true}).waitFor();
   assert.equal(await b('공식 참석 확정').isDisabled(),true);
   for(let j=0;j<30&&await b('공식 참석 확정').isDisabled();j++)await click('검증 증빙 진행','검증 증빙');
   await click('공식 참석 확정','공식 확정 완료');
   await page.getByText('공식 기록: 버전 rev-1 · 총 '+(projected?2:1)+'명',{exact:true}).waitFor();
   if(projected){assert.equal(await b('임명관리').isDisabled(),true);await click('오늘 화면으로 돌아가기','오늘 화면 · 서버 상태 조회 필요');await b('임명관리').click();await page.getByText('합성 갱신 임명 · 시험 성원 둘',{exact:true}).waitFor();await page.getByText('월별 Excel · 격리 시험',{exact:true}).click();
    const picker=page.getByLabel('Excel 임명 종류',{exact:true}),file=page.getByLabel('월별 Excel 파일',{exact:true});let weekend;
    for(const scope of ['program_weekday','guides','sound','program_weekend']){
     await picker.selectOption(scope);
     const [download]=await Promise.all([page.waitForEvent('download'),b('현재 월 Excel 내보내기').click()]);
     const bytes=await readFile(await download.path());assert(download.suggestedFilename().endsWith('_'+scope+'.xlsx'));
     await file.setInputFiles({name:download.suggestedFilename(),mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:bytes});
     await b('Excel 변경 검토').click();await page.getByText('변경 없음 · 저장하지 않음',{exact:true}).waitFor();assert.equal(await b('담당자 교체 확정').isDisabled(),true);
     if(scope==='program_weekend')weekend=bytes;
    }
    const edited=await page.evaluate(async bytes=>{
     const intake=globalThis.AtSourceIntake105,raw=Uint8Array.from(bytes).buffer;
     let denied=false;try{await intake.readXlsx(raw,'program_weekend');}catch(e){denied=e.message.includes('독립 임명 Excel');}if(!denied)throw Error('INDEPENDENT_EXCEL_LEGACY_IMPORT_BYPASS');
     const c=await intake.readXlsx(raw,'program_weekend',{independent:true});
     if(c.program_rows.length!==1||!c.independentBinding)throw Error('EXCEL_ROUNDTRIP_FIXTURE');
     const row=c.program_rows[0];row.name='시험 성원 [lab]';
     const blob=intake.workbook([['안내',[['schema','atasst-excel-design-v2'],['spec_version','1.0'],['part','program_weekend'],['independent_month',c.independentBinding.month],['independent_digest',c.independentBinding.digest]]],['주말 프로',[['집회일','이름','임명 내용'],...c.program_rows.map(r=>[r.date,r.name,r.assignment_text])]],['공개 강연',[['연설일','회중명','연사 이름','강연 번호'],...c.public_talk_rows.map(r=>[r.date,r.congregation,r.speaker_name,r.topic_number])]]]);
     return Array.from(new Uint8Array(await blob.arrayBuffer()));
    },Array.from(weekend));
    const upload={name:'edited-synthetic-weekend.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(edited)};
    await file.setInputFiles(upload);await b('Excel 변경 검토').click();await page.getByText(/시험 성원 둘 → 시험 성원$/).waitFor();await b('담당자 교체 확정').click();
    await page.getByText('독립 임명자료 버전 2 · 격리 시험',{exact:true}).waitFor();
    await file.setInputFiles(upload);await b('Excel 변경 검토').click();await page.getByText('검토 중단 · 최신 월별 파일과 담당자 교체 내용을 확인하세요.',{exact:true}).waitFor();assert.equal(await b('담당자 교체 확정').isDisabled(),true);
    console.log('INDEPENDENT EXCEL FOUR LAYOUTS AND STALE REJECTION PASS');await b('당시 임명자료 조회').click();await page.getByText('집회 당시 임명자료 버전 1',{exact:true}).waitFor();await page.getByText('당시: 합성 갱신 임명 · 시험 성원 둘',{exact:true}).waitFor();console.log('INDEPENDENT APPOINTMENT UI CURRENT AND HISTORICAL PASS');}
   console.log('SPARK COMBINATION '+modes.join('+')+' PASS');
  }catch(e){console.error('COMBINATION '+modes.join('+'),(await page.locator('body').innerText()).slice(-4000));throw e;}
  finally{await ctx.close();}
  if(i<combos.length-1){
   const res=spawnSync(process.execPath,['reset-lifecycle-combination-fixture.mjs'],{stdio:'inherit',env:process.env});
   if(res.status!==0)throw Error('FIXTURE_RESET_FAILED');
  }
 }
 console.log(projected?'SPARK PROJECTED UI 1+2+3 PASS':'SPARK COMBINATIONS 7/7 PASS');
}finally{await browser?.close();server.kill();}
