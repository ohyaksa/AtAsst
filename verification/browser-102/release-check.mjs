import {spawn} from 'node:child_process';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readFile} from 'node:fs/promises';
const {chromium}=await import(pathToFileURL(join(process.env.RUNNER_TEMP,'atasst-browser-102/node_modules/playwright/index.mjs')).href);
const server=spawn(process.execPath,['local-server.mjs'],{stdio:['ignore','pipe','inherit']});
const reference=process.env.ATASST_REFERENCE_EXCEL_LAB==='1';
let browser;
try{
 await new Promise((ok,fail)=>{server.stdout.once('data',ok);server.once('exit',code=>fail(Error('server exit '+code)));});
 browser=await chromium.launch();const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 page.setDefaultTimeout(15000);
 await page.route('**/*',async route=>{const url=new URL(route.request().url());
  if(url.hostname==='127.0.0.1'&&['8788','8080','9099'].includes(url.port))return route.continue();
  const sdk=url.href.match(/^https:\/\/www\.gstatic\.com\/firebasejs\/11\.10\.0\/(firebase-(?:app|auth|firestore)\.js)$/);
  if(sdk)return route.fulfill({contentType:'application/javascript',headers:{'access-control-allow-origin':'*'},body:await readFile(join(process.env.RUNNER_TEMP,sdk[1]))});
  return route.abort();});
 page.on('dialog',d=>d.accept(d.type()==='prompt'?(reference?'NEW':'합성 시험'):undefined));
 page.on('pageerror',e=>console.error(e.message));
 try{
 // Fail explicitly on an incomplete local module allowlist before login.
 for(const path of ['/closed-stats-ui.mjs','/attendance-spark-statistics-candidate.mjs','/server/mode-summary.mjs','/atasst-official-input-candidate.mjs','/atasst-operational-archive-xlsx-candidate.mjs']){
  const response=await page.request.get('http://127.0.0.1:8788'+path);
  if(!response.ok()||!(response.headers()['content-type']??'').includes('javascript'))throw Error('RELEASE_MODULE_UNAVAILABLE '+path+' '+response.status());
 }
 await page.goto('http://127.0.0.1:8788/');await page.locator('#login').click();
 await page.locator('.at-today').filter({hasText:'WEEKEND'}).waitFor();
 const button=name=>page.getByRole('button',{name,exact:true});
 if(process.env.ATASST_PHONE_PREP==='1'){
  await button('설정').click();await page.getByText('기초자료 등록 및 집회 준비',{exact:true}).click();
  await page.getByText('독립 검토자 권한 없음',{exact:true}).waitFor();
  if(await button('독립 검토 승인').isVisible())throw Error('UNASSIGNED_REVIEWER_BUTTON_VISIBLE');
  await button('등록 이어서 진행').click();await page.getByText('먼저 승인된 등록 범위를 조회하세요.',{exact:true}).waitFor();
  const packet=await page.evaluate(async()=>{
   const {sealPhoneSteps}=await import('/attendance-phone-plan-format.mjs');
   return {schema:'phone-private-plan-v1',job:'mobile-test',sourceSha:'a'.repeat(64),sourceRevision:1,...await sealPhoneSteps([{kind:'groups',key:'g1',parent:'',row:{group_id:'g1',group_name:'Synthetic',active_state:'ACTIVE'}}])};
  });
  await page.getByLabel('검토한 비공개 등록 계획').setInputFiles({name:'synthetic.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(packet))});
  await button('원본과 등록 계획 사전 검토').click();await page.getByText('등록 대상 1건 · 대조할 SHA-256 '+packet.rootHash,{exact:true}).waitFor();
  await button('등록 계획 대조 및 적재').click();await page.getByText('승인 원본·연결 상태를 확인한 뒤 진행 상황을 다시 조회하세요.',{exact:true}).waitFor();
  console.log('PHONE BROWSER private plan review and missing approval rejection PASS');
 }else if(reference){
  await button('설정').click();await page.locator('[data-settings-section="excel"]').click();
  const files=await page.evaluate(async()=>{
   const {workbook,SPECS}=globalThis.AtSourceIntake105;
   const info=part=>['안내',[['schema','atasst-excel-design-v2'],['part',part],['spec_version','1.0']]];
   const today=new Date(Date.now()+9*3600000).toISOString().slice(0,10);
   const rows={meeting_dates:[[today,'WEEKEND','일요일','1']],seats:['left','center','right'].map((k,i)=>['s'+i,k,k,i+1,1,1]),source_files:[]};
   const catalog=[['번호','공개 강연 제목','사용 여부',...Array.from({length:20},(_,i)=>'연설일 '+(i+1))],...Array.from({length:194},(_,i)=>[i+1,i<162?'시험 제목 '+(i+1):'사용하지 않음',i<162?'사용':'미사용'])];
   const other=workbook([info('other'),...SPECS.filter(([,k])=>Object.hasOwn(rows,k)).map(([name,k,cols])=>[name,[cols,...rows[k]]]),['공개 강연 제목',catalog]]);
   const weekend=workbook([info('program_weekend'),['주말 프로',[['집회일','이름','임명 내용'],['2035-01-07','시험 성원','사회']]],['공개 강연',[['연설일','회중명','연사 이름','강연 번호'],['2035-01-07','시험 회중','시험 연사','2']]]]);
   return Promise.all([other,weekend].map(async f=>Array.from(new Uint8Array(await f.arrayBuffer()))));
  });
  const upload=(part,data)=>page.locator('[data-part="'+part+'"] input').setInputFiles({name:part+'.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(data)});
  await Promise.all([page.waitForResponse(r=>r.url().endsWith('/reference/initialize')&&r.ok()),upload('other',files[0])]);
  await page.locator('[data-part="program_weekend"] input:enabled').waitFor();
  await upload('program_weekend',files[1]);await button('주말 임명·공개 강연 통합 저장').click();
  await page.getByText(/통합 저장 및 재조회 PASS/).waitFor();
  await button('임명관리').click();await page.getByLabel('임명 조회 월').fill('2035-01');await button('월별 임명 조회').click();
  await page.getByText('제2번. 시험 제목 2 · 시험 연사',{exact:true}).waitFor();
  await page.getByText('임명 수정',{exact:true}).click();
  await page.getByLabel('임명 내용',{exact:true}).fill('사회자 변경');
  await button('월별 임명 저장').click();await page.getByText('사회자 변경 · 시험 성원',{exact:true}).waitFor();
  await page.route('**/reference/month',route=>route.abort('internetdisconnected'));
  await button('월별 임명 조회').click();await page.getByText('월별 자료 조회 실패',{exact:true}).waitFor();
  await page.unroute('**/reference/month');await button('월별 임명 조회').click();
  await page.getByText('제2번. 시험 제목 2 · 시험 연사',{exact:true}).waitFor();
  await button('설정').click();
  for(const part of ['roster','program_weekday','program_weekend','guides','sound','other','full']){
   const action=part==='full'?button('전체자료 백업하기'):page.locator('[data-part="'+part+'"]').getByRole('button',{name:'Excel 백업',exact:true});
   const [download]=await Promise.all([page.waitForEvent('download'),action.click()]);
   const bytes=Array.from(await readFile(await download.path()));
   await page.evaluate(async({part,bytes})=>{
    const data=await AtSourceIntake105.readXlsx(Uint8Array.from(bytes).buffer,part==='full'?undefined:part);
    if(part==='full'){
     if(!data.verified||data.talk.history.length!==1)throw Error('FULL_BACKUP_HISTORY');
    }else{
     if(data.import_schema!=='atasst-excel-design-v2'||data.part!==part)throw Error('BACKUP_SCHEMA');
     if(part==='program_weekend'&&!data.public_talk_rows.some(t=>t.topic_number===2))throw Error('WEEKEND_BACKUP_MISSING_TALK');
    }
   },{part,bytes});
  }
  console.log('REFERENCE EXCEL BROWSER initialization, upload, joint commit and month read PASS');
 }else{
 await button('1 숫자').click();await button('오늘 집회 생성').click();await page.getByText('CREATED',{exact:true}).waitFor();
 async function save(){await button('오늘 집회 기록 연결').click();await button('모드 1 임시 저장').click();await page.getByText(/서버 임시 저장 확인/).first().waitFor();}
 await save();await button('공식 참석 확정').click();await page.getByText('공식 확정 완료',{exact:true}).waitFor();
 await button('확정 기록 재개방').click();await page.getByText(/재개방 완료/).waitFor();await save();
 await button('공식 참석 확정').click();await page.getByText('공식 확정 완료',{exact:true}).waitFor();
 await button('통계').click();await button('통계 조회').click();await page.getByText(/CLOSED 1건/).waitFor();
 await button('임명관리').click();
 const date=new Date(Date.now()+9*3600000).toISOString().slice(0,10);
 for(const [label,value] of [['집회일',date],['집회 유형','WEEKEND'],['성원 ID','lab'],['원본 행','1'],['원본 열','1'],['임명 내용','합성 안내 임명'],['변경 사유','격리 검증']])await page.getByLabel(label,{exact:true}).fill(value);
 await Promise.all([page.waitForResponse(r=>r.url().endsWith('/source/appointment')&&r.status()===200),button('임명 저장').click()]);
 await button('참석관리').click();
 await page.getByLabel('기록 조회일').fill(date);
 await button('임명관리').click();await button('참석관리').click();
 if(await page.getByLabel('기록 조회일').inputValue()!==date)throw Error('HISTORY_DATE_LOST');
 await button('집회 당시 원본 열기').click();
 await button('오늘 화면으로 돌아가기').waitFor();await button('확정 기록 재개방').click();await page.getByText(/재개방 완료/).waitFor();
 await button('선택 집회 기록 연결').click();await page.getByRole('button',{name:'연단 증가',exact:true}).click();
 await button('모드 1 임시 저장').click();await page.getByText(/서버 임시 저장 확인/).first().waitFor();
 await button('공식 참석 확정').click();await page.getByText('공식 확정 완료',{exact:true}).waitFor();
 await button('오늘 화면으로 돌아가기').click();
 await button('설정').click();await page.locator('[data-settings-section="excel"]').click();
 const [backup]=await Promise.all([page.waitForEvent('download'),button('전체자료 백업하기').click()]);
 const backupPath=await backup.path();if(!backupPath)throw Error('FULL_BACKUP_FILE_MISSING');
 await button('‹ 설정 목록').click();await page.locator('[data-settings-section="versions"]').click();
 await page.getByText('현재 버전: 2',{exact:true}).waitFor();await page.getByLabel('원본 복원 사유').fill('합성 복원');
 await button('선택한 버전 복원').click();await page.getByText('현재 버전: 3',{exact:true}).waitFor();
 await button('‹ 설정 목록').click();await page.locator('[data-settings-section="excel"]').click();
 await page.getByLabel('전체자료 복원하기',{exact:true}).setInputFiles({name:'verified-full-backup.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:await readFile(backupPath)});
 await page.getByText(/백업 무결성 확인/).waitFor();
 await button('변경사항 저장 및 반영').click();await page.getByText('전체 원본 복원 및 서버 재조회 PASS',{exact:true}).waitFor();
 await button('‹ 설정 목록').click();await page.locator('[data-settings-section="versions"]').click();await page.getByText('현재 버전: 4',{exact:true}).waitFor();
 await button('‹ 설정 목록').click();await page.locator('[data-settings-section="excel"]').click();
 const denied=await page.request.post('http://127.0.0.1:8788/archive/export',{data:{confirmed:true}});if(denied.status()!==401)throw Error('ARCHIVE_ANON_ALLOWED');
 const [archiveFile]=await Promise.all([page.waitForEvent('download',{timeout:120000}),button('전체 DB 백업 Excel 생성 (격리)').click()]);
 await page.getByText(/전체 백업 파일 생성·검증 완료/).waitFor();
 const archiveBytes=await readFile(await archiveFile.path());await page.getByLabel('전체 DB 백업 검증 파일').setInputFiles({name:'verified-archive.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:archiveBytes});await button('복원 전 전체 백업 검증').click();await page.getByText(/복원 전 파일 무결성 확인 완료.*서버 쓰기 없음/).waitFor();
 await button('‹ 설정 목록').click();await page.locator('[data-settings-section="versions"]').click();await page.getByText('현재 버전: 4',{exact:true}).waitFor();console.log('FULL ARCHIVE PHONE BROWSER download and local verification PASS');
 await button('‹ 설정 목록').click();await page.locator('[data-settings-section="permissions"]').click();
 await page.getByLabel('기존 ADMIN UID').fill('lab-admin');await button('관리자 상태 조회').click();
 await button('임명 편집 권한 부여').click();await page.getByText('권한 변경 완료 · 다시 조회하세요.').waitFor();
 await button('관리자 상태 조회').click();await button('임명 편집 권한 회수').click();
 await page.getByText('권한 변경 완료 · 다시 조회하세요.').waitFor();
 console.log('RELEASE BROWSER lifecycle, statistics, appointment and restore PASS');
 }
 }catch(e){console.error((await page.locator('body').innerText()).slice(-2500));throw e;}
}finally{await browser?.close();server.kill();}
