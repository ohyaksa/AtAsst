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
 await page.goto('http://127.0.0.1:8788/');await page.locator('#login').click();
 await page.locator('.at-today').filter({hasText:'WEEKEND'}).waitFor();
 const button=name=>page.getByRole('button',{name,exact:true});
 await button('1 숫자').click();await button('오늘 집회 생성').click();await page.getByText('CREATED',{exact:true}).waitFor();
 async function save(){await button('오늘 집회 기록 연결').click();await button('모드 1 임시 저장').click();await page.getByText(/서버 임시 저장 확인/).first().waitFor();}
 await save();await button('공식 참석 확정').click();await page.getByText('공식 확정 완료',{exact:true}).waitFor();
 await button('확정 기록 재개방').click();await page.getByText(/재개방 완료/).waitFor();await save();
 await button('공식 참석 확정').click();await page.getByText('공식 확정 완료',{exact:true}).waitFor();
 await button('통계').click();await button('통계 조회').click();await page.getByText(/CLOSED 1건/).waitFor();
 console.log('RELEASE BROWSER lifecycle and statistics PASS');
 }catch(e){console.error((await page.locator('body').innerText()).slice(-2500));throw e;}
}finally{await browser?.close();server.kill();}
