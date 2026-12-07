// Separate browser scenario against protected Spark Rules and synthetic fixture.
import {spawn} from 'node:child_process';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
if(process.env.ATASST_LIFECYCLE_LAB!=='1'||process.env.ATASST_DRAFT_CONFIRM!=='demo-atasst-draft-010'||process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.FIREBASE_AUTH_EMULATOR_HOST!=='127.0.0.1:9099')throw Error('DEMO_ONLY');
const {chromium}=await import(pathToFileURL(join(process.env.RUNNER_TEMP,'atasst-browser-102/node_modules/playwright/index.mjs')).href);
const server=spawn(process.execPath,['local-server.mjs'],{stdio:['ignore','pipe','inherit']});
let browser;
try{
 await new Promise((ok,fail)=>{server.stdout.once('data',ok);server.once('exit',code=>fail(Error('server exit '+code)));});
 browser=await chromium.launch();
 const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 page.setDefaultTimeout(20000);
 await page.route('**/*',async route=>{const url=new URL(route.request().url());
  if(url.hostname==='127.0.0.1'&&['8788','8080','9099'].includes(url.port))return route.continue();
  const sdk=url.href.match(/^https:\/\/www\.gstatic\.com\/firebasejs\/11\.10\.0\/(firebase-(?:app|auth|firestore)\.js)$/);
  if(sdk)return route.fulfill({contentType:'application/javascript',headers:{'access-control-allow-origin':'*'},body:await readFile(join(process.env.RUNNER_TEMP,sdk[1]))});
  return route.abort();
 });
 page.on('dialog',d=>d.accept());page.on('pageerror',e=>console.error(e.message));
 const button=name=>page.getByRole('button',{name,exact:true}),status=page.locator('[data-lifecycle-status]');
 const wait=async str=>{await status.filter({hasText:str}).waitFor();};
 const click=async(name,str)=>{await button(name).click();await wait(str);};
 try{
 await page.goto('http://127.0.0.1:8788/');await page.locator('#login').click();
 await page.locator('.at-today').filter({hasText:'WEEKEND'}).waitFor();
 await button('1 숫자').click();
 // Select only mode 1 through existing UI; this is the existing mode selector contract.
 await click('집회 상태 조회','미생성');
 await click('신규 집회 생성','신규 집회 생성 완료');
 await click('집회 입력 원본 연결','원본 연결 완료');
 await button('선택 집회 기록 연결').click();
 await page.getByRole('button',{name:'연단 증가',exact:true}).click();
 await click('검증 잠금','미저장 입력');
 await button('모드 1 임시 저장').click();
 await page.getByText(/서버 임시 저장 확인/).first().waitFor();
 await click('검증 잠금','검증 잠금 완료');
 await click('잠긴 참석 검증 조회','상호 검증 확인');
 assert.equal(await button('공식 참석 확정').isDisabled(),true);
 for(let i=0;i<30&&await button('공식 참석 확정').isDisabled();i++)await click('검증 증빙 진행','검증 증빙');
 await click('공식 참석 확정','공식 확정 완료');
 await click('기존 공식 기록 조회','기존 공식 기록 확인');
 await page.getByText('공식 기록: 버전 rev-1 · 총 1명',{exact:true}).waitFor();
 await click('확정 기록 재개방','재개방 시작');
 await page.reload();await page.locator('.at-today').filter({hasText:'WEEKEND'}).waitFor();
 await click('집회 상태 조회','재개방 복사 중');
 await click('기존 공식 기록 조회','기존 공식 기록 확인');
 await click('재개방 복사 진행','복사 완료');
 await click('수정 버전 활성화','수정 버전 활성화');
 await click('집회 입력 원본 연결','원본 연결 완료');
 await button('선택 집회 기록 연결').click();
 await page.getByRole('button',{name:'연단 증가',exact:true}).click();
 await button('모드 1 임시 저장').click();await page.getByText(/서버 임시 저장 확인/).first().waitFor();
 await click('수정 중단 · 기존 공식 기록 유지','수정 중단');
 await click('기존 공식 기록 조회','기존 공식 기록 확인');
 await page.getByText('공식 기록: 버전 rev-1 · 총 1명',{exact:true}).waitFor();
 console.log('SPARK LIFECYCLE BROWSER protected provision, dirty block, locked review, proof, close, reload, reopen, abandon PASS');
 }catch(e){console.error((await page.locator('body').innerText()).slice(-3500));throw e;}
}finally{await browser?.close();server.kill();}
