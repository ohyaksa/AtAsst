import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const {chromium}=await import(pathToFileURL(join(process.env.RUNNER_TEMP,'atasst-browser-102/node_modules/playwright/index.mjs')).href);
const allowed=new Set(['index.html','integrated-demo-099.html','mode1-ui-100.css','mode1-ui-100.js','theme-102.css','real-source-103.js','real-source-103.css','source-intake-105.js']);
const server=createServer(async(req,res)=>{const p=new URL(req.url,'http://localhost').pathname.slice(1)||'index.html';if(!allowed.has(p)){res.writeHead(404);res.end();return;}try{const file=await readFile(p);res.writeHead(200,{'Content-Type':p.endsWith('.css')?'text/css':p.endsWith('.js')?'application/javascript':'text/html; charset=utf-8'});res.end(file);}catch{res.writeHead(500);res.end();}});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true});
let count=0;
const pass=label=>{count++;console.log('PASS '+label);};
try{
 // Pure coordinate contract checks only: no personal records or database writes.
 await import('../../real-source-103.js');
 const {seatSequence,nextVacant,mode2Unselected,mode2Complete,mode2NameToggle}=globalThis.AtRealSource103;
 const coordinates=[{seat_id:'r2c2',kind:'left',source_row:2,source_col:2},{seat_id:'r1c3',kind:'left',source_row:1,source_col:3},{seat_id:'r1c1',kind:'left',source_row:1,source_col:1},{seat_id:'r2c1',kind:'left',source_row:2,source_col:1},{seat_id:'r1c2',kind:'left',source_row:1,source_col:2},{seat_id:'other',kind:'right',source_row:1,source_col:1}];
 const seq=seatSequence(coordinates,'r1c2');
 assert.deepEqual(seq,['r1c2','r1c3','r2c1','r2c2']);pass('seat order starts at selected seat, right then next row, same zone');
 assert.deepEqual(nextVacant(seq,0,new Map()),{id:'r1c2',index:0});pass('first selection uses start seat');
 const assigned=new Map([['x','r1c2'],['y','r2c1']]);
 assert.deepEqual(nextVacant(seq,0,assigned),{id:'r1c3',index:1});pass('occupied start is skipped');
 assert.deepEqual(nextVacant(seq,2,assigned),{id:'r2c2',index:3});pass('occupied next-row seat is skipped');
 assert.equal(nextVacant(seq,4,assigned),null);pass('end stops without wrapping or changing zone');
 assert.equal(nextVacant(seq,0,new Map(seq.map((s,i)=>[i,s]))),null);pass('full zone blocks assignment');
 assert.deepEqual(seatSequence(coordinates,'missing'),[]);pass('unknown seat produces no sequence');
 const ids=['a','b','c','d'].map(person_id=>({person_id})), attendance=new Map([['a','IN_PERSON'],['b','ZOOM']]);
 assert.deepEqual(mode2Unselected(ids,attendance),['c','d']);pass('mode2 missing uses full roster');
 assert.equal(mode2Complete(ids,attendance,false),null);assert.equal(attendance.size,2);pass('mode2 cancellation is zero change');
 mode2NameToggle(attendance,'c');assert.equal(attendance.get('c'),'ABSENT');mode2NameToggle(attendance,'c');assert(!attendance.has('c'));pass('mode2 name absence and undo');
 mode2NameToggle(attendance,'a');assert.equal(attendance.get('a'),'ABSENT');attendance.set('a','IN_PERSON');pass('mode2 attendance can be corrected');
 const completed=mode2Complete(ids,attendance,true);assert.deepEqual([...completed],[['a','IN_PERSON'],['b','ZOOM'],['c','ABSENT'],['d','ABSENT']]);assert.equal(attendance.size,2);pass('mode2 consent fills missing only');
 assert.deepEqual([...mode2Complete(ids,completed,false)],[...completed]);pass('mode2 complete with no missing needs no confirmation');
 for(const file of ['index.html','integrated-demo-099.html']){
  const context=await browser.newContext({viewport:{width:390,height:844}});
  // Browser must never contact Firebase, even for public config.
  await context.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
  await page.goto(origin+'/'+file);
  const cards=page.locator('.at-mode1-grid>.at-count-card');
  await cards.first().waitFor();
  assert.equal(await cards.count(),6);pass(file+' six counters');
  const nav=page.locator(file==='index.html'?'#nav':'.main-nav');
  assert.equal(await nav.evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length),5);pass(file+' five-column navigation');
  for(const width of [320,360,390,430,800]){
   await page.setViewportSize({width,height:844});
   const boxes=await cards.evaluateAll(es=>es.map(e=>{const r=e.getBoundingClientRect();const bs=[...e.querySelectorAll('.at-round-step')].map(b=>{const q=b.getBoundingClientRect();return {left:q.left,right:q.right,width:q.width,height:q.height};});return {top:r.top,left:r.left,right:r.right,buttons:bs};}));
   assert.equal(boxes[1].top,boxes[2].top);assert.equal(boxes[2].top,boxes[3].top);assert.equal(boxes[4].top,boxes[5].top);assert(boxes[0].top<boxes[1].top&&boxes[1].top<boxes[4].top);
   for(const c of boxes){for(const b of c.buttons){assert(Math.abs(b.width-b.height)<1.5,'not round '+JSON.stringify(b));assert(b.left>=c.left-1&&b.right<=c.right+1,'button overflow '+JSON.stringify(c));}assert(c.buttons[0].right<=c.buttons[1].left+1,'overlap');}
   pass(file+' '+width+'px layout');
  }
  await page.setViewportSize({width:390,height:844});
  const plus=cards.first().locator('[data-step="1"]');await plus.scrollIntoViewIfNeeded();const box=await plus.boundingBox();await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();await page.waitForTimeout(100);assert.equal(await plus.getAttribute('data-press'),'down');assert.notEqual(await plus.evaluate(b=>getComputedStyle(b).transform),'none');await page.mouse.up();assert.equal(await cards.first().locator('input').inputValue(),'1');assert.equal(await plus.getAttribute('data-feedback'),'success');await page.waitForTimeout(260);assert.equal(await plus.getAttribute('data-feedback'),null);pass(file+' press/release/feedback/count');
  if(file!=='index.html'){
   await page.locator('#roleSelect').selectOption('MASTER_ADMIN');assert(await page.locator('[data-mode-person]').count()>0);pass('demo default mode 2');
   const radio=page.locator('[data-mode-person][value="ZOOM"]').first();await radio.check();assert(await page.locator('[data-mode-person][value="ZOOM"]:checked').count()>0);pass('demo radio input');
   for(const key of ['appointments','vehicles','statistics','settings','attendance']){await page.locator('.nav-button[data-page="'+key+'"]').click();assert((await page.locator('#pageContent').innerText()).trim());pass('demo menu '+key);}
   await page.locator('[data-mode-enabled="3"]').check();await page.locator('[data-attendance-mode="3"]').click();assert.equal(await page.locator('[data-seat]').count(),122);pass('demo 122 synthetic seats');
   await page.locator('#roleSelect').selectOption('PUBLIC');assert.equal(await page.locator('[data-mode-person]').count(),0);pass('demo role return');
  }
  assert.deepEqual(errors,[]);pass(file+' no uncaught browser errors');await context.close();
 }
 console.log('BROWSER CHECKS '+count+' PASS');
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
