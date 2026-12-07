import {spawn} from 'node:child_process';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readFile} from 'node:fs/promises';
const {chromium}=await import(pathToFileURL(join(process.env.RUNNER_TEMP,'atasst-browser-102/node_modules/playwright/index.mjs')).href);
const server=spawn(process.execPath,['local-server.mjs'],{stdio:['ignore','pipe','inherit']});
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
 page.on('dialog',d=>d.accept(d.type()==='prompt'?'합성 시험':undefined));
 page.on('pageerror',e=>console.error(e.message));
 try{
 // Fail explicitly on an incomplete local module allowlist before login.
 for(const path of ['/closed-stats-ui.mjs','/attendance-spark-statistics-candidate.mjs','/server/mode-summary.mjs']){
  const response=await page.request.get('http://127.0.0.1:8788'+path);
  if(!response.ok()||!(response.headers()['content-type']??'').includes('javascript'))throw Error('RELEASE_MODULE_UNAVAILABLE '+path+' '+response.status());
 }
 await page.goto('http://127.0.0.1:8788/');await page.locator('#login').click();
 await page.locator('.at-today').filter({hasText:'WEEKEND'}).waitFor();
 const button=name=>page.getByRole('button',{name,exact:true});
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
 await page.getByLabel('기록 조회일').fill(date);await button('집회 당시 원본 열기').click();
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
 await button('‹ 설정 목록').click();await page.locator('[data-settings-section="permissions"]').click();
 await page.getByLabel('기존 ADMIN UID').fill('lab-admin');await button('관리자 상태 조회').click();
 await button('임명 편집 권한 부여').click();await page.getByText('권한 변경 완료 · 다시 조회하세요.').waitFor();
 await button('관리자 상태 조회').click();await button('임명 편집 권한 회수').click();
 await page.getByText('권한 변경 완료 · 다시 조회하세요.').waitFor();
 console.log('RELEASE BROWSER lifecycle, statistics, appointment and restore PASS');
 }catch(e){console.error((await page.locator('body').innerText()).slice(-2500));throw e;}
}finally{await browser?.close();server.kill();}
