import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const {chromium}=await import(pathToFileURL(join(process.env.RUNNER_TEMP,'atasst-browser-102/node_modules/playwright/index.mjs')).href);
const allowed=new Set(['attendance-release-menu.mjs','index.html','integrated-demo-099.html','mode1-ui-100.css','mode1-ui-100.js','theme-102.css','real-source-103.js','real-source-103.css','source-intake-105.js','public-talk-db-candidate.mjs','atasst-final-excel-candidate.mjs','atasst-reference-backup-candidate.mjs','atasst-operational-archive-xlsx-candidate.mjs','atasst-archive-recovery-readiness-candidate.mjs','atasst-official-input-candidate.mjs','atasst-first-registration-phone-candidate.mjs','atasst-first-registration-candidate.mjs','atasst-master-first-registration-candidate.mjs','attendance-phone-preparation-candidate.mjs','atasst-roster-lifecycle-ui-candidate.mjs','atasst-roster-maintenance-workflow-candidate.mjs','atasst-registered-day-menu-candidate.mjs','atasst-admin-read-menu-candidate.mjs','atasst-admin-mode1-menu-candidate.mjs','atasst-admin-mode2-candidate.mjs','atasst-admin-named-menu-candidate.mjs','atasst-day-display-candidate.mjs','atasst-admin-mode1-candidate.mjs','atasst-admin-attendance-read-candidate.mjs','atasst-maintenance-fence-candidate.mjs','atasst-roster-apply-candidate.mjs','atasst-roster-materialization-candidate.mjs','atasst-roster-publication-candidate.mjs','attendance-phone-inventory-candidate.mjs','attendance-phone-plan-format.mjs','attendance-historical-manifest-candidate.mjs','atasst-spark-weekend-commit-candidate.mjs','atasst-public-talk-ui-candidate.mjs','atasst-future-appointment-packet-candidate.mjs','atasst-appointment-edit-request-candidate.mjs','atasst-unified-reference-workflow-candidate.mjs','atasst-haptic.js','atasst-settings.js','attendance-runtime.mjs','attendance-ui-bridge.mjs','attendance-mode-store.mjs','attendance-comparison.mjs','closed-stats-ui.mjs','attendance-spark-statistics-candidate.mjs','server/closed-statistics.mjs','server/canonical-close.mjs','server/mode-summary.mjs']);
const server=createServer(async(req,res)=>{const p=new URL(req.url,'http://localhost').pathname.slice(1)||'index.html';if(!allowed.has(p)){res.writeHead(404);res.end();return;}try{const file=await readFile(p);res.writeHead(200,{'Content-Type':p.endsWith('.css')?'text/css':/\.m?js$/.test(p)?'application/javascript':'text/html; charset=utf-8'});res.end(file);}catch{res.writeHead(500);res.end();}});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true});
let count=0;
const pass=label=>{count++;console.log('PASS '+label);};
async function spy(context){
 await context.addInitScript(()=>{globalThis.atVibrationLog=[];Object.defineProperty(navigator,'vibrate',{configurable:true,value:pattern=>{atVibrationLog.push(Array.isArray(pattern)?[...pattern]:[pattern]);return true;}});});
}
async function expectPulse(page,action,expected,label){
 await page.evaluate(()=>atVibrationLog.length=0);await action();
 const actual=await page.evaluate(()=>atVibrationLog);
 assert.deepEqual(actual,expected,label);pass(label);
}
try{
 // Pure coordinate contract checks only: no personal records or database writes.
 await import('../../real-source-103.js');
 const {seatSequence,nextVacant,mode2Unselected,mode2Complete,mode2NameToggle,todayFromSource}=globalThis.AtRealSource103;
 const day='2026-12-06';assert.deepEqual(todayFromSource({meeting_dates:[{date:day,meeting_type:'A'},{date:day,meeting_type:'A'}]},day),{state:'ONE',date:day,types:['A']});assert.equal(todayFromSource({meeting_dates:[]},day).state,'NONE');assert.equal(todayFromSource({meeting_dates:[{date:day,meeting_type:'A'},{date:day,meeting_type:'B'}]},day).state,'AMBIGUOUS');pass('today selection exact date and ambiguity guard');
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
 // Exercise actual live UI component with isolated placeholder IDs and no Firebase calls.
 {
  const context=await browser.newContext({viewport:{width:390,height:780},hasTouch:true,isMobile:true,deviceScaleFactor:2});await spy(context);
  await context.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
  const page=await context.newPage();await page.goto(origin+'/index.html');
  await page.waitForFunction(()=>!!globalThis.AtRealSource103);
  const flow=await page.evaluate(async()=>{
   const {createReleaseMenu}=await import('/attendance-release-menu.mjs'),box=document.createElement('section'),calls=[];
   const req={meeting_id:'m',active_revision_id:'r'},rev={state:'OPEN',version:0,revision_no:1,item_document_count:1};
   const menu=createReleaseMenu({session:()=>()=>true,dirty:()=>false,today:()=>({state:'ONE',date:'2026-12-07',types:['WEEKEND']}),source:async()=>({sha256:'x',revision:1}),modes:()=>[2],
    read:async(...path)=>path.length===4?rev:path[0]==='attendanceMeetingDays'?{meeting_id:'m',revision_id:'r'}:req,
    call:async(path)=>{calls.push(path);return ({'/attendance/preview':{blockers:[],discrepancies:[],preferred_mode:2,totals:{total:1},digest:'d'},'/attendance/freeze':{attempt_id:'a',digest:'d',version:1},'/attendance/complete':{official:true},'/reopen/start':{copied:0}})[path]??{};}});
   const confirmOld=window.confirm,promptOld=window.prompt;window.confirm=()=>true;window.prompt=()=>'synthetic';
   try{menu.attendance(box);const b=box.querySelectorAll('button');await b[0].onclick();await b[1].onclick();rev.state='CLOSED';await b[2].onclick();menu.appointment(box);await box.querySelector('button:last-of-type').onclick();return calls;}
   finally{window.confirm=confirmOld;window.prompt=promptOld;}
  });
  assert.deepEqual(flow,['/attendance/provision','/attendance/preview','/attendance/freeze','/attendance/complete','/reopen/start','/reopen/copy','/reopen/activate','/source/appointment']);pass('local menu invokes verified lifecycle and appointment adapters');
  await page.evaluate(async()=>{
   const panel=document.querySelector('#panel');
   const make=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
   const button=(text,fn)=>{const e=make('button',text);e.type='button';e.onclick=fn;return e;};
   const people=['남자','여자','남자','여자','여자','남자','여자'].map((gender,i)=>({person_id:'p'+i,display_name:['가나다','라마바','사아자차카타','파하가','나다라','마바사','아자차'][i],gender,group_id:i<5?'g1':'g2',group_name:i<5?'G1':'G2'}));
   for(let i=0;i<45;i++)people.push({person_id:'extra'+i,display_name:'테스트'+String(i).padStart(2,'0'),gender:i%2?'여자':'남자',group_id:'g3',group_name:'G3'});
   const seats=[['left',1,1],['left',1,2],['left',2,1],['center',1,1],['right',1,1],['sound',17,1],['mic',19,2],['attendant',21,3],['eldersOther',25,1],['eldersOther',26,2],...Array.from({length:20},(_,i)=>['left',i+3,1])].map(([kind,source_row,source_col],i)=>({seat_id:'s'+i,kind,source_row,source_col,source_col_span:1,label:'S'+i}));
   const schema='atasst-private-source-v1',payload_json=JSON.stringify({schema,people,seats,vehicles:[{person_id:'p0',plate_last4:'1234',manufacturer:'시험',model:'차량'}],appointments:[{person_id:'p0',date:'2026-12-06',meeting_type:'주말',assignment_text:'시험 임명'},{person_id:'p1',date:'2026-12-06',meeting_type:'주말',assignment_text:'실내안내'},{person_id:'p2',date:'2026-12-06',meeting_type:'주말',assignment_text:'출입안내'},...['PC','앰프','노트','주마이크','청중마이크 1','청중마이크 2'].map((assignment_text,i)=>({person_id:'p'+i,date:'2026-12-06',meeting_type:'주말',assignment_text}))],meeting_dates:[{date:'2026-12-06',meeting_type:'주말'}]});
   const sha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(payload_json))),b=>b.toString(16).padStart(2,'0')).join('');
   const ops=AtRealSource103.create({make,button,refresh:()=>{},authorized:()=>true,read:async()=>({schema,payload_json,sha256}),vibrate:step=>navigator.vibrate(step>0?[40]:[40,60,40])});
   await ops.load();globalThis.atTestOps=ops;globalThis.atTestRender=n=>{ops.rememberView();panel.replaceChildren();ops.renderMode(panel,n);};globalThis.atTestRender(2);
  });
  for(const width of [320,390,430]){
   await page.setViewportSize({width,height:780});
   const geo=await page.locator('.real-mode2-person').first().evaluate(row=>{const n=row.querySelector('.real-mode2-name').getBoundingClientRect(),r=[...row.querySelectorAll('.real-attendance-button')].map(x=>x.getBoundingClientRect());return {same:Math.abs(n.top-r[0].top)<2&&Math.abs(r[0].top-r[1].top)<2,ordered:n.right<=r[0].left+1&&r[0].right<=r[1].left+1};});
   assert(geo.same&&geo.ordered);pass('mode2 one-line controls '+width+'px');
  }
  const groupInfo=await page.locator('.real-mode2-group').evaluateAll(groups=>groups.map(g=>({id:g.dataset.groupId,counts:[...g.querySelectorAll('.real-mode2-col')].map(c=>[c.dataset.gender,c.querySelectorAll('.real-mode2-person').length])})));
  assert.deepEqual(groupInfo,[{id:'g1',counts:[['남자',2],['여자',3]]},{id:'g2',counts:[['남자',1],['여자',1]]},{id:'g3',counts:[['남자',23],['여자',22]]}]);pass('mode2 group-first paired gender columns');
  for(const width of [320,360,390,430]){
   await page.setViewportSize({width,height:780});
   const alignment=await page.locator('.real-mode2-group').evaluateAll(groups=>groups.map(g=>{const male=g.querySelector('[data-gender="남자"]'),female=g.querySelector('[data-gender="여자"]'),legend=male.querySelector('.real-mode2-key'),m=male.querySelector('.real-mode2-person'),w=female.querySelector('.real-mode2-person');return {top:g.getBoundingClientRect().top,bottom:g.getBoundingClientRect().bottom,legend:legend.getBoundingClientRect().top,legendBottom:legend.getBoundingClientRect().bottom,m:m.getBoundingClientRect().top,w:w.getBoundingClientRect().top,icons:legend.querySelectorAll('svg').length,overflow:legend.scrollWidth>legend.clientWidth+1};}));
   assert.equal(alignment.length,3);for(let i=0;i<alignment.length;i++){const g=alignment[i];assert(Math.abs(g.legend-g.w)<1,'legend and female first row: '+JSON.stringify(g));assert(g.m>=g.legendBottom&&g.m>g.w);assert.equal(g.icons,2);assert(!g.overflow);if(i>0)assert(g.top>=alignment[i-1].bottom);}pass('mode2 male legend / female starts immediately '+width+'px');
  }
  assert.equal(await page.locator('.real-mode2-col h3').count(),0);assert.equal(await page.locator('.real-mode2-person input[type=radio]').count(),0);assert.equal(await page.locator('.real-attendance-button').first().evaluate(e=>e.getBoundingClientRect().height),35);pass('mode2 compact ordinary buttons and hidden gender headings');
  assert.equal(await page.locator('.real-group-jump button').count(),3);await expectPulse(page,()=>page.locator('.real-group-jump button').filter({hasText:'G2'}).tap(),[[25]],'mode2 group jump haptic');
  await page.setViewportSize({width:390,height:780});
  const row=page.locator('.real-mode2-person').filter({has:page.locator('.real-mode2-name').filter({hasText:/^가나다$/})});
  const face=row.locator('.real-attendance-button[data-status="IN_PERSON"]'),zoom=row.locator('.real-attendance-button[data-status="ZOOM"]'),name=row.locator('.real-mode2-name');
  const beforeButton=await face.evaluate(e=>{const cap=e.querySelector('.real-switch-cap'),s=getComputedStyle(cap);return {text:e.innerText,shadow:s.boxShadow,background:s.backgroundImage,top:cap.getBoundingClientRect().top-e.getBoundingClientRect().top,height:e.getBoundingClientRect().height};});assert.equal(beforeButton.text,'');assert.equal(await face.locator('svg[data-symbol="in-person"]').count(),1);assert.equal(await zoom.locator('svg[data-symbol="video-meeting"]').count(),1);assert.equal(beforeButton.height,35);pass('mode2 icons before selection');
  await face.evaluate(e=>e.scrollIntoView({block:'center',inline:'nearest'}));const faceBox=await face.boundingBox();assert(await face.evaluate(e=>{const r=e.getBoundingClientRect();return e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));}),'switch center must not be covered by sticky header');await page.mouse.move(faceBox.x+faceBox.width/2,faceBox.y+faceBox.height/2);await page.mouse.down();await page.waitForTimeout(120);
  const down=await face.evaluate(e=>({top:e.querySelector('.real-switch-cap').getBoundingClientRect().top-e.getBoundingClientRect().top,pressed:e.getAttribute('aria-pressed'),text:e.innerText}));assert(down.top>beforeButton.top+3);assert.equal(down.pressed,'false');assert.equal(down.text,'');assert.equal(await face.getAttribute('data-press'),'down');await page.mouse.move(faceBox.x-20,faceBox.y-20);await page.mouse.up();await page.waitForTimeout(120);assert.equal(await face.getAttribute('aria-pressed'),'false');assert.equal(await face.getAttribute('data-press'),null);pass('physical switch depresses while held, cancel releases without selecting');
  await expectPulse(page,()=>face.tap(),[[50]],'haptic mode2 initial in-person');
  await page.waitForTimeout(120);const afterButton=await face.evaluate(e=>{const cap=e.querySelector('.real-switch-cap'),s=getComputedStyle(cap);return {text:e.innerText,icon:!!e.querySelector('svg'),shadow:s.boxShadow,background:s.backgroundImage,pressed:e.getAttribute('aria-pressed'),top:cap.getBoundingClientRect().top-e.getBoundingClientRect().top,height:e.getBoundingClientRect().height};});assert.equal(afterButton.text,'');assert(afterButton.icon&&afterButton.pressed==='true');assert.notEqual(afterButton.shadow,beforeButton.shadow);assert(afterButton.background.includes('21, 113, 111'));assert(afterButton.top>beforeButton.top+3);assert.equal(afterButton.height,beforeButton.height);pass('mode2 palette C in-person icon and recessed state');
  await expectPulse(page,()=>zoom.tap(),[[150,80,150]],'haptic mode2 changed status warning');
  assert.equal(await face.innerText(),'');assert.equal(await face.locator('svg[data-symbol="in-person"]').count(),1);assert.equal(await zoom.innerText(),'');assert.equal(await zoom.locator('svg').count(),1);await page.waitForTimeout(120);assert((await zoom.evaluate(e=>getComputedStyle(e.querySelector('.real-switch-cap')).backgroundImage)).includes('57, 77, 143'));assert.equal(await zoom.locator('svg[data-symbol="video-meeting"]').count(),1);assert.equal(await zoom.locator('svg circle').count(),1);assert.equal(await face.evaluate(e=>getComputedStyle(e.querySelector('.real-switch-cap')).transform),'matrix(1, 0, 0, 1, 0, 0)');pass('mode2 monitor meeting icon, persistent recess and mutual exclusion');
  await expectPulse(page,()=>name.tap(),[[150,80,150]],'haptic mode2 existing status to absent warning');
  assert.equal(await name.evaluate(b=>getComputedStyle(b).textDecorationLine),'line-through');assert.equal(await name.evaluate(b=>getComputedStyle(b).textDecorationThickness),'2px');pass('mode2 thinner absence strike');
  await expectPulse(page,()=>name.tap(),[[150,80,150]],'haptic mode2 absent removal warning');
  await expectPulse(page,()=>name.tap(),[[130]],'haptic mode2 initial absent');
  await expectPulse(page,()=>page.locator('.real-mode2-person').filter({has:page.locator('.real-mode2-name').filter({hasText:/^라마바$/})}) .locator('.real-attendance-button[data-status="ZOOM"]').tap(),[[45,65,45]],'haptic mode2 initial zoom');
  page.once('dialog',d=>d.dismiss());
  await expectPulse(page,()=>page.getByRole('button',{name:'카운팅 완료하기',exact:true}).tap(),[[150,80,150]],'haptic mode2 incomplete completion cancel');
  assert.equal(await page.locator('.real-mode2-person[data-status="UNSELECTED"]').count(),50);
  page.once('dialog',d=>d.accept());
  await expectPulse(page,()=>page.getByRole('button',{name:'카운팅 완료하기',exact:true}).tap(),[[150,80,150],[50]],'haptic mode2 incomplete completion consent');
  assert.equal(await page.locator('.real-mode2-person[data-status="UNSELECTED"]').count(),0);
  const colors=await page.locator('.real-mode2-col').evaluateAll(es=>es.slice(0,2).map(e=>getComputedStyle(e.querySelector('.real-mode2-name.is-absent')).backgroundColor));assert.notEqual(colors[0],colors[1]);pass('mode2 different male and female absence colors');
  await page.evaluate(()=>atTestRender(3));
  const other=await page.locator('.real-other-row .real-seat').evaluateAll(es=>es.map(e=>e.getBoundingClientRect().top));assert.equal(other.length,5);assert(other.every(y=>Math.abs(y-other[0])<1));pass('mode3 special zone seats share same display row');
  const first=page.locator('[data-seat-id="s0"]'),second=page.locator('[data-seat-id="s1"]');
  const initial=await first.boundingBox();await expectPulse(page,()=>first.tap(),[[25]],'haptic mode3 empty seat selection');
  assert.equal(await page.locator('.real-inline-picker').count(),1);assert.equal(await page.locator('dialog.real-picker').count(),0);
  for(const width of [320,360,390,430]){
   await page.setViewportSize({width,height:780});
   const grid=await page.locator('.real-inline-picker .real-name-list').evaluateAll(lists=>lists.map(l=>({cols:getComputedStyle(l).gridTemplateColumns.split(' ').length,buttons:[...l.querySelectorAll('button')].slice(0,l.closest('.real-gender-col').querySelector('h4').textContent==='남자'?2:3).map(b=>{const r=b.getBoundingClientRect();return {top:r.top,left:r.left,right:r.right,width:r.width,height:r.height};})})));
   assert.deepEqual(grid.map(g=>g.cols),[2,3]);
   for(const g of grid){assert.equal(g.buttons.length,g.cols);assert(g.buttons.every(b=>b.width>0&&b.height===30&&Math.abs(b.top-g.buttons[0].top)<1));for(let i=1;i<g.buttons.length;i++)assert(g.buttons[i-1].right<=g.buttons[i].left+1);}
   pass('mode3 two male and three female buttons per row '+width+'px');
  }
  await page.setViewportSize({width:390,height:780});
  const hall=await page.locator('.real-hall').boundingBox(),picker=await page.locator('.real-inline-picker').boundingBox();assert(hall.height>0&&picker.height>0&&hall.y+hall.height<=picker.y+1);pass('mode3 simultaneous non-modal panels');
  await expectPulse(page,()=>page.locator('.real-inline-picker .real-name').filter({hasText:'가나다'}).tap(),[[50]],'haptic mode3 assignment');assert.equal(await first.innerText(),'가나다');assert(await first.evaluate(e=>e.classList.contains('occupied')));const after=await first.boundingBox();assert.equal(initial.width,after.width);assert.equal(initial.height,after.height);pass('mode3 immediate name and fixed seat dimensions');
  await expectPulse(page,()=>page.locator('.real-inline-picker .real-name').filter({hasText:'사아자차카타'}).tap(),[[50]],'haptic mode3 second assignment');assert.equal(await second.innerText(),'사아자차카타');assert.equal((await second.boundingBox()).height,initial.height);pass('mode3 sequential long name without resizing');
  await expectPulse(page,()=>page.locator('.real-inline-picker .real-name').filter({hasText:'가나다'}).tap(),[[150,80,150]],'haptic mode3 repeated person warning');
  assert.equal(await first.innerText(),'가나다');await page.locator('.real-conflict').getByRole('button',{name:'취소'}).tap();
  await page.setViewportSize({width:320,height:780});
  const compact=await page.locator('.real-inline-picker .real-name').evaluateAll(es=>({minWidth:Math.min(...es.map(e=>e.getBoundingClientRect().width)),minHeight:Math.min(...es.map(e=>e.getBoundingClientRect().height)),clipped:es.filter(e=>e.scrollHeight>e.clientHeight+1).length}));console.log('AUDIT mode3 320px '+JSON.stringify(compact));
  await page.setViewportSize({width:390,height:780});
  const preserved=await page.evaluate(()=>{
   const hall=document.querySelector('.real-hall'),pick=document.querySelector('.real-inline-picker');
   hall.scrollTop=90;pick.scrollTop=90;const before=[hall.scrollTop,pick.scrollTop];
   const state=atTestOps.captureDraft(3);state.values.set('p1','ZOOM');state.values.set('p3','ABSENT');atTestOps.restoreDraft(3,state);
   return {same:hall===document.querySelector('.real-hall')&&pick===document.querySelector('.real-inline-picker'),before,after:[hall.scrollTop,pick.scrollTop],zoom:atTestOps.captureDraft(3).values.get('p1')};
  });
  assert(preserved.same&&preserved.zoom==='ZOOM');assert.deepEqual(preserved.after,preserved.before);pass('mode3 realtime update preserves picker and scroll');assert((await page.locator('.real-mode3-status-list[data-status="ZOOM"]').innerText()).includes('라마바'));assert((await page.locator('.real-mode3-status-list[data-status="ABSENT"]').innerText()).includes('파하가'));pass('mode3 bottom status names update');
  await page.evaluate(()=>{atTestRender(2);atTestRender(3);});
  assert.equal(await page.locator('.real-inline-picker').count(),1);assert.equal(await first.innerText(),'가나다');pass('mode3 mode roundtrip preserves picker and assignments');
  const scrollPanels=await page.locator('.real-hall,.real-inline-picker').evaluateAll(es=>es.map(e=>({height:e.clientHeight,scroll:e.scrollHeight,overflow:getComputedStyle(e).overflowY,overscroll:getComputedStyle(e).overscrollBehaviorY})));
  assert(scrollPanels.every(e=>e.scroll>e.height&&e.overflow==='auto'&&e.overscroll==='auto'));pass('mode3 both panels have native vertical scroll');
  for(const selector of ['.real-hall','.real-inline-picker']){
   const el=page.locator(selector);await el.evaluate(e=>e.scrollTop=0);const r=await el.boundingBox();await page.mouse.move(r.x+r.width/2,r.y+r.height/2);await page.mouse.wheel(0,180);await page.waitForFunction(sel=>document.querySelector(sel).scrollTop>0,selector);await el.evaluate(e=>e.scrollTop=0);pass('mode3 scroll gesture '+selector);
  }
  await page.locator('.real-inline-picker button').filter({hasText:'완료'}).click();assert.equal(await page.locator('.real-inline-picker').count(),0);assert.equal(await first.innerText(),'가나다');pass('mode3 close preserves assignments');
  await page.evaluate(async()=>{const {createClosedStatsUI}=await import('/closed-stats-ui.mjs');const panel=document.querySelector('#panel');panel.replaceChildren();const make=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;},button=(text,fn)=>{const e=make('button',text);e.onclick=fn;return e;};const row={meeting_id:'m',revision_id:'r',meeting_date:'2026-12-06',meeting_type:'주말 집회',finalized_summary:{all:{in_person_count:5,zoom_count:2},regular:{in_person_count:4,zoom_count:1}}};const ui=createClosedStatsUI({make,button,authorized:()=>true,today:()=> '2026-12-06',reader:{period:async x=>({view:x.view,meetingCount:1,weekday:0,weekend:1,other:0,total:x.view==='all'?7:5,average:x.view==='all'?7:5,totals:{in_person_count:5,zoom_count:2,absent_count:1},records:[row]}),group:async()=>({text:'가상 집단 보고서'})},copy:async text=>{window.testStatsCopy=text;}});ui.render(panel);});
  await page.getByRole('button',{name:'통계 조회',exact:true}).click();await page.getByText('총 참석 7명 · 평균 7.0명',{exact:true}).waitFor();await page.getByText('2026-12-06 · 주말 집회 · 7명',{exact:true}).click();await page.getByLabel('집단 ID 2026-12-06').fill('g1');await page.getByRole('button',{name:'집단별 보고서',exact:true}).click();await page.getByRole('button',{name:'보고서 복사',exact:true}).click();assert.equal(await page.evaluate(()=>window.testStatsCopy),'가상 집단 보고서');await page.getByLabel('통계 대상').selectOption('regular');await page.getByRole('button',{name:'통계 조회',exact:true}).click();await page.getByText('총 참석 5명 · 평균 5.0명',{exact:true}).waitFor();pass('CLOSED statistics UI period and regular/all switching, group report copy');
  const guestAudit=await page.evaluate(()=>{
   const panel=document.querySelector('#panel');atTestRender(2);let editor=panel.querySelector('[data-guest-mode="2"]');editor.open=true;
   const field=editor.querySelector('[data-guest-index="0"]');field.value='2';field.dispatchEvent(new Event('input'));let blocked=false;try{atTestOps.captureDraft(2);}catch(e){blocked=e.message==='GUEST_DETAILS_NOT_APPLIED';}
   [...editor.querySelectorAll('button')].find(b=>b.textContent==='6종 입력 적용').click();const two=atTestOps.captureDraft(2);
   atTestRender(3);editor=panel.querySelector('[data-guest-mode="3"]');editor.open=true;const z=editor.querySelector('[data-guest-index="3"]');z.value='1';z.dispatchEvent(new Event('input'));[...editor.querySelectorAll('button')].find(b=>b.textContent==='6종 입력 적용').click();const three=atTestOps.captureDraft(3);
   const result={blocked,two:two.counts,three:three.counts,twoDetails:two.guestCounts.length,threeDetails:three.guestCounts.length,independent:atTestOps.captureDraft(2).counts[0]===2};atTestOps.restoreDraft(2,{mode:2,counts:[0,0],values:two.values});atTestOps.restoreDraft(3,{mode:3,values:three.values});return result;
  });assert.deepEqual(guestAudit,{blocked:true,two:[2,0],three:[0,1],twoDetails:12,threeDetails:12,independent:true});pass('six guest categories input and independent mode counts; unconfirmed edits block capture');
  const linkedAudit=await page.evaluate(async()=>{
   const a=AtRealSource103,raw=atTestOps.draftSource(),panel=document.querySelector('#panel'),make=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;},button=(text,fn)=>{const b=make('button',text);b.onclick=fn;return b;};
   let activeMode=2,enabled=true;const changes=[];const payload_json=JSON.stringify(raw.source),sha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(payload_json))),b=>b.toString(16).padStart(2,'0')).join('');
   const ops=a.create({make,button,refresh:()=>{},authorized:()=>true,read:async()=>({schema:raw.source.schema,payload_json,sha256}),vibrate:()=>{},onInput:n=>changes.push(n??activeMode),linked:()=>enabled});
   await ops.load();ops.restoreDraft(2,{mode:2,counts:[0,0],values:new Map([['p0','IN_PERSON'],['p1','ZOOM'],['p2','ABSENT'],['p4','IN_PERSON']])});ops.restoreDraft(3,{mode:3,values:new Map([['p4','s0']])});
   const render=n=>{activeMode=n;ops.rememberView();panel.replaceChildren();ops.renderMode(panel,n);};
   render(3);document.querySelector('[data-seat-id="s1"]').click();const first=panel.querySelector('[data-person-id="p0"]'),str=first.querySelector('.real-name-gender'),name=first.querySelector('.real-name-text');const ratio=str.getBoundingClientRect().width/(str.getBoundingClientRect().width+name.getBoundingClientRect().width);const colors=[first,...['p1','p2','p4','p3'].map(id=>panel.querySelector('[data-person-id="'+id+'"]'))].map(e=>getComputedStyle(e).backgroundColor);const stripeColors=[first,panel.querySelector('[data-person-id="p1"]')].map(e=>getComputedStyle(e.querySelector('.real-name-gender')).backgroundColor);const result={ratio,colors,stripeColors, pending:first.dataset.nameState,zoom:panel.querySelector('[data-person-id="p1"]').dataset.nameState,absent:panel.querySelector('[data-person-id="p2"]').dataset.nameState,seat:panel.querySelector('[data-person-id="p4"]').dataset.nameState,raw3:ops.captureDraft(3).values.size,priority:a.modePriority([1,2,3]),first:first.parentElement.firstElementChild===first};
   first.click();result.assigned=ops.captureDraft(3).values.get('p0');result.raw2=ops.captureDraft(2).values.get('p0');
   ops.restoreDraft(3,{mode:3,values:new Map([['p0','s1'],['p4','s0'],['p1','ABSENT']])});render(2);
   const row=[...panel.querySelectorAll('.real-mode2-person')].find(r=>r.querySelector('.real-mode2-name').textContent===raw.source.people.find(p=>p.person_id==='p1').display_name);result.projected=row.dataset.status;result.raw2Original=ops.captureDraft(2).values.get('p1');
   const oldConfirm=window.confirm;window.confirm=()=>false;row.querySelector('[data-status="IN_PERSON"]').click();result.cancelled=ops.captureDraft(3).values.get('p1')==='ABSENT';window.confirm=()=>true;row.querySelector('[data-status="IN_PERSON"]').click();result.confirmed=ops.captureDraft(2).values.get('p1')==='IN_PERSON'&&!ops.captureDraft(3).values.has('p1');window.confirm=oldConfirm;
   window.confirm=()=>true;
   const finish=panel.querySelector('.real-mode2-finish button');
   finish.click();
   const completed=finish.disabled;
   ops.restoreDraft(3,{mode:3,values:new Map([['p1','ZOOM']])});
   result.reopened=completed&&!finish.disabled&&ops.captureDraft(2).values.get('p1')==='IN_PERSON';
   window.confirm=oldConfirm;
   enabled=false;result.independent=a.projectModes(new Map([['p1','ZOOM']]),new Map([['p1','ABSENT']]),false).two.get('p1');ops.clear();return result;
  });assert.equal(linkedAudit.reopened,true);delete linkedAudit.reopened;pass('linked mode3 update invalidates mode2 completion without touching independent status');assert(Math.abs(linkedAudit.ratio-.2)<.02);delete linkedAudit.ratio;assert.deepEqual(linkedAudit.colors,['rgb(255, 241, 203)','rgb(232, 224, 246)','rgb(249, 224, 227)','rgb(216, 238, 226)','rgb(248, 250, 252)']);assert.deepEqual(linkedAudit.stripeColors,['rgb(168, 201, 241)','rgb(240, 179, 195)']);delete linkedAudit.colors;delete linkedAudit.stripeColors;pass('pastel name states and original 20 percent gender colors');assert.deepEqual(linkedAudit,{pending:'pending',zoom:'zoom',absent:'absent',seat:'seat',raw3:1,priority:3,first:true,assigned:'s1',raw2:'IN_PERSON',projected:'ABSENT',raw2Original:'ZOOM',cancelled:true,confirmed:true,independent:'ZOOM'});pass('mode link projection, 20% gender stripe, pending first, conflict confirmation and raw preservation');
  await page.evaluate(()=>{const panel=document.querySelector('#panel');panel.replaceChildren();atTestOps.renderPage(panel,'appointments');});
  const ap=await page.evaluate(()=>{const {appointmentPlan,monthEnd,appointmentRole}=AtRealSource103;const rows=[['2026-12-05','공개 강연'],['2026-12-06','공개 강연'],['2026-12-10','평일 집회'],['2026-12-13','공개 강연'],['2027-01-06','평일 집회'],['2027-01-07','평일 집회']].map(([date,meeting_type])=>({date,meeting_type}));return {open:appointmentPlan({meeting_dates:rows,appointments:[]},'2026-12-06').filter(x=>x.open).map(x=>x.date),length:appointmentPlan({meeting_dates:rows,appointments:[]},'2026-12-06').length,end:monthEnd('2028-01-31'),role:appointmentRole('출입안내')};});assert.deepEqual(ap,{open:['2026-12-06','2026-12-10'],length:4,end:'2028-02-29',role:'entrance'});pass('appointment rolling month, next weekday/weekend, leap month clamp');
  await page.getByLabel('임명 조회 월').fill('2026-12');await page.getByLabel('임명 검색').fill('시험 임명');const assignmentLine=page.locator('.real-appointment-meeting p').filter({hasText:'시험 임명'});assert.equal(await assignmentLine.count(),1);assert.equal(await assignmentLine.locator(':scope > span').first().innerText(),'가나다');const badge=assignmentLine.getByRole('button',{name:'가나다 당일 임명 2건',exact:true});assert.equal(await badge.innerText(),'2');assert.equal(await badge.getAttribute('aria-expanded'),'false');await badge.click();assert.equal(await badge.getAttribute('aria-expanded'),'true');const detail=assignmentLine.locator('.at-appointment-multiple-detail');assert(await detail.isVisible());assert((await detail.innerText()).includes('PC')&&(await detail.innerText()).includes('시험 임명'));await badge.click();assert.equal(await detail.isVisible(),false);pass('multiple appointments count and expand on real appointment row');pass('appointment month and assignment search');assert.equal(await page.locator('.real-guide-strip').count(),1);assert.equal(await page.locator('.real-guide-strip .real-guide-cell').count(),2);assert((await page.locator('.real-guide-strip').innerText()).includes('라마바'));assert((await page.locator('.real-guide-strip').innerText()).includes('사아자차카타'));pass('appointment first row highlights both guides while searching program');
  assert.equal(await page.locator('.real-sound-cell').count(),6);
  assert.deepEqual(await page.locator('.real-sound-cell > strong').allTextContents(),['PC','앰프','노트','주마이크','청중마이크 1','청중마이크 2']);
  assert((await page.locator('[data-sound-role="PC"] > span').innerText()).startsWith('가나다'));assert.equal(await page.locator('[data-sound-role="PC"]').getByRole('button',{name:'가나다 당일 임명 2건',exact:true}).innerText(),'2');assert.equal(await page.locator('[data-sound-role="청중마이크 2"] > span').innerText(),'마바사');
  await page.getByLabel('임명 검색').fill('앰프');assert.equal(await page.locator('.real-sound-cell').count(),6);pass('six sound slots preserve guide strip and searchable role assignment');
  await page.evaluate(()=>{const panel=document.querySelector('#panel');panel.replaceChildren();atTestOps.renderPage(panel,'vehicles');});
  await page.getByLabel('차량 통합 검색').fill('1234');await page.getByLabel('차량 안내 메시지').fill('시험 안내 문장');assert.equal(await page.getByRole('button',{name:'안내 메시지 복사'}).count(),1);assert.equal(await page.getByLabel('차량 안내 메시지').inputValue(),'시험 안내 문장');pass('vehicle editable guidance copy-only');
  const split=await page.evaluate(async()=>{
   const a=AtSourceIntake105,raw=atTestOps.draftSource().source;
   const source={...raw,source_note:'시험 <&> 자료',source_files:[],people:raw.people.map(p=>({...p,source_group_history:{},source_attendee_type:''})),vehicles:raw.vehicles.map(v=>({...v,source_date:'2026-12-01',plate_last4:'0123'})),appointments:raw.appointments.map((x,i)=>({...x,source_row:1,source_column:i+1})),meeting_dates:raw.meeting_dates.map(x=>({...x,weekday:'일요일',source_row:1}))};
   source.meeting_dates.push({date:'2026-12-10',meeting_type:'평일 집회',weekday:'목요일',source_row:2},{date:'2026-12-13',meeting_type:'지부 방문 특별 모임',weekday:'일요일',source_row:3});
   source.appointments.push({date:'2026-12-10',meeting_type:'평일 집회',person_id:source.people[0].person_id,assignment_text:'평일 프로 원본',source_row:2,source_column:1},{date:'2026-12-13',meeting_type:'지부 방문 특별 모임',person_id:source.people[0].person_id,assignment_text:'특별 모임 원본',source_row:3,source_column:1});
   const base=a.canonical(source),result={};let changed=base;
   for(const p of a.PARTS){const blob=await a.exportPart(base,p.id),parsed=await a.readXlsx(await blob.arrayBuffer(),p.id);if(p.id==='program_weekend')parsed.appointments[0].assignment_text='변경된 프로';changed=await a.mergePart(changed,parsed,p.id);result[p.id]=true;}
   result.weekdayPreserved=JSON.stringify(a.partData(base,'program_weekday'))===JSON.stringify(a.partData(changed,'program_weekday'));
   result.specialPreserved=changed.appointments.some(x=>x.assignment_text==='특별 모임 원본');
   result.legacyCombined=a.partData(changed,'program').appointments.length===3;
   const legacy=await a.readXlsx(await (await a.exportPart(changed,'program')).arrayBuffer(),'program');result.legacyRoundtrip=JSON.stringify(await a.mergePart(changed,legacy,'program'))===JSON.stringify(changed);
   try{await a.readXlsx(await (await a.exportPart(base,'program_weekday')).arrayBuffer(),'program_weekend');}catch{result.crossFileBlocked=true;}
   try{const wrong=await a.readXlsx(await (await a.exportPart(changed,'program_weekend')).arrayBuffer(),'program_weekend');wrong.appointments.push({...a.partData(base,'program_weekday').appointments[0]});await a.mergePart(changed,wrong,'program_weekend');}catch{result.crossRowBlocked=true;}
   result.guidePreserved=changed.appointments.filter(x=>AtRealSource103.appointmentRole(x.assignment_text)).length===2;result.programChanged=changed.appointments.some(x=>x.assignment_text==='변경된 프로');result.zero=changed.vehicles[0].plate_last4==='0123';result.note=changed.source_note===base.source_note;
   const old=await a.readXlsx(await (await a.exportPart(base,'program_weekend')).arrayBuffer(),'program_weekend');try{await a.mergePart(changed,old,'program_weekend');}catch{result.staleBlocked=true;}
   try{await a.readXlsx(await (await a.exportPart(base,'guides')).arrayBuffer(),'program_weekend');}catch{result.wrongTypeBlocked=true;}
   try{const x={...old,part_sha256:await a.digestPart(changed,'program_weekend'),appointments:[]};await a.mergePart(changed,x,'program_weekend');}catch{result.deleteBlocked=true;}
   return result;
  });assert.deepEqual(split,{roster:true,program_weekday:true,program_weekend:true,guides:true,sound:true,other:true,weekdayPreserved:true,specialPreserved:true,legacyCombined:true,legacyRoundtrip:true,crossFileBlocked:true,crossRowBlocked:true,guidePreserved:true,programChanged:true,zero:true,note:true,staleBlocked:true,wrongTypeBlocked:true,deleteBlocked:true});pass('six real XLSX roundtrips, independent scope, stale/wrong file and deletion guards');

  const dateMerge=await page.evaluate(async()=>{
   const a=AtSourceIntake105,raw=atTestOps.draftSource().source;
   const source={...raw,source_note:'snapshot',source_files:[],people:raw.people.map(p=>({...p,source_group_history:{},source_attendee_type:''})),vehicles:raw.vehicles.map(v=>({...v,source_date:'2026-12-01',plate_last4:'0123'})),appointments:raw.appointments.map((x,i)=>({...x,source_row:1,source_column:i+1})),meeting_dates:raw.meeting_dates.map(x=>({...x,weekday:'일요일',source_row:1}))};
   const base=a.canonical(source),old=a.partData(base,'program_weekend').appointments[0],result={};
   const newRow={...old,date:'2027-01-03',assignment_text:'신규 프로그램'};
   const incoming={part:'program_weekend',appointments:[{...old,assignment_text:'수정 프로그램'},newRow,newRow]};
   let asks=0;
   const no=await a.mergeAppointmentsByDate(base,incoming,'program_weekend',()=>{asks++;return false});
   result.keep=no.data.appointments.some(x=>x.assignment_text===old.assignment_text)&&no.report.kept===1&&no.report.added===1&&asks===1;
   const yes=await a.mergeAppointmentsByDate(base,incoming,'program_weekend',()=>true);
   result.replace=yes.report.replaced===1&&yes.data.appointments.filter(x=>x.assignment_text==='신규 프로그램').length===1&&yes.data.meeting_dates.some(x=>x.date==='2027-01-03');
   result.guides=JSON.stringify(a.partData(base,'guides'))===JSON.stringify(a.partData(yes.data,'guides'));
   const replay=await a.mergeAppointmentsByDate(yes.data,incoming,'program_weekend',()=>{throw Error('duplicate prompt')});
   result.replay=replay.report.unchanged===2;
   try{await a.mergeAppointmentsByDate(base,{...incoming,appointments:[{...old,meeting_type:'평일 집회'}]},'program_weekend',()=>true);}catch{result.typeBlocked=true;}
   try{await a.mergeAppointmentsByDate(base,{...incoming,appointments:[{...old,person_id:'unknown'}]},'program_weekend',()=>true);}catch{result.unknownBlocked=true;}
   const full=await a.exportFull(yes.data),loaded=await a.readXlsx(await full.arrayBuffer());
   result.fullRoundtrip=JSON.stringify(a.canonical(loaded))===JSON.stringify(yes.data);
   const blank=await a.exportInitialTemplate().arrayBuffer(),parsed=await a.readXlsx(blank,null,{initialOnly:true});result.blankInitial=a.SPECS.every(([,key])=>parsed[key].length===0);try{await a.envelope(parsed);}catch{result.blankBlocked=true;}try{await a.readXlsx(blank);}catch{result.wrongMenuBlocked=true;}try{await a.readXlsx(await full.arrayBuffer(),null,{initialOnly:true});}catch{result.oldFormatBlocked=true;}
   const first=a.workbook([['안내',[['schema','atasst-initial-source-xlsx-v1'],['spec_version','1.0'],['source_note',yes.data.source_note]]],...a.SPECS.map(([name,key,cols])=>[name,[cols,...yes.data[key].map(row=>cols.map(c=>typeof row[c]==='object'?JSON.stringify(row[c]):String(row[c]??''))) ]])]);const firstData=await a.readXlsx(await first.arrayBuffer(),null,{initialOnly:true});result.initialRoundtrip=JSON.stringify(a.canonical(firstData))===JSON.stringify(yes.data);await a.envelope(firstData);
   let assembled=a.blankInitialSource();
   for(const part of [...a.PARTS].reverse()){
    const blank=await a.exportInitialTemplate(part.id).arrayBuffer(),empty=await a.readXlsx(blank,part.id,{initialOnly:true});if(!part.keys.every(k=>empty[k].length===0))throw Error("INITIAL_PART_BLANK");
    const data=a.partData(yes.data,part.id),file=a.workbook([['안내',[['schema','atasst-initial-part-xlsx-v1'],['spec_version','1.0'],['part',part.id]]],...a.SPECS.filter(([,key])=>part.keys.includes(key)).map(([name,key,cols])=>[name,[cols,...data[key].map(row=>cols.map(c=>typeof row[c]==='object'?JSON.stringify(row[c]):String(row[c]??'')))]])]);
    const parsed=await a.readXlsx(await file.arrayBuffer(),part.id,{initialOnly:true});assembled=a.mergeInitialPart(assembled,parsed,part.id);const again=a.mergeInitialPart(assembled,parsed,part.id);if(JSON.stringify(again)!==JSON.stringify(assembled))throw Error("INITIAL_PART_REPLAY");
   }
   const complete=a.canonical(assembled),stableRows=rows=>rows.map(x=>JSON.stringify(x)).sort().join('|');result.initialParts=a.SPECS.every(([,key])=>stableRows(complete[key])===stableRows(yes.data[key]));await a.envelope(assembled);
   const evBlank=await a.exportMembershipEvidenceTemplate().arrayBuffer(),ev=await a.readXlsx(evBlank,null,{membershipEvidence:true});result.membershipTemplate=ev.schema==='atasst-membership-evidence-xlsx-v1'&&Object.values(ev.evidence).every(v=>v.length===0);try{await a.readXlsx(evBlank);}catch{result.membershipWrongMenu=true;}
   const evidenceBook=a.workbook([['안내',[['schema','atasst-membership-evidence-xlsx-v1'],['spec_version','1.0']]],['성원 확인',[['person_id','display_name','is_active'],['p1','합성 성원','TRUE']]],['집단 확인',[['group_id','group_name','active_state'],['g1','합성 집단','ACTIVE']]],['소속 이력',[['membership_id','person_id','group_id','valid_from','valid_to','evidence_sha256'],['h1','p1','g1','2020-01-01','','a'.repeat(64)]]]]);const evidence=await a.readXlsx(await evidenceBook.arrayBuffer(),null,{membershipEvidence:true});result.membershipRoundtrip=evidence.evidence.people[0].is_active===true&&evidence.evidence.memberships[0].valid_to===null&&evidence.evidence.memberships[0].evidence_sha256==='a'.repeat(64);
   const p=assembled.people[0];try{a.mergeInitialPart(assembled,{part:'roster',import_schema:'atasst-initial-part-xlsx-v1',people:[{...p,display_name:p.display_name+' 변경'}],vehicles:[]},'roster');}catch{result.initialConflictBlocked=true;}
   return result;
  });assert.deepEqual(dateMerge,{keep:true,replace:true,guides:true,replay:true,typeBlocked:true,unknownBlocked:true,fullRoundtrip:true,blankInitial:true,blankBlocked:true,wrongMenuBlocked:true,oldFormatBlocked:true,initialRoundtrip:true,initialParts:true,initialConflictBlocked:true,membershipTemplate:true,membershipWrongMenu:true,membershipRoundtrip:true});pass('date append/replace/keep, guide isolation, duplicate replay, full and initial source workbook roundtrip');
  const initialSourceResult=await page.evaluate(async()=>{
   const a=AtSourceIntake105,source=a.blankInitialSource();source.people=[{person_id:'p1',display_name:'synthetic',gender:'남자',group_id:'g1',group_name:'G1',source_group_history:{},source_attendee_type:''}];source.seats=['left','center','right'].map((kind,i)=>({seat_id:'s'+i,kind,label:'S'+i,source_row:1,source_col:i+1,source_col_span:1}));source.meeting_dates=[{date:'2027-01-03',meeting_type:'주말 집회',weekday:'일요일',source_row:1}];source.appointments=[{date:'2027-01-03',meeting_type:'주말 집회',person_id:'p1',assignment_text:'사회',source_row:1,source_column:1}];
   const base=await a.envelope(source),make=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;},button=(text,fn)=>{const b=make('button',text);b.onclick=fn;return b;};let state={data:null,raw:null,sha256:null,revision:0},writes=0;const host=make('div');document.body.append(host);let intake;const render=()=>{host.replaceChildren();intake.render(host,'excel');};intake=a.create({make,button,authorized:()=>true,refresh:render,readState:async()=>state,save:async(doc,expected)=>{if(expected.revision!==0||state.revision!==0)throw Error('NOT_EMPTY');writes++;state={data:JSON.parse(doc.payload_json),raw:doc,sha256:doc.sha256,revision:1};return {revision:1};},afterSave:()=>{}});render();
   const workbook=a.workbook([['안내',[['schema','atasst-initial-source-xlsx-v1'],['spec_version','1.0'],['source_note',source.source_note]]],...a.SPECS.map(([name,key,cols])=>[name,[cols,...source[key].map(row=>cols.map(c=>typeof row[c]==='object'?JSON.stringify(row[c]):String(row[c]??''))) ]])]);const dt=new DataTransfer();dt.items.add(new File([workbook],'initial.xlsx'));const input=host.querySelector('[aria-label="최초 등록 Excel 불러오기"]');input.files=dt.files;input.dispatchEvent(new Event('change'));while(intake.isBusy())await new Promise(r=>setTimeout(r,10));const noWrite=writes===0;const confirmOld=window.confirm;window.confirm=()=>true;[...host.querySelectorAll('button')].find(b=>b.textContent==='변경사항 저장 및 반영').click();while(intake.isBusy())await new Promise(r=>setTimeout(r,10));window.confirm=confirmOld;const saved=writes===1&&state.sha256===base.sha256&&host.innerText.includes('서버 등록 및 재조회 PASS');const backup=await a.exportFullBackup(state),restored=await a.readXlsx(await backup.arrayBuffer(),null);const exact=restored.backup.raw.sha256===state.sha256;const old=state;intake.clear();state={data:null,raw:null,sha256:null,revision:0};writes=0;render();const upload=new DataTransfer();upload.items.add(new File([backup],"backup.xlsx"));let first=host.querySelector('[aria-label="빈 서버에 기초자료 백업 복원"]');first.files=upload.files;first.dispatchEvent(new Event("change"));while(intake.isBusy())await new Promise(r=>setTimeout(r,10));const locked=host.querySelector(".at-import-scroll input").disabled&&writes===0;window.confirm=()=>true;[...host.querySelectorAll("button")].find(b=>b.textContent==="변경사항 저장 및 반영").click();while(intake.isBusy())await new Promise(r=>setTimeout(r,10));const firstRestore=locked&&writes===1&&state.raw.payload_json===old.raw.payload_json&&state.sha256===old.sha256;first=host.querySelector('[aria-label="빈 서버에 기초자료 백업 복원"]');first.files=upload.files;first.dispatchEvent(new Event("change"));while(intake.isBusy())await new Promise(r=>setTimeout(r,10));const overwriteBlocked=writes===1&&host.innerText.includes("최초 복원 차단");window.confirm=confirmOld;const empty=await a.readXlsx(await a.exportInitialTemplate('roster').arrayBuffer(),'roster',{initialOnly:true});const part=empty.people.length===0&&empty.vehicles.length===0;
   let merged=a.blankInitialSource();for(const scope of [...a.PARTS].reverse()){const sheets=a.SPECS.filter(([,key])=>scope.keys.includes(key)).map(([name,key,cols])=>[name,[cols,...source[key].filter(row=>key!=='appointments'||scope.id==='program_weekend').map(row=>cols.map(c=>typeof row[c]==='object'?JSON.stringify(row[c]):String(row[c]??'')))]]);const book=a.workbook([['안내',[['schema','atasst-initial-part-xlsx-v1'],['spec_version','1.0'],['part',scope.id]]],...sheets]);const data=await a.readXlsx(await book.arrayBuffer(),scope.id,{initialOnly:true});merged=a.mergeInitialPart(merged,data,scope.id);merged=a.mergeInitialPart(merged,data,scope.id);}
   const partsMerged=(await a.envelope(merged)).sha256===base.sha256;let conflictBlocked=false,emptyBlocked=false;try{a.mergeInitialPart(merged,{part:'roster',import_schema:'atasst-initial-part-xlsx-v1',people:[{...source.people[0],display_name:'changed'}],vehicles:[]},'roster');}catch{conflictBlocked=true;}try{await a.envelope(a.blankInitialSource());}catch{emptyBlocked=true;}host.remove();return {noWrite,saved,exact,part,partsMerged,conflictBlocked,emptyBlocked,firstRestore,overwriteBlocked};
  });assert.deepEqual(initialSourceResult,{noWrite:true,saved:true,exact:true,part:true,partsMerged:true,conflictBlocked:true,emptyBlocked:true,firstRestore:true,overwriteBlocked:true});pass('initial source-only UI saves verified original, no premature write, exact backup and blank part');

  const fullArchive=await page.evaluate(async()=>{
   const a=AtSourceIntake105,{exportOperationalArchiveWorkbook,archiveSheets}=await import('./atasst-operational-archive-xlsx-candidate.mjs'),createdAt='2026-12-08T00:00:00.000Z',documents=[{path:'attendanceMeetings/m/attendanceRevisions/r/items/p',value:['map',[['count',['number','1']],['who',['reference','people/p']]]]},{path:'futureCollection/orphan/sub/new',value:['map',[['when',['timestamp','1700000000',123456000]]]]},{path:'people/p',value:['map',[['name',['string','합성 자료']]]]}],manifest={schema:'atasst-firestore-archive-lab-v1',source_project:'demo-atasst-xlsx',document_count:3,collection_counts:{attendanceMeetings:1,futureCollection:1,people:1},scope:'firestore-documents-only',auth_credentials_included:false},payload_json=JSON.stringify({manifest,documents}),sha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(payload_json))),b=>b.toString(16).padStart(2,'0')).join(''),archive={schema:manifest.schema,sha256,payload_json},blob=await exportOperationalArchiveWorkbook(archive,{createdAt}),buffer=await blob.arrayBuffer(),loaded=await a.readXlsx(buffer,null,{operationalArchive:true});let wrong=false,tampered=false,missing=false,viewTampered=false;try{await a.readXlsx(buffer);}catch{wrong=true;}const tabs=await archiveSheets(archive,{createdAt}),index=tabs.find(([n])=>n.startsWith('문서목록_'));index[1][1][1]='changed/path';try{await a.readXlsx(await a.workbook(tabs).arrayBuffer(),null,{operationalArchive:true});}catch{tampered=true;}const fresh=await archiveSheets(archive,{createdAt});try{await a.readXlsx(await a.workbook(fresh.filter(([n])=>!n.startsWith('DB원본_'))).arrayBuffer(),null,{operationalArchive:true});}catch{missing=true;}const views=await archiveSheets(archive,{createdAt}),other=views.find(([n])=>n==='DB_기타DB_001');const unknownView=other[1][1][0]==='futureCollection/orphan/sub/new';other[1][1][1]='changed';try{await a.readXlsx(await a.workbook(views).arrayBuffer(),null,{operationalArchive:true});}catch{viewTampered=true;}const old=await archiveSheets(archive,{createdAt,specVersion:'3.0'}),oldRead=await a.readXlsx(await a.workbook(old).arrayBuffer(),null,{operationalArchive:true});return {exact:loaded.archive.payload_json===payload_json&&loaded.archive.sha256===sha256,unknown:loaded.manifest.collection_counts.futureCollection===1,locked:loaded.operationalRestoreAllowed===false,wrong,tampered,missing,unknownView,viewTampered,legacy:oldRead.specVersion==='3.0'&&oldRead.archive.payload_json===payload_json};
  });assert.deepEqual(fullArchive,{exact:true,unknown:true,locked:true,wrong:true,tampered:true,missing:true,unknownView:true,viewTampered:true,legacy:true});pass('full Firestore typed Excel archive exact roundtrip, future collection and tamper rejection');
  const readiness=await page.evaluate(async()=>{
   const {inspectArchiveRecoveryReadiness,renderArchiveRecoveryReadiness}=await import('./atasst-archive-recovery-readiness-candidate.mjs'),{exportOperationalArchiveWorkbook}=await import('./atasst-operational-archive-xlsx-candidate.mjs'),a=AtSourceIntake105;
   const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,'0')).join('');
   const docs=[{path:'attendanceMeetings/m/attendanceRevisions/r',value:['map',[['state',['string','CLOSED']]]]},{path:'people/p',value:['map',[['is_active',['bool',true]],['user_account_uid',['string','u']]]]},{path:'userAccounts/u',value:['map',[['account_status',['string','ACTIVE']],['person_id',['string','p']],['role',['string','MASTER_ADMIN']]]]}],manifest={schema:'atasst-firestore-archive-lab-v1',source_project:'demo-atasst-recovery',document_count:3,collection_counts:{attendanceMeetings:1,people:1,userAccounts:1},scope:'firestore-documents-only',auth_credentials_included:false},payload_json=JSON.stringify({manifest,documents:docs}),archive={schema:manifest.schema,sha256:await hash(payload_json),payload_json};
   const blob=await exportOperationalArchiveWorkbook(archive,{createdAt:'2026-12-09T00:00:00.000Z'}),parsed=await a.readXlsx(await blob.arrayBuffer(),null,{operationalArchive:true}),report=await inspectArchiveRecoveryReadiness(parsed);
   const host=document.createElement('div');document.body.append(host);let role=0,live=true;
   const make=(t,v,c)=>{const e=document.createElement(t);if(v!==undefined)e.textContent=v;if(c)e.className=c;return e;},button=(t,fn)=>{const b=make('button',t);b.onclick=fn;return b;};
   try{
    renderArchiveRecoveryReadiness(host,{make,button,checkRole:async()=>{role++},authorized:()=>live});
    const input=host.querySelector('input'),dt=new DataTransfer();dt.items.add(new File([blob],'archive.xlsx'));input.files=dt.files;input.onchange();await host.querySelector('button').onclick();
    return {inventory:report.documentCount===3&&report.rootCount===3,orphan:report.checks.find(x=>x.key==='missingParents').count===1,account:report.checks.find(x=>x.key==='accountLinks').status==='VERIFIED',locked:report.operationalRestoreAllowed===false&&report.writes===0&&!report.liveCompletenessVerified,display:role===2&&host.textContent.includes('운영 복원 불가')&&host.textContent.includes('3문서')};
   }finally{live=false;host.remove();}
  });assert.deepEqual(readiness,{inventory:true,orphan:true,account:true,locked:true,display:true});pass('local archive recovery readiness distinguishes valid workbook from operational restore');
  const vehicleArchive=await page.evaluate(async()=>{
   const a=AtSourceIntake105,{archiveSheets,exportOperationalArchiveWorkbook}=await import('./atasst-operational-archive-xlsx-candidate.mjs');
   const createdAt='2026-12-09T00:00:00.000Z',hash=async x=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(x))),b=>b.toString(16).padStart(2,'0')).join('');
   const source={schema:'atasst-private-source-v1',people:[],vehicles:[{person_id:'p1',plate_last4:'0123',manufacturer:'현대',model:'가상모델',source_date:'',color:'흰색',vehicle_type:'SUV'}],meeting_dates:[],appointments:[],seats:[],source_files:[]};
   const sourceJson=JSON.stringify(source),sourceSha=await hash(sourceJson);
   const documents=[{path:'migrationSources/seatattend-v0292-103',value:['map',[['payload_json',['string',sourceJson]],['schema',['string',source.schema]],['sha256',['string',sourceSha]]]]}];
   const manifest={schema:'atasst-firestore-archive-lab-v1',source_project:'demo-atasst-vehicle',document_count:1,collection_counts:{migrationSources:1},scope:'firestore-documents-only',auth_credentials_included:false};
   const payload_json=JSON.stringify({manifest,documents}),archive={schema:manifest.schema,payload_json,sha256:await hash(payload_json)};
   const sheets=await archiveSheets(archive,{createdAt}),rows=sheets.find(([n])=>n==='열람_차량_001')[1];
   const blob=await exportOperationalArchiveWorkbook(archive,{createdAt}),loaded=await a.readXlsx(await blob.arrayBuffer(),null,{operationalArchive:true});
   return {version:loaded.specVersion,exact:loaded.archive.payload_json===payload_json,columns:rows[0].slice(-2),values:rows[1].slice(-2)};
  });assert.deepEqual(vehicleArchive,{version:'3.2',exact:true,columns:['color','vehicle_type'],values:['흰색','SUV']});pass('full archive v3.2 vehicle attributes retained in raw and readable view');
  const largeBackup=await page.evaluate(async()=>{const {exportOperationalArchiveWorkbook}=await import('./atasst-operational-archive-xlsx-candidate.mjs'),a=AtSourceIntake105,documents=Array.from({length:20},(_,i)=>({path:'syntheticLarge/p'+String(i).padStart(3,'0'),value:['map',[['payload',['string','가나다라'.repeat(40000)]]]]})),manifest={schema:'atasst-firestore-archive-lab-v1',source_project:'demo-atasst-capacity',document_count:documents.length,collection_counts:{syntheticLarge:documents.length},scope:'firestore-documents-only',auth_credentials_included:false},payload_json=JSON.stringify({manifest,documents}),rawBytes=new TextEncoder().encode(payload_json),sha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',rawBytes)),b=>b.toString(16).padStart(2,'0')).join(''),archive={schema:manifest.schema,sha256,payload_json};const blob=await exportOperationalArchiveWorkbook(archive,{createdAt:'2026-12-08T00:00:00.000Z'}),buf=await blob.arrayBuffer(),loaded=await a.readXlsx(buf,null,{operationalArchive:true});return {largerThanOld:rawBytes.length>8*1024*1024,compressed:blob.size<rawBytes.length,exact:loaded.archive.payload_json===payload_json&&loaded.archive.sha256===sha256,all:loaded.manifest.document_count===20};});assert.deepEqual(largeBackup,{largerThanOld:true,compressed:true,exact:true,all:true});pass('single compressed workbook exceeds prior 8MiB raw cap without dropping documents');
  const officialInputs=await page.evaluate(async()=>{
   const a=AtSourceIntake105,{officialInputRegistry,exportOfficialInputTemplate,planTalkInput,planOfficialSourcePart}=await import('./atasst-official-input-candidate.mjs');let parsed=0;
   for(const p of officialInputRegistry(a)){const bytes=await exportOfficialInputTemplate(p.id,a).arrayBuffer();if(p.id==='talk'){const c=await a.readXlsx(bytes,'talk',{officialTalk:true});if(c.topics.length===0&&c.speakers.length===0&&c.assignments.length===0)parsed++;}else if(p.id==='membership'){const c=await a.readXlsx(bytes,null,{membershipEvidence:true});if(c.schema==='atasst-membership-input-xlsx-v2'&&c.evidence.memberships.length===0)parsed++;}else{const c=await a.readXlsx(bytes,p.id,{initialOnly:true}),update=await a.readXlsx(bytes,p.id,{officialSourcePart:true});if(c.part===p.id&&JSON.stringify(c)===JSON.stringify(update))parsed++;}}
   const topics=Array.from({length:194},(_,i)=>({number:i+1,title:i<162?'Synthetic '+(i+1):'사용하지 않음',active:i<162})),speaker={speaker_id:'ext1',name:'Synthetic speaker',congregation:'Synthetic congregation'},row={date:'2027-01-03',topic_number:1,speaker_kind:'EXTERNAL',speaker_id:'ext1',speaker_name:speaker.name,congregation:speaker.congregation,status:'SCHEDULED'},source={people:[],meeting_dates:[{date:row.date,meeting_type:'주말 집회'}]},base={schema:'atasst-public-talk-input-xlsx-v1',topics,speakers:[speaker],assignments:[row]};
   const book=a.workbook([['안내',[['schema',base.schema],['spec_version','1.0'],['part','talk']]],['공개 강연 제목',[['number','title','active'],...topics.map(t=>[t.number,t.title,t.active?'TRUE':'FALSE'])]],['외부 연사',[['speaker_id','name','congregation'],[speaker.speaker_id,speaker.name,speaker.congregation]]],['공개 강연 일정',[['date','topic_number','speaker_kind','speaker_id','speaker_name','congregation','status'],Object.values(row)]]]),c=await a.readXlsx(await book.arrayBuffer(),'talk',{officialTalk:true});
   let noConfirm=false,wrongMenu=false,changedSpeaker=false;try{await planTalkInput(c,{source,operationId:'test1'});}catch{noConfirm=true;}try{await a.readXlsx(await book.arrayBuffer(),'talk');}catch{wrongMenu=true;}
   const init=await planTalkInput(c,{source,operationId:'test1',confirmed:true,decide:()=>true}),old=init.state,empty=await planTalkInput({...c,topics:[],speakers:[],assignments:[]},{source,current:old,operationId:'test2',confirmed:true,decide:()=>true}),changed=await planTalkInput({...c,topics:[],speakers:[],assignments:[{...row,status:'HELD'}]},{source,current:old,operationId:'test3',confirmed:true,decide:()=>true}),kept=await planTalkInput({...c,topics:[],speakers:[],assignments:[{...row,status:'CANCELLED'}]},{source,current:old,operationId:'test4',confirmed:true,decide:()=>false});
   try{await planTalkInput({...c,topics:[],speakers:[{...speaker,name:'different'}],assignments:[]},{source,current:old,operationId:'test5',confirmed:true,decide:()=>true});}catch{changedSpeaker=true;}
   return {parsed,noConfirm,wrongMenu,changedSpeaker,history:changed.state.history.length===2&&changed.state.history[0].status==='SCHEDULED'&&changed.state.assignments[0].status==='HELD',preserved:JSON.stringify(empty.state)===JSON.stringify(old)&&JSON.stringify(kept.state)===JSON.stringify(old),readOnly:init.writes===0&&init.operationalWriteAllowed===false};
  });assert.deepEqual(officialInputs,{parsed:8,noConfirm:true,wrongMenu:true,changedSpeaker:true,history:true,preserved:true,readOnly:true});pass('official eight input scopes, explicit talk review and preserved history');
  const pureInput=await page.evaluate(async()=>{
   const a=AtSourceIntake105,cols=['date','meeting_type','person_id','assignment_text'],rows=[['2027-01-03','주말 집회','p1','사회']],book=(scope,columns=cols)=>a.workbook([['안내',[['schema','atasst-initial-part-xlsx-v2'],['spec_version','2.0'],['part',scope]]],['임명표',[columns,...rows]]]);
   const parsed=await a.readXlsx(await book('program_weekend').arrayBuffer(),'program_weekend',{initialOnly:true});
   const prior=a.blankInitialSource();prior.appointments=[{date:rows[0][0],meeting_type:rows[0][1],person_id:'p1',assignment_text:'사회',source_row:99,source_column:8}];
   const merged=a.mergeInitialPart(prior,parsed,'program_weekend');
   let extra=false;try{await a.readXlsx(await book('program_weekend',[...cols,'source_row']).arrayBuffer(),'program_weekend',{initialOnly:true});}catch{extra=true;}
   const other=await a.readXlsx(await a.exportInitialTemplate('other').arrayBuffer(),'other',{initialOnly:true});
   return {oldPreserved:JSON.stringify(merged.appointments)===JSON.stringify(prior.appointments),generated:parsed.appointments[0].source_row===1&&parsed.appointments[0].source_column===1,extra,other:other.source_files.length===0,noSource:a.PURE_INPUT_SPECS.every(([,k,c])=>!c.some(x=>x.startsWith('source_')))};
  });assert.deepEqual(pureInput,{oldPreserved:true,generated:true,extra:true,other:true,noSource:true});pass('pure input v2 four appointment fields, old coordinates preserved, source columns rejected');
  const pureMember=await page.evaluate(async()=>{
   const a=AtSourceIntake105,{attachMembershipEvidence}=await import('./attendance-phone-inventory-candidate.mjs');
   const book=a.workbook([['안내',[['schema','atasst-membership-input-xlsx-v2'],['spec_version','2.0']]],['성원 확인',[['person_id','display_name','is_active'],['p1','Synthetic','TRUE']]],['집단 확인',[['group_id','group_name','active_state'],['g1','G1','ACTIVE']]],['소속 이력',[['membership_id','person_id','group_id','valid_from','valid_to'],['h1','p1','g1','2020-01-01','']]]]),p=await a.readXlsx(await book.arrayBuffer(),null,{membershipEvidence:true});
   let denied=false;try{await attachMembershipEvidence({schema:'phone-private-inventory-v1'},p);}catch(e){denied=e.message==='PHONE_MEMBERSHIP_REVIEW_REQUIRED';}
   const s=a.blankInitialSource();s.people=[{person_id:'p1',display_name:'Synthetic',gender:'남자',group_id:'g1',group_name:'G1',source_group_history:{},source_attendee_type:''}];s.seats=['left','center','right'].map((kind,i)=>({seat_id:'s'+i,kind,label:'S'+i,source_row:1,source_col:i+1,source_col_span:1}));
   const raw=await a.envelope(s),trusted=structuredClone(p.evidence);trusted.memberships[0].evidence_sha256='a'.repeat(64);
   const approved=await attachMembershipEvidence({schema:'phone-private-inventory-v1',raw,referenceDay:'2027-01-03',evidence:trusted},p);
   return {noHash:!Object.hasOwn(p.evidence.memberships[0],'evidence_sha256'),denied,matched:approved.evidence.memberships[0].evidence_sha256==='a'.repeat(64)};
  });assert.deepEqual(pureMember,{noHash:true,denied:true,matched:true});pass('pure membership input separate from independent trusted evidence');



  // AT-12011-INPUT-001: exercise only the new six populated input files together.
  const populatedPure=await page.evaluate(async()=>{
   const a=AtSourceIntake105,r=AtRealSource103;
   const fixtures={
    roster:{people:[['p1','합성 성원 A','남자','g1','시험 집단',''],['p2','합성 성원 B','여자','g1','시험 집단','']],vehicles:[['p1','0123','흰색','SUV','현대','시험모델'],['p2','1234','','','','']]},
    program_weekday:{appointments:[['2027-01-07','평일 집회','p1','사회']]},
    program_weekend:{appointments:[['2027-01-10','주말 집회','p2','사회']]},
    guides:{appointments:[['2027-01-10','주말 집회','p1','실내안내'],['2027-01-10','주말 집회','p2','출입안내']]},
    sound:{appointments:[['2027-01-10','주말 집회','p1','PC'],['2027-01-10','주말 집회','p2','청중마이크 1']]},
    other:{meeting_dates:[['2027-01-07','평일 집회'],['2027-01-10','주말 집회']],seats:[['s1','left','L1','1','1','1'],['s2','left','L2','1','2','1'],['s3','center','C1','1','1','1'],['s4','right','R1','1','1','1']]}
   };
   const make=(tag,t,cls)=>{const e=document.createElement(tag);if(t!==undefined)e.textContent=t;if(cls)e.className=cls;return e;};
   const button=(t,fn)=>{const b=make('button',t);b.onclick=fn;return b;};
   const host=make('div');document.body.append(host);
   let state={data:null,raw:null,sha256:null,revision:0},writes=0,reads=0,intake;
   const render=()=>{host.replaceChildren();intake.render(host,'excel');};
   intake=a.create({make,button,authorized:()=>true,refresh:render,readState:async()=>{reads++;return state;},save:async(doc,expected)=>{if(expected.revision!==0||state.revision!==0)throw Error('NOT_EMPTY');writes++;state={data:JSON.parse(doc.payload_json),raw:doc,sha256:doc.sha256,revision:1};return {revision:1};},afterSave:()=>{}});
   const wait=async()=>{for(let i=0;i<500&&intake.isBusy();i++)await new Promise(r=>setTimeout(r,10));if(intake.isBusy())throw Error('PURE_INPUT_TIMEOUT');};
   const prev=window.confirm;window.confirm=()=>true;
   try{
    render();let accepted=0;
    // Intentionally load appointments before roster to exercise deferred cross-file validation.
    for(const scope of [...a.PARTS].reverse()){
     const sheets=a.PURE_INPUT_SPECS.filter(([,key])=>scope.keys.includes(key)).map(([name,key,cols])=>[name,[cols,...fixtures[scope.id][key]]]);
     const book=a.workbook([['안내',[['schema','atasst-initial-part-xlsx-v2'],['spec_version','2.0'],['part',scope.id]]],...sheets]);
     const file=host.querySelector('[data-initial-part="'+scope.id+'"] input[type=file]');
     if(!file)throw Error('PURE_INPUT_MENU '+scope.id);
     const dt=new DataTransfer();dt.items.add(new File([book],scope.filename));file.files=dt.files;file.dispatchEvent(new Event('change'));await wait();
     if(!host.innerText.includes('분리 Excel 추가 완료'))throw Error('PURE_INPUT_REJECTED '+scope.id+' '+host.innerText.slice(-300));
     accepted++;
    }
    const noWrite=writes===0;
    [...host.querySelectorAll('button')].find(b=>b.textContent==='변경사항 저장 및 반영').click();await wait();
    if(!state.raw)throw Error('PURE_INPUT_SAVE '+host.innerText.slice(-300));
    const decoded=await r.decode(state.raw),scopeExact=a.PARTS.every(p=>{
     const data=a.partData(decoded,p.id);
     return a.PURE_INPUT_SPECS.filter(([,key])=>p.keys.includes(key)).every(([,key,cols])=>{
      const mapped={attendee_type:'source_attendee_type',seat_row:'source_row',seat_column:'source_col',seat_column_span:'source_col_span'};
      const actual=data[key].map(row=>cols.map(k=>String(row[mapped[k]||k]??''))).map(x=>JSON.stringify(x)).sort();
      return JSON.stringify(actual)===JSON.stringify(fixtures[p.id][key].map(x=>JSON.stringify(x)).sort());
     });
    });
    const plan=r.appointmentPlan(decoded,'2027-01-07','2027-01'),weekend=plan.find(x=>x.date==='2027-01-10');
    return {accepted,noWrite,saveReadback:writes===1&&reads>=8&&host.innerText.includes('서버 등록 및 재조회 PASS'),scopeExact,plate:decoded.vehicles[0].plate_last4==='0123',vehicleSearch:['01','12','123','0123','흰색','suv','현대','모델'].every(q=>r.vehicleMatches(decoded.vehicles,q).some(v=>v.person_id==='p1'))&&r.vehicleMatches(decoded.vehicles,'12').length===2&&r.vehicleMatches(decoded.vehicles,'1234').length===1&&r.vehicleMatches(decoded.vehicles,'1')===null&&r.vehicleMatches(decoded.vehicles,'unknown').length===0,weekday:decoded.meeting_dates.find(x=>x.date==='2027-01-07').weekday==='목요일',seat:r.seatSequence(decoded.seats,'s1').join(',')==='s1,s2',appointmentView:plan.length===2&&weekend.rows.length===5&&weekend.rows.filter(x=>r.appointmentRole(x.assignment_text)).length===2&&weekend.rows.filter(x=>r.soundRole(x.assignment_text)).length===2,sourceFree:decoded.source_files.length===0};
   }finally{window.confirm=prev;host.remove();}
  });assert.deepEqual(populatedPure,{accepted:6,noWrite:true,saveReadback:true,scopeExact:true,plate:true,vehicleSearch:true,weekday:true,seat:true,appointmentView:true,sourceFree:true});pass('AT-12011-INPUT-001 populated pure six workbook UI intake save/readback and consumer projection');

  const firstPhone=await page.evaluate(async()=>{
   const a=AtSourceIntake105,{createFirstRegistrationPhonePreview}=await import('./atasst-first-registration-phone-candidate.mjs');
   const {officialInputRegistry,renderOfficialInputDesk}=await import('./atasst-official-input-candidate.mjs');
   const day='2027-01-10',person={person_id:'p1',display_name:'합성 성원',gender:'남자',group_id:'g1',group_name:'시험 집단',source_group_history:{},source_attendee_type:''};
   const raw=await a.envelope({...a.blankInitialSource(),people:[person],seats:['left','center','right'].map((kind,i)=>({seat_id:'s'+i,kind,label:'S'+i,source_row:1,source_col:i+1,source_col_span:1})),meeting_dates:[{date:day,meeting_type:'주말 집회',weekday:'일요일',source_row:1}]});
   let live=true,reads=0,saves=0,continues=0,savedPlan=null,serverProgress=null;
   const make=(tag,t,cls)=>{const e=document.createElement(tag);if(t!==undefined)e.textContent=t;if(cls)e.className=cls;return e;},button=(t,fn)=>{const b=make('button',t);b.onclick=fn;return b;};
   const readInventory=async()=>{reads++;return {scope:'OBSERVED_ROOTS_AND_LIVE_GUARDS_ONLY',sourceState:{data:JSON.parse(raw.payload_json),raw,sha256:raw.sha256,revision:2},existingPeople:[{person_id:'p1',display_name:person.display_name,is_active:true,user_account_uid:'u1'}],existingAccounts:[{uid:'u1',data:{person_id:'p1',role:'MASTER_ADMIN',account_status:'ACTIVE'}}],rootCollections:['people','sourceImportBatches','sourceImportState','userAccounts'],actorUid:'u1'};};
   const writer={approve:async(plan,{confirmed})=>{if(!confirmed||plan.authority.actorUid!==plan.authority.reviewerUid||plan.authority.reviewMode!=='MASTER_SELF')throw Error('TEST_REVIEW');saves++;savedPlan=plan;serverProgress={job:plan.packet.job,next:0,total:plan.packet.steps.length,ready:false};return {progress:serverProgress};},load:async()=>serverProgress?{progress:serverProgress}:null,continueRegistration:async({confirmed,onProgress})=>{if(!confirmed||!savedPlan)throw Error('TEST_NO_PLAN');continues++;serverProgress={...serverProgress,next:serverProgress.total,ready:true};onProgress(serverProgress);return serverProgress;}};
   const ui=createFirstRegistrationPhonePreview({session:()=>({uid:'u1',same:()=>live}),readInventory,today:()=>day,make,button,operationId:()=> 'phone1',writer,enabled:true});
   const host=make('div'),deskHost=make('div');document.body.append(host,deskHost);const prevConfirm=window.confirm;window.confirm=()=>true;
   try{
    let deskReads=0,deskRoles=0;renderOfficialInputDesk(deskHost,{make,button,authorized:()=>live,today:()=>day,readState:async()=>{deskReads++;return {data:JSON.parse(raw.payload_json),raw,sha256:raw.sha256,revision:2};},checkRole:async()=>{deskRoles++;return true;}});
    ui.render(host);for(let i=0;i<20&&!ui.current().registrationChecked;i++)await new Promise(r=>setTimeout(r,0));const emptyBlocked=[...host.querySelectorAll('button')].find(x=>x.textContent==='8종 통합 사전검증').disabled;
    for(const p of officialInputRegistry(a)){
     let sheets;
     if(p.id==='talk')sheets=[['안내',[['schema','atasst-public-talk-input-xlsx-v1'],['spec_version','1.0'],['part','talk']]],['공개 강연 제목',[['number','title','active'],...Array.from({length:194},(_,i)=>[String(i+1),i<162?'합성 강연 '+(i+1):'(사용하지 않음)',i<162?'TRUE':'FALSE'])]],['외부 연사',[['speaker_id','name','congregation']]],['공개 강연 일정',[['date','topic_number','speaker_kind','speaker_id','speaker_name','congregation','status'],[day,'1','LOCAL','p1',person.display_name,'합성회중','SCHEDULED']]]];
     else if(p.id==='membership')sheets=[['안내',[['schema','atasst-membership-input-xlsx-v2'],['spec_version','2.0']]],['성원 확인',[['person_id','display_name','is_active'],['p1',person.display_name,'TRUE']]],['집단 확인',[['group_id','group_name','active_state'],['g1',person.group_name,'ACTIVE']]],['소속 이력',[['membership_id','person_id','group_id','valid_from','valid_to'],['h1','p1','g1','2025-01-01','']]]];
     else {const part=a.PARTS.find(q=>q.id===p.id);sheets=[['안내',[['schema','atasst-initial-part-xlsx-v2'],['spec_version','2.0'],['part',p.id]]],...a.PURE_INPUT_SPECS.filter(([,key])=>part.keys.includes(key)).map(([name,key,cols])=>[name,[cols,...(key==='vehicles'?[['p1','0123','흰색','SUV','현대','모델']]:[])]])];}
     const input=host.querySelector('[data-first-input="'+p.id+'"] input'),dt=new DataTransfer();dt.items.add(new File([a.workbook(sheets)],'renamed.xlsx'));input.files=dt.files;await input.onchange();const file=deskHost.querySelector('[data-official-input-scope="'+p.id+'"] input');file.files=dt.files;await file.onchange();
    }
    const deskButton=[...deskHost.querySelectorAll('button')].find(b=>b.textContent==='8종 자료 연계 검사');if(deskButton.disabled)throw Error('ORDINARY_LINKAGE_DISABLED');
    await deskButton.onclick();const linked=deskHost.querySelector('[data-official-linkage]');
    if(linked.dataset.state!=='LINKAGE_OK'||!linked.textContent.includes('차량 1건')||!linked.textContent.includes('실제 계정·등록 권한 미검증')||deskReads!==2||deskRoles!==2||saves!==0)throw Error('ORDINARY_LINKAGE_REVIEW');
    const btn=label=>[...host.querySelectorAll('button')].find(b=>b.textContent===label);
    const noRead=reads===0;await btn('8종 통합 사전검증').onclick();const result=ui.current();
    const displayed=host.innerText.includes('8종 사전검증 완료')&&host.innerText.includes('기존 계정 보존: 1')&&host.innerText.includes('서버 쓰기 0회');
    const saveBlocked=btn('검토한 자료 저장').disabled&&saves===0;
    await btn('MASTER 검토 완료').onclick();const reviewed=ui.current().reviewed&&!btn('검토한 자료 저장').disabled&&saves===0;
    await btn('검토한 자료 저장').onclick();const applied=saves===1&&ui.current().progress?.ready===false;
    await btn('등록 계속').onclick();const completed=continues===1&&ui.current().progress?.ready===true&&host.innerText.includes('최초 등록 완료');
    ui.clear();host.replaceChildren();ui.render(host);for(let i=0;i<20&&!ui.current().registrationChecked;i++)await new Promise(r=>setTimeout(r,0));const autoRecovered=ui.current().progress?.ready===true&&host.querySelectorAll('input[type=file]').length===0&&host.innerText.includes('Excel 재선택이 필요하지 않습니다.');if(!autoRecovered)throw Error('FIRST_REGISTRATION_AUTO_RECOVERY_UI');
    live=false;const logout=ui.current()===null;return {emptyBlocked,noRead,selected:result.selected,reads,counts:result.report?.counts?.vehicles===1&&result.report?.counts?.topics===194&&result.report?.counts?.memberships===1,displayed,saveBlocked,reviewed,applied,completed,logout};
   }finally{window.confirm=prevConfirm;ui.clear();host.remove();deskHost.remove();}
  });assert.deepEqual(firstPhone,{emptyBlocked:true,noRead:true,selected:8,reads:1,counts:true,displayed:true,saveBlocked:true,reviewed:true,applied:true,completed:true,logout:true});pass('phone-only actual eight-XLSX UI through review, mocked save and progress, no external JSON');
  const rosterLifecycleUI=await page.evaluate(async()=>{
   const {renderRosterLifecycleCandidate}=await import('./atasst-roster-lifecycle-ui-candidate.mjs');
   const host=document.createElement('div');document.body.append(host);
   const make=(tag,t,c)=>{const el=document.createElement(tag);if(t!==undefined)el.textContent=t;if(c)el.className=c;return el;};
   const button=(t,fn)=>{const b=make('button',t);b.onclick=fn;return b;};
   let previews=0,saves=0,saved=null,live=true;const today='2026-12-09',oldConfirm=window.confirm;window.confirm=()=>true;
   const client={options:async()=>({people:[{person_id:'p1',display_name:'합성 성원',group_name:'시험1'}],groups:[{group_id:'g2',group_name:'시험2'}]}),preview:async req=>{previews++;return {personAfter:{display_name:'합성 성원',group_name:'시험2'},personBefore:{group_name:'시험1'},after:[{group_id:'g2',valid_from:today,valid_to:null}],request:req};},save:async(p,o)=>{if(o.confirmed!==true)throw Error('TEST_CONFIRM');saves++;saved=p.request;return {view:{person:{display_name:'합성 성원',group_name:'시험2'}}};}};
   try{
    renderRosterLifecycleCandidate(host,{client,session:()=>({uid:'u1',same:()=>live}),today:()=>today,make,button});
    const btn=t=>[...host.querySelectorAll('button')].find(x=>x.textContent===t),field=t=>host.querySelector('[aria-label="'+t+'"]');
    await btn('성원·집단 자료 조회').onclick();const blocked=btn('검토한 성원·소속 변경 저장').disabled;
    function set(t,v){const e=field(t);e.value=v;e.onchange();}
    set('작업 구분','TRANSFER_CURRENT_GROUP');set('기존 성원','p1');set('새 집단','g2');set('변경 사유','시험 이동');
    await btn('변경 내용 검증').onclick();const review=previews===1&&saves===0&&!btn('검토한 성원·소속 변경 저장').disabled&&host.textContent.includes('시험1 → 시험2');
    set('변경 사유','수정 사유');const invalidated=btn('검토한 성원·소속 변경 저장').disabled;
    await btn('변경 내용 검증').onclick();await btn('검토한 성원·소속 변경 저장').onclick();
    return {blocked,review,invalidated,saved:saves===1&&saved.kind==='TRANSFER_CURRENT_GROUP'&&saved.personId==='p1'&&saved.groupId==='g2'&&saved.reason==='수정 사유'&&host.textContent.includes('저장 PASS')};
   }finally{live=false;window.confirm=oldConfirm;host.remove();}
  });assert.deepEqual(rosterLifecycleUI,{blocked:true,review:true,invalidated:true,saved:true});pass('phone roster lifecycle controls invalidate changed review and confirm mocked save');
  const maintenanceUI=await page.evaluate(async()=>{
   const {renderRosterMaintenanceRecovery}=await import('./atasst-roster-maintenance-workflow-candidate.mjs'),{renderRosterLifecycleCandidate}=await import('./atasst-roster-lifecycle-ui-candidate.mjs');
   const host=document.createElement('div');document.body.append(host);
   const make=(tag,t,c)=>{const el=document.createElement(tag);if(t!==undefined)el.textContent=t;if(c)el.className=c;return el;},button=(t,fn)=>{const b=make('button',t);b.onclick=fn;return b;};
   let phase='REVIEWED',owned=true,n=0,changed=0,canceled=0,live=true,approve=false;const old=window.confirm;window.confirm=()=>approve;
   const status=async()=>({phase,owned,next:n,count:5}),client={status,isBusy:()=>false,advance:async()=>{if(phase==='REVIEWED')phase='APPLYING';else if(phase==='APPLYING'&&n<5)n=5;else if(phase==='APPLYING')phase='VERIFYING';else phase='IDLE';return {phase};},cancel:async()=>{canceled++;phase='IDLE';return {phase};}};
   const session=()=>({uid:'u1',same:()=>live});
   try{
    const view=renderRosterMaintenanceRecovery(host,{client,session,make,button,onChanged:()=>changed++,initialStatus:await status()});
    await Promise.resolve();await Promise.resolve();await Promise.resolve();
    const btn=label=>[...host.querySelectorAll('button')].find(e=>e.textContent===label);
    const reviewed=!!btn('저장 시작 전 작업 취소')&&!btn('저장 시작 전 작업 취소').disabled;
    await btn('단계별 저장 시작').onclick();const declined=phase==='REVIEWED'&&!btn('단계별 저장 시작').disabled;
    approve=true;await btn('단계별 저장 시작').onclick();const started=phase==='APPLYING'&&btn('저장 시작 전 작업 취소').disabled;
    await btn('보호 작업 계속').onclick();const progress=host.textContent.includes('5 / 5');
    await btn('최종 원본 확정').onclick();const verifying=phase==='VERIFYING';
    await btn('검증 및 보호 잠금 해제').onclick();const done=phase==='IDLE'&&host.textContent.includes('정상 운영 가능')&&changed===4&&canceled===0;
    owned=false;phase='APPLYING';view.renderStatus(await status());const foreign=btn('최종 원본 확정').disabled&&btn('저장 시작 전 작업 취소').disabled;
    view.clear();host.replaceChildren();
    let reserved=0;
    const formClient={options:async()=>({people:[],groups:[{group_id:'g1',group_name:'합성 집단'}]}),preview:async req=>({request:req,personBefore:null,personAfter:{display_name:'합성 신규',group_name:'합성 집단'},after:[{group_id:'g1',valid_from:'2026-12-10',valid_to:null}]}),reserve:async(p,o)=>{if(o.confirmed!==true)throw Error('CONFIRM');reserved++;return {reserved:true,phase:'REVIEWED'};}};
    renderRosterLifecycleCandidate(host,{client:formClient,session,make,button,today:()=> '2026-12-10'});
    await btn('성원·집단 자료 조회').onclick();
    for(const [label,v] of [['신규 성원 ID','p2'],['성명','합성 신규'],['새 집단','g1'],['변경 사유','등록']]){const el=host.querySelector('[aria-label="'+label+'"]');el.value=v;el.onchange();}
    await btn('변경 내용 검증').onclick();await btn('검토한 성원·소속 변경 저장').onclick();
    const reservation=reserved===1&&host.textContent.includes('자료 저장 전')&&!host.textContent.includes('저장 PASS');
    return {reviewed,declined,started,progress,verifying,done,foreign,reservation};
   }finally{live=false;window.confirm=old;host.remove();}
  });assert.deepEqual(maintenanceUI,{reviewed:true,declined:true,started:true,progress:true,verifying:true,done:true,foreign:true,reservation:true});pass('A phone recovery UI follows server phases, foreign ownership and reservation not final save');
  const dayMenu=await page.evaluate(async()=>{
   const {createRegisteredDayMenu}=await import('./atasst-registered-day-menu-candidate.mjs');
   const host=document.createElement('div');document.body.append(host);
   const make=(tag,t,c)=>{const el=document.createElement(tag);if(t!==undefined)el.textContent=t;if(c)el.className=c;return el;},button=(t,fn)=>{const b=make('button',t);b.onclick=fn;return b;};
   const day='2026-12-10',envelope={preparedBy:'u1',binding:{meetingType:'주말 집회',receiptId:'receipt'}},preview={day,envelope,anchor:{manifest:{roster_ids:['p1'],seat_ids:['s1']}},typed:{rows:{r0:{}}}};
   let uid='u1',writes=0,approved=0,linked=0,live=true,allowed=true,confirm=true;
   const publisher={preview:async()=>preview,publish:async(p,o)=>{if(o.confirmed)writes++;}},preparation={inspectDayReview:async()=>({day,envelope}),verifyDayProposal:async()=>({receiptId:'receipt'}),approveDay:async r=>{if(r.actorUid==='u1'&&r.reviewerUid==='u2'&&r.confirmed)approved++;},prepareDay:async()=>{linked++;}};
   let ui;const refresh=()=>{host.replaceChildren();ui.render(host);};
   ui=createRegisteredDayMenu({publisher,preparation,session:()=>({uid,same:()=>live}),today:()=>day,canWrite:()=>allowed,make,button,refresh,confirmAction:()=>confirm});refresh();
   const btn=s=>[...host.querySelectorAll('button')].find(b=>b.textContent===s);
   try{
    await btn('집회 자료 미리 확인').onclick();const summary=host.textContent.includes('성원 1명');
    confirm=false;await btn('검토 요청 자료 저장').onclick();const declined=writes===0;confirm=true;
    await btn('검토 요청 자료 저장').onclick();const own=writes===1&&!!btn('검토 완료 자료 연결')&&!btn('별도 MASTER 검토 승인');
    allowed=false;await btn('검토 완료 자료 연결').onclick();const blocked=linked===0;allowed=true;
    await btn('검토 완료 자료 연결').onclick();const connected=linked===1;
    ui.clear();uid='u2';refresh();await btn('저장된 집회 검토 자료 조회').onclick();const independent=!!btn('별도 MASTER 검토 승인')&&!btn('검토 완료 자료 연결');
    await btn('별도 MASTER 검토 승인').onclick();return {summary,declined,own,blocked,connected,independent,approved:approved===1};
   }finally{live=false;host.remove();}
  });assert.deepEqual(dayMenu,{summary:true,declined:true,own:true,blocked:true,connected:true,independent:true,approved:true});pass('registered day menu prepare, independent review, link and unsaved-input guard');
  const adminReadUI=await page.evaluate(async()=>{
   const {createAdminReadMenu}=await import('./atasst-admin-read-menu-candidate.mjs');
   const host=document.createElement('div');document.body.append(host);
   const make=(tag,t,c)=>{const el=document.createElement(tag);if(t!==undefined)el.textContent=t;if(c)el.className=c;return el;},button=(t,fn)=>{const b=make('button',t);b.onclick=fn;return b;};
   let allowed=true,live=true,ui;
   const client={readParticipants:async()=>{if(!allowed)throw Error('DENIED');return {role:'ADMIN',readOnly:true,participants:[{personId:'p1',displayName:'합성 성원'}]};}};
   const refresh=()=>{host.replaceChildren();ui.render(host);};
   ui=createAdminReadMenu({client,session:()=>({same:()=>live}),make,button,refresh});refresh();
   try{
    const initial=!host.textContent.includes('합성 성원');
    await host.querySelector('button').onclick();const read=host.textContent.includes('합성 성원')&&host.querySelectorAll('button').length===1;
    ui.invalidate();const cleared=!host.textContent.includes('합성 성원');
    allowed=false;await host.querySelector('button').onclick();const denied=!host.textContent.includes('합성 성원')&&host.textContent.includes('조회 실패');
    live=false;ui.clear();refresh();return {initial,read,cleared,denied,logout:host.childNodes.length===0};
   }finally{host.remove();}
  });assert.deepEqual(adminReadUI,{initial:true,read:true,cleared:true,denied:true,logout:true});pass('ADMIN minimal read-only UI and invalidation');
  const adminMode1UI=await page.evaluate(async()=>{
   const {createAdminMode1Menu}=await import('./atasst-admin-mode1-menu-candidate.mjs');
   const host=document.createElement('div');document.body.append(host);
   const make=(tag,t,c)=>{const el=document.createElement(tag);if(t!==undefined)el.textContent=t;if(c)el.className=c;return el;},button=(t,fn)=>{const b=make('button',t);b.onclick=fn;return b;};
   let ui,allow=true,fail=true,saves=[],live=true,seq=0;const original={day:'2026-12-10',revision:0,counts:[0,0,0,0,0,0]};
   const client={load:async()=>({...original}),save:async(v,counts,o)=>{saves.push({counts,id:o.operationId});if(fail)throw Error('UNKNOWN');return {...original,counts,revision:1,confirmed:true};}};
   const refresh=()=>{host.replaceChildren();ui.render(host);};ui=createAdminMode1Menu({client,session:()=>({same:()=>live}),make,button,refresh,confirmAction:()=>allow,operationId:()=>String(++seq)});refresh();
   const btn=x=>[...host.querySelectorAll('button')].find(b=>b.textContent===x);
   try{
    await btn('오늘 집회 서버 조회').onclick();const zero=host.textContent.includes('미수집')&&!btn('숫자 집계 저장').disabled;
    let input=host.querySelector('[aria-label="왼쪽 청중석"]');input.value='12';input.oninput();const dirty=ui.current().dirty&&host.textContent.includes('대면 12명');
    allow=false;await btn('숫자 집계 저장').onclick();const declined=saves.length===0;allow=true;
    await btn('숫자 집계 저장').onclick();const unknown=ui.current().dirty&&host.querySelector('[aria-label="왼쪽 청중석"]').disabled;
    fail=false;await btn('숫자 집계 저장').onclick();const replay=saves.length===2&&saves[0].id===saves[1].id&&!ui.current().dirty&&host.textContent.includes('재확인 완료');
    input=host.querySelector('[aria-label="줌 참석"]');input.value='2';input.oninput();ui.invalidate('연결 단절');refresh();const preserved=ui.current().dirty&&btn('숫자 집계 저장').disabled&&host.querySelector('[aria-label="줌 참석"]').value==='2';
    ui.clear();refresh();return {zero,dirty,declined,unknown,replay,preserved,cleared:!host.querySelector('input')};
   }finally{live=false;host.remove();}
  });assert.deepEqual(adminMode1UI,{zero:true,dirty:true,declined:true,unknown:true,replay:true,preserved:true,cleared:true});pass('ADMIN mode1 UI preserves dirty counts, zero and ambiguous retry identity');
  const namedUI=await page.evaluate(async()=>{
   const {createAdminNamedMenu}=await import('./atasst-admin-named-menu-candidate.mjs');const host=document.createElement('div');document.body.append(host);
   const make=(tag,t,c)=>{const el=document.createElement(tag);if(t!==undefined)el.textContent=t;if(c)el.className=c;return el;},button=(t,fn)=>{const b=make('button',t);b.onclick=fn;return b;};
   const people=[{person_id:'p1',display_name:'합성 남',gender:'남자'},{person_id:'p2',display_name:'합성 여',gender:'여자'}],seats=[{seat_id:'s1',kind:'center',label:'좌석 1',source_row:1,source_col:1,source_col_span:1}];
   const view={day:'2026-12-10',sourceSha:'a'.repeat(64),participants:people.map(p=>({personId:p.person_id,displayName:p.display_name})),items:[],counts:[0,0],guestCounts:null,countRevision:0,seatIds:['s1'],display:{people,seats}};
   let ui,live=true;const calls=[];let rows=[];
   const client={load:async()=>({...view,items:rows}),save:async(v,c,o)=>{calls.push(c);rows=[{personId:c.personId,status:c.status,revision:1}];return {confirmed:true};}};
   const refresh=()=>{host.replaceChildren();ui.render(host);};
   const btn=x=>[...host.querySelectorAll('button')].find(b=>b.textContent===x);
   try{
    ui=createAdminNamedMenu({mode:2,client,session:()=>({same:()=>live}),make,button,refresh,confirmAction:()=>true});refresh();
    await btn('오늘 집회 자료 조회').onclick();const genders=!!host.querySelector('[data-gender="남자"]')&&!!host.querySelector('[data-gender="여자"]');
    const absent=[...host.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')?.startsWith('합성 남 · 미참석 지정'));absent.click();
    const dirty=ui.current().dirty;await btn('참석 입력 저장').onclick();const saved=calls.length===1&&calls[0].status==='ABSENT'&&!ui.current().dirty;
    ui.invalidate('권한 변경');refresh();const cleared=!host.textContent.includes('합성 남');
    rows=[];ui=createAdminNamedMenu({mode:3,client,session:()=>({same:()=>live}),make,button,refresh,confirmAction:()=>true});refresh();await btn('오늘 집회 자료 조회').onclick();
    const geometry=!!host.querySelector('[data-seat-id="s1"]')&&host.querySelector('[data-seat-id="s1"]').style.gridRow==='1';
    return {genders,dirty,saved,cleared,geometry};
   }finally{live=false;host.remove();}
  });assert.deepEqual(namedUI,{genders:true,dirty:true,saved:true,cleared:true,geometry:true});pass('ADMIN existing mode2/3 renderer with minimal day display');
  const programOrderRoundtrip=await page.evaluate(async()=>{
   const a=AtSourceIntake105,{sortAppointmentRows,appointmentOrderPlan}=AtRealSource103,roles=['사회자','시작 기도','성경에 담긴 보물','영적 보물 찾기','성경 낭독','학생 과제 1 — 전도인','학생 과제 1 — 보조','학생 과제 2 — 전도인','프로그램 1','회중 성서 연구 사회','회중 성서 연구 낭독','마침 기도'];
   const day='2027-01-07',type='평일 집회',rows=roles.map((assignment_text,i)=>({date:day,meeting_type:type,person_id:'p1',assignment_text,source_row:i+2,source_column:1})).reverse();
   const book=a.exportAppointmentImport('program_weekday',rows),parsed=await a.readXlsx(await book.arrayBuffer(),'program_weekday');
   const excel=JSON.stringify(parsed.appointments.map(x=>x.assignment_text))===JSON.stringify(roles);
   const base={...a.blankInitialSource(),people:[{person_id:'p1',display_name:'합성 성원',gender:'남자',group_id:'g1',group_name:'합성 집단',source_group_history:{},source_attendee_type:''}],meeting_dates:[{date:day,meeting_type:type,weekday:'목요일',source_row:1}],seats:['left','center','right'].map((kind,i)=>({seat_id:'s'+i,kind,label:'S'+i,source_row:1,source_col:i+1,source_col_span:1})),appointments:rows};
   const raw=await a.envelope(base),data=await AtRealSource103.decode(raw),backup=await a.exportFullBackup({raw,sha256:raw.sha256,revision:1,data}),restored=await a.readXlsx(await backup.arrayBuffer());
   const fromBackup=await AtRealSource103.decode(restored.backup.raw),sameRaw=restored.backup.raw.payload_json===raw.payload_json&&restored.backup.raw.sha256===raw.sha256,display=JSON.stringify(sortAppointmentRows(fromBackup.appointments).map(x=>x.assignment_text))===JSON.stringify(roles);
   return {excel,sameRaw,display,unchanged:base.appointments[0].assignment_text==='마침 기도',unresolved:appointmentOrderPlan(rows).unresolved.length};
  });assert.deepEqual(programOrderRoundtrip,{excel:true,sameRaw:true,display:true,unchanged:true,unresolved:0});pass('program order Excel export/reimport and exact backup restored view');
  const soundMerge=await page.evaluate(async()=>{
   const a=AtSourceIntake105,raw=atTestOps.draftSource().source;
   const base=a.canonical({...raw,source_note:'sound',source_files:[],people:raw.people.map(p=>({...p,source_group_history:{},source_attendee_type:''})),vehicles:raw.vehicles.map(v=>({...v,source_date:'2026-12-01',plate_last4:'0123'})),appointments:raw.appointments.map((x,i)=>({...x,source_row:1,source_column:i+1})),meeting_dates:raw.meeting_dates.map(x=>({...x,weekday:'일요일',source_row:1}))});
   const roles=AtRealSource103.SOUND_ROLES,rows=a.partData(base,'sound').appointments,blob=await a.exportPart(base,'sound'),parsed=await a.readXlsx(await blob.arrayBuffer(),'sound');
   const result={scope:rows.length===6&&parsed.appointments.length===6&&a.partData(base,'program_weekend').appointments.length===1&&a.partData(base,'guides').appointments.length===2};
   const changed=rows.map((x,i)=>i===0?{...x,person_id:'p6'}:x),added=rows.map(x=>({...x,date:'2027-01-03'}));
   const input={part:'sound',appointments:[...changed,...added]};let prompts=0;
   const kept=await a.mergeAppointmentsByDate(base,input,'sound',()=>{prompts++;return false});
   result.keep=prompts===1&&kept.report.kept===1&&kept.report.added===1&&kept.data.appointments.some(x=>x.date===rows[0].date&&x.assignment_text==='PC'&&x.person_id===rows[0].person_id);
   const next=await a.mergeAppointmentsByDate(base,input,'sound',()=>true);
   result.replace=next.report.replaced===1&&next.report.added===1&&next.data.appointments.some(x=>x.date===rows[0].date&&x.assignment_text==='PC'&&x.person_id==='p6');
   result.isolated=['guides','program_weekend','program_weekday'].every(k=>JSON.stringify(a.partData(base,k))===JSON.stringify(a.partData(next.data,k)));
   const replay=await a.mergeAppointmentsByDate(next.data,input,'sound',()=>{throw Error('duplicate prompt')});result.replay=replay.report.unchanged===2;
   try{await a.mergeAppointmentsByDate(base,{part:'sound',appointments:[{...rows[0],assignment_text:'실내안내'}]},'sound',()=>true);}catch{result.wrongRole=true;}
   try{await a.mergeAppointmentsByDate(base,{part:'sound',appointments:[{...rows[0],assignment_text:'PC\n실내안내'}]},'sound',()=>true);}catch{result.mixedBlocked=true;}
   try{await a.readXlsx(await blob.arrayBuffer(),'guides');}catch{result.wrongFile=true;}
   result.roleLabels=roles.length===6&&AtRealSource103.soundRole('확성부 PC')==='PC'&&AtRealSource103.soundRole('청중마이크2')==='청중마이크 2'&&AtRealSource103.soundRole('PC 사용법')===null;
   const full=await a.exportFull(next.data);result.full=JSON.stringify(a.canonical(await a.readXlsx(await full.arrayBuffer())))===JSON.stringify(next.data);
   return result;
  });assert.deepEqual(soundMerge,{scope:true,keep:true,replace:true,isolated:true,replay:true,wrongRole:true,mixedBlocked:true,wrongFile:true,roleLabels:true,full:true});pass('sound date merge, role isolation, duplicates, wrong scopes and full backup');

  const deltaFiles=await page.evaluate(async()=>{
   const a=AtSourceIntake105,raw=atTestOps.draftSource().source;
   const base=a.canonical({...raw,source_note:'delta',source_files:[],people:raw.people.map(p=>({...p,source_group_history:{},source_attendee_type:''})),vehicles:raw.vehicles.map(v=>({...v,source_date:'2026-12-01',plate_last4:'0123'})),appointments:raw.appointments.map((x,i)=>({...x,source_row:1,source_column:i+1})),meeting_dates:raw.meeting_dates.map(x=>({...x,weekday:'일요일',source_row:1}))});
   let next=base;const results={};for(const [id,date,type,label] of [['program_weekday','2027-01-07','평일 집회','사회'],['program_weekend','2027-01-10','주말 집회','낭독'],['guides','2027-01-07','평일 집회','실내안내'],['sound','2027-01-07','평일 집회','청중마이크 2']]){
    const template=await a.readXlsx(await a.exportAppointmentImport(id).arrayBuffer(),id);
    const row={date,meeting_type:type,person_id:base.people[0].person_id,assignment_text:label,source_row:1,source_column:1};
    const file=await a.readXlsx(await a.exportAppointmentImport(id,[row]).arrayBuffer(),id);
    const merged=await a.mergeAppointmentsByDate(next,file,id,()=>{throw Error('unexpected prompt')});next=merged.data;
    results[id]=template.appointments.length===0&&file.import_schema==='atasst-appointment-import-v2'&&file.part_sha256===undefined&&merged.report.added===1;
   }results.preserved=next.appointments.length===base.appointments.length+4&&next.meeting_dates.length===base.meeting_dates.length+2;return results;
  });assert.deepEqual(deltaFiles,{program_weekday:true,program_weekend:true,guides:true,sound:true,preserved:true});pass('four actual new appointment XLSX files without backup digest and empty templates');

  const horizontal=await page.evaluate(async()=>{
   const a=AtSourceIntake105,raw=atTestOps.draftSource().source;
   const base=a.canonical({...raw,source_note:'horizontal',source_files:[],people:raw.people.map(p=>({...p,source_group_history:{},source_attendee_type:''})),vehicles:raw.vehicles.map(v=>({...v,source_date:'2026-12-01',plate_last4:'0123'})),appointments:raw.appointments.map((x,i)=>({...x,source_row:1,source_column:i+1})),meeting_dates:raw.meeting_dates.map(x=>({...x,weekday:'일요일',source_row:1}))});
   const result={};for(const id of ['guides','sound']){
    const template=await a.readXlsx(await (await a.exportHorizontalDuty(null,id)).arrayBuffer(),id),file=await a.readXlsx(await (await a.exportHorizontalDuty(base,id)).arrayBuffer(),id);
    const no=await a.mergeAppointmentsByDate(base,file,id,()=>{throw Error('identical horizontal data prompted')});
    result[id]=template.horizontal_rows.length===0&&file.horizontal_rows.length===1&&no.report.unchanged===1&&JSON.stringify(no.data)===JSON.stringify(base);
    const next=await a.mergeAppointmentsByDate(base,{...file,horizontal_rows:file.horizontal_rows.map(x=>({...x,date:'2027-01-10',meeting_type:'주말 집회'}))},id,()=>{throw Error('new date prompted')});
    result[id+'Added']=next.report.added===1&&next.data.appointments.length===base.appointments.length+a.partData(base,id).appointments.length;
    try{await a.mergeAppointmentsByDate({...base,unknown_extension:{x:1}},file,id,()=>true);}catch(e){result[id+'UnknownBlocked']=String(e.message).includes('추가 DB 필드');}
   }return result;
  });assert.deepEqual(horizontal,{guides:true,guidesAdded:true,guidesUnknownBlocked:true,sound:true,soundAdded:true,soundUnknownBlocked:true});pass('horizontal XLSX roundtrip, replay and unknown field guard');

  const finalDesign=await page.evaluate(async()=>{
   const a=AtSourceIntake105,{DUTIES,emptyTalkState}=await import('/public-talk-db-candidate.mjs'),{planCatalogImport,planUnifiedWeekend,publicTalkViews}=await import('/atasst-final-excel-candidate.mjs');
   const raw=atTestOps.draftSource().source,source=a.canonical({...raw,source_note:'final-design',source_files:[],people:raw.people.map(p=>({...p,source_group_history:{},source_attendee_type:''})),vehicles:raw.vehicles.map(v=>({...v,source_date:'2026-12-01',plate_last4:'0123'})),appointments:raw.appointments.map((x,i)=>({...x,source_row:1,source_column:i+1})),meeting_dates:raw.meeting_dates.map(x=>({...x,weekday:'일요일',source_row:1}))});
   const name=source.people[0].display_name,doc=await a.envelope(source),topics=Array.from({length:194},(_,i)=>({number:i+1,title:i>=162?'(사용하지 않음)':'Synthetic '+(i+1),active:i<162}));
   const sheet=(key)=>{const [n,,cols]=a.SPECS.find(x=>x[1]===key);return [n,[cols]];};
   const workbook=(id,rows)=>a.workbook([['안내',[['schema','atasst-excel-design-v2'],['part',id],['spec_version','1.0']]],...rows]);
   const read=async(id,rows)=>a.readXlsx(await workbook(id,rows).arrayBuffer(),id);
   const topicSheet=['공개 강연 제목',[['번호','공개 강연 제목','사용 여부',...Array.from({length:20},(_,i)=>'연설일 '+(i+1))],...topics.map(x=>[x.number,x.title,x.active?'사용':'미사용',...Array(20).fill('')])]];
   const roster=await read('roster',[sheet('people'),sheet('vehicles')]);
   const other=await read('other',[sheet('meeting_dates'),sheet('seats'),topicSheet,sheet('source_files')]);
   const weekday=await read('program_weekday',[['임명표',[['집회일','이름','임명 내용'],['2027-01-07',name,'사회자']]]]);
   const next=await a.mergeAppointmentsByDate(source,weekday,'program_weekday',()=>true);
   const opts={sourceState:{data:source,sha256:doc.sha256,revision:4},talkState:emptyTalkState(topics),talkRevision:0,activity:{schema:'spark-source-activity-v1',version:1,active_meeting_id:null,active_revision_id:null},operationId:'weekend',selectSpeaker:()=>({kind:'NEW',id:'s1',confirmNew:true}),decide:()=>true};
   const weekend=await read('program_weekend',[['주말 프로',[['집회일','이름','임명 내용'],['2027-01-10',name,'사회자']]],['공개 강연',[['연설일','회중명','연사 이름','강연 번호','강연 제목'],['2027-01-10','Synthetic Congregation','Synthetic Speaker','1','Synthetic 1']]]]);
   const planned=await planUnifiedWeekend({...opts,candidate:weekend}),views=publicTalkViews(JSON.parse(planned.raw.payload_json),planned.talkState);
   const results={roster:roster.people.length===0&&roster.vehicles.length===0,other:planCatalogImport(other,null,{confirmed:true}).topics.length===194,weekday:next.report.added===1,weekend:planned.sourceChanged&&planned.talkChanged&&planned.requiresAtomicCommit&&planned.activationAllowed===false,views:views.weekends.find(x=>x.date==='2027-01-10').publicTalk.speaker_name===views.publicTalks[0].speaker_name&&views.reports.topics[0].dates.length===1,history:planned.talkState.history.length===1&&opts.talkState.history.length===0};
   for(const id of ['guides','sound']){
    const parsed=await read(id,[['임명표',[['집회일','집회 종류',...DUTIES[id]],['2027-01-07','평일',...DUTIES[id].map(()=>name)]]]]);
    const x=await a.mergeAppointmentsByDate(source,parsed,id,()=>true);results[id]=x.report.added===1&&x.data.appointments.length===source.appointments.length+DUTIES[id].length;
   }
   try{await a.mergeAppointmentsByDate(source,weekend,'program_weekend',()=>true);}catch{results.partialBlocked=true;}
   try{await planUnifiedWeekend({...opts,candidate:weekend,activity:{...opts.activity,active_meeting_id:'busy'}});}catch{results.busyBlocked=true;}
   try{await planUnifiedWeekend({...opts,candidate:{...weekend,public_talk_rows:[{...weekend.public_talk_rows[0],topic_number:194}]}});}catch{results.inactiveBlocked=true;}
   try{planCatalogImport({...other,derived_talk_dates:other.derived_talk_dates.map((x,i)=>i?x:{number:1,dates:['2027-01-10']})},null,{confirmed:true});}catch{results.datesBlocked=true;}
   return results;
  });assert.deepEqual(finalDesign,{roster:true,other:true,weekday:true,weekend:true,views:true,history:true,guides:true,sound:true,partialBlocked:true,busyBlocked:true,inactiveBlocked:true,datesBlocked:true});pass('final v2 six workbook scopes, unified weekend plan and single-source public talk views');


  const realScheduleCompat=await page.evaluate(async()=>{
   const a=AtSourceIntake105,{titleMatches,emptyTalkState}=await import('/public-talk-db-candidate.mjs'),{isLegacyPublicTalkAssignment,expandProgramRows,planUnifiedWeekend}=await import('/atasst-final-excel-candidate.mjs');
   const raw=atTestOps.draftSource().source,source=a.canonical({...raw,source_note:'legacy compatibility',source_files:[],people:raw.people.map(p=>({...p,source_group_history:{},source_attendee_type:''})),vehicles:raw.vehicles.map(v=>({...v,source_date:'2026-12-01',plate_last4:'0123'})),appointments:raw.appointments.map((x,i)=>({...x,source_row:1,source_column:i+1})),meeting_dates:raw.meeting_dates.map(x=>({...x,weekday:'일요일',source_row:1}))});
   const date='2027-01-10',name=source.people[0].display_name,person_id=source.people[0].person_id;
   const legacy={date,meeting_type:'주말 집회',person_id,assignment_text:'공개 강연 연사(예시 회중) + 공개 강연 기도',source_row:1,source_column:1};
   source.meeting_dates.push({date,meeting_type:'주말 집회',weekday:'일요일',source_row:1});source.meeting_dates.sort((a,b)=>a.date.localeCompare(b.date));source.appointments.push(legacy);
   const doc=await a.envelope(source),topics=Array.from({length:194},(_,i)=>({number:i+1,title:i>=162?'(사용하지 않음)':i===0?'“Synthetic title”':'Synthetic '+(i+1),active:i<162}));
   const opts={sourceState:{data:source,sha256:doc.sha256,revision:1},talkState:emptyTalkState(topics),talkRevision:0,activity:{schema:'spark-source-activity-v1',version:0,active_meeting_id:null,active_revision_id:null},operationId:'legacy',decide:()=>true,selectSpeaker:()=>({kind:'NEW',id:'s1',confirmNew:true})};
   const candidate={part:'program_weekend',import_schema:'atasst-excel-design-v2',program_rows:[{date,name,assignment_text:'공개 강연 사회자'}],public_talk_rows:[]};
   const planned=await planUnifiedWeekend({...opts,candidate});
   const result={quotes:titleMatches('"Synthetic title"','“Synthetic title”')&&titleMatches('Synthetic title','“Synthetic title”')&&!titleMatches('Synthetic altered','“Synthetic title”'),legacy:isLegacyPublicTalkAssignment(legacy.assignment_text)&&!isLegacyPublicTalkAssignment('공개 강연 기도'),preserved:JSON.parse(planned.raw.payload_json).appointments.some(x=>x.assignment_text===legacy.assignment_text&&x.person_id===person_id)};
   try{expandProgramRows([{date,name,assignment_text:legacy.assignment_text}],'program_weekend',{people:source.people,meetingDates:source.meeting_dates})}catch{result.compoundBlocked=true}
   try{await planUnifiedWeekend({...opts,candidate:{...candidate,public_talk_rows:[{date,congregation:'Synthetic congregation',speaker_name:'Synthetic speaker',topic_number:1,title:'Synthetic title'}]}})}catch(e){result.migrationBlocked=String(e.message).includes('LEGACY_PUBLIC_TALK_REVIEW_REQUIRED')}
   return result;
  });assert.deepEqual(realScheduleCompat,{quotes:true,legacy:true,preserved:true,compoundBlocked:true,migrationBlocked:true});pass('real schedule compatibility: title typography and compound legacy talk preservation');

  const numberInput=await page.evaluate(async()=>{
   const a=AtSourceIntake105,{emptyTalkState}=await import('/public-talk-db-candidate.mjs'),{exportWeekendNumberTemplate,planUnifiedWeekend}=await import('/atasst-final-excel-candidate.mjs'),{renderPublicTalkCandidate,createPublicTalkReaderCandidate}=await import('/atasst-public-talk-ui-candidate.mjs'),{talkBatchCandidate}=await import('/atasst-spark-weekend-commit-candidate.mjs');
   const raw=atTestOps.draftSource().source,source=a.canonical({...raw,source_note:'number only',source_files:[],people:raw.people.map(p=>({...p,source_group_history:{},source_attendee_type:''})),vehicles:raw.vehicles.map(v=>({...v,source_date:'2026-12-01',plate_last4:'0123'})),appointments:raw.appointments.map((x,i)=>({...x,source_row:1,source_column:i+1})),meeting_dates:raw.meeting_dates.map(x=>({...x,weekday:'일요일',source_row:1}))});
   const topics=Array.from({length:194},(_,i)=>({number:i+1,title:i>=162?'(사용하지 않음)':'Synthetic title '+(i+1),active:i<162})),doc=await a.envelope(source),talkState=emptyTalkState(topics),date='2027-01-10';
   const parsed=await a.readXlsx(await exportWeekendNumberTemplate(a.workbook).arrayBuffer(),'program_weekend');
   const workbook=(legacy,number,title)=>a.workbook([['안내',[['schema','atasst-excel-design-v2'],['part','program_weekend'],['spec_version','1.0']]],['주말 프로',[['집회일','이름','임명 내용'],[date,source.people[0].display_name,'사회자']]],['공개 강연',[['연설일','회중명','연사 이름','강연 번호',...(legacy?['강연 제목']:[])],[date,'Synthetic congregation','Synthetic speaker',number,...(legacy?[title]:[])]]]]);
   const candidate=await a.readXlsx(await workbook(false,'5').arrayBuffer(),'program_weekend'),old=await a.readXlsx(await workbook(true,'5','wrong legacy title').arrayBuffer(),'program_weekend');
   const opts={sourceState:{data:source,sha256:doc.sha256,revision:1},talkState,talkRevision:0,activity:{schema:'spark-source-activity-v1',version:0,active_meeting_id:null,active_revision_id:null},operationId:'number',decide:()=>true,selectSpeaker:()=>({kind:'NEW',id:'s1',confirmNew:true})};
   const planned=await planUnifiedWeekend({...opts,candidate}),legacy=await planUnifiedWeekend({...opts,candidate:old}),data=JSON.parse(planned.raw.payload_json);
   const res={blank:parsed.public_talk_rows.length===0,number:candidate.public_talk_rows[0].topic_number===5&&!('title' in candidate.public_talk_rows[0]),legacy:legacy.talkState.assignments[0].title==='Synthetic title 5'&&legacy.warnings.length===1,canonical:planned.talkState.assignments[0].title==='Synthetic title 5',inactive:false,missing:false};
   try{await planUnifiedWeekend({...opts,candidate:await a.readXlsx(await workbook(false,'194').arrayBuffer(),'program_weekend')})}catch{res.inactive=true}
   try{await a.readXlsx(await workbook(false,'').arrayBuffer(),'program_weekend')}catch{res.missing=true}
   const make=(tag,text,cls)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;if(cls)el.className=cls;return el};
   const parent=make('div');document.body.append(parent);const ap=renderPublicTalkCandidate(parent,{source:data,talk:planned.talkState,month:'2027-01',make});
   const heading='제5번. Synthetic title 5';
   res.weekend=ap.textContent.includes(heading)&&ap.textContent.includes('Synthetic speaker')&&ap.textContent.includes('Synthetic congregation');
   [...ap.querySelectorAll('button')].find(x=>x.textContent==='공개 강연').click();res.talk=ap.textContent.includes(heading)&&ap.querySelectorAll('[data-talk-date]').length===1;
   const st=renderPublicTalkCandidate(parent,{source:data,talk:planned.talkState,section:'statistics',month:'2027-01',make});
   res.topics=st.textContent.includes(heading)&&st.textContent.includes('실시 0회 / 예정 1회');
   [...st.querySelectorAll('button')].find(x=>x.textContent==='외부 연사 통계').click();res.speakers=st.textContent.includes(heading)&&st.textContent.includes('방문 0회 / 예정 1회');
   parent.remove();
   const tr=await talkBatchCandidate(planned.talkState),sp={data,raw:planned.raw,sha256:planned.raw.sha256,revision:2},ptr={schema:'atasst-public-talk-pointer-v1',sha256:tr.sha256,revision:1,catalog_sha256:tr.catalog_sha256,source_sha256:sp.sha256,source_revision:2};
   let drift=false,active=true;const docs={'publicTalkState/current':ptr,['publicTalkVersionBatches/'+tr.sha256]:tr,'publicTalkCatalogAnchor/current':{schema:'atasst-public-talk-catalog-anchor-v1',sha256:tr.catalog_sha256}};
   const sdk={doc:(_,...path)=>path.join('/'),getDocFromServer:async key=>({metadata:{fromCache:false,hasPendingWrites:false},exists:()=>!!docs[key],data:()=>docs[key]})};
   const reader=createPublicTalkReaderCandidate({db:{},sdk,getUid:()=> 'master',sessionValid:()=>active,readSource:async()=>drift?{...sp,revision:3}:sp,enabled:true});
   res.reader=(await reader.load()).talk.assignments[0].title==='Synthetic title 5';
   drift=true;try{await reader.load()}catch{res.drift=true}drift=false;active=false;try{await reader.load()}catch{res.logout=true}
   return res;
  });assert.deepEqual(numberInput,{blank:true,number:true,legacy:true,canonical:true,inactive:true,missing:true,weekend:true,talk:true,topics:true,speakers:true,reader:true,drift:true,logout:true});pass('number-only weekend XLSX, legacy title ignored, canonical title in all four actual DOM views and verified read guard');

  const unifiedWorkflow=await page.evaluate(async()=>{
   const a=AtSourceIntake105,{emptyTalkState}=await import('/public-talk-db-candidate.mjs'),{talkBatchCandidate}=await import('/atasst-spark-weekend-commit-candidate.mjs'),{createUnifiedReferenceWorkflow}=await import('/atasst-unified-reference-workflow-candidate.mjs');
   const raw=atTestOps.draftSource().source,source=a.canonical({...raw,source_note:'workflow',source_files:[],people:raw.people.map(p=>({...p,source_group_history:{},source_attendee_type:''})),vehicles:raw.vehicles.map(v=>({...v,source_date:'2026-12-01',plate_last4:'0123'})),appointments:raw.appointments.map((x,i)=>({...x,source_row:1,source_column:i+1})),meeting_dates:raw.meeting_dates.map(x=>({...x,weekday:'일요일',source_row:1}))});
   const sourceRaw=await a.envelope(source),topics=Array.from({length:194},(_,i)=>({number:i+1,title:i>=162?'(사용하지 않음)':'Synthetic title '+(i+1),active:i<162}));
   let talk=emptyTalkState(topics),sourceState={data:source,raw:sourceRaw,sha256:sourceRaw.sha256,revision:1},talkRevision=0,talkSha=(await talkBatchCandidate(talk)).sha256,calls=0,seq=0,logged=true,active=false;
   const activity=()=>({schema:'spark-source-activity-v1',version:0,active_meeting_id:active?'busy':null,active_revision_id:active?'rev-1':null});
   const workflow=createUnifiedReferenceWorkflow({reader:{load:async()=>({sourceState,talk,talkRevision,talkSha})},writer:{commit:async plan=>{
    calls++;if(plan.raw.sha256!==sourceState.sha256)sourceState={data:JSON.parse(plan.raw.payload_json),raw:plan.raw,sha256:plan.raw.sha256,revision:sourceState.revision+1};
    talk=plan.talkState;talkSha=(await talkBatchCandidate(talk)).sha256;talkRevision++;return {sourceSha:sourceState.sha256,sourceRevision:sourceState.revision,talkSha,talkRevision};
   }},readActivity:async()=>activity(),session:()=>({uid:'master',same:()=>logged}),canWrite:()=>logged,operationId:()=> 'op-'+(++seq),enabled:true});
   const file=a.workbook([['안내',[['schema','atasst-excel-design-v2'],['part','program_weekend'],['spec_version','1.0']]],['주말 프로',[['집회일','이름','임명 내용'],['2027-01-10',source.people[0].display_name,'사회자']]],['공개 강연',[['연설일','회중명','연사 이름','강연 번호'],['2027-01-10','Synthetic congregation','Synthetic speaker','5']]]]);
   const candidate=await a.readXlsx(await file.arrayBuffer(),'program_weekend'),opts={decide:()=>true,selectSpeaker:()=>({kind:'NEW',id:'speaker',confirmNew:true})},res={};
   let preview=await workflow.previewWeekend(candidate,opts);res.preview=calls===0&&preview.dates[0].title==='Synthetic title 5';
   try{await workflow.commitWeekend(preview.token,{confirmed:false})}catch{res.confirmBlocked=calls===0;}
   workflow.clear();try{await workflow.commitWeekend(preview.token,{confirmed:true})}catch{res.cancelBlocked=calls===0;}
   preview=await workflow.previewWeekend(candidate,opts);await workflow.commitWeekend(preview.token,{confirmed:true});res.saved=calls===1&&talk.assignments.length===1&&sourceState.revision===2;
   const prior=talkSha,base=sourceState,next=await a.envelope({...sourceState.data,source_note:'unrelated edit'});await workflow.saveReference(next,base);res.rebound=calls===2&&talkSha===prior&&sourceState.revision===3;
   const bundle=await workflow.backup(),decoded=await a.readXlsx(await bundle.blob.arrayBuffer());res.backup=decoded.verified&&decoded.talk.assignments[0].topic_number===5;
   active=true;try{await workflow.previewWeekend(candidate,opts)}catch{res.busyBlocked=calls===2;}active=false;
   preview=await workflow.previewWeekend(candidate,opts);logged=false;try{await workflow.commitWeekend(preview.token,{confirmed:true})}catch{res.logoutBlocked=calls===2;}
   return res;
  });assert.deepEqual(unifiedWorkflow,{preview:true,confirmBlocked:true,cancelBlocked:true,saved:true,rebound:true,backup:true,busyBlocked:true,logoutBlocked:true});pass('unified reference workflow preview/confirmation/cancel/atomic adapter/readback/backup guards');
  const referenceBackup=await page.evaluate(async()=>{
   const a=AtSourceIntake105,{emptyTalkState,planTalkChange}=await import('/public-talk-db-candidate.mjs'),{createReferenceBackup,planIsolatedReferenceRecovery}=await import('/atasst-reference-backup-candidate.mjs');
   const raw=atTestOps.draftSource().source,source=a.canonical({...raw,source_note:'reference archive',source_files:[],people:raw.people.map(p=>({...p,source_group_history:{},source_attendee_type:''})),vehicles:raw.vehicles.map(v=>({...v,source_date:'2026-12-01',plate_last4:'0123'})),appointments:raw.appointments.map((x,i)=>({...x,source_row:1,source_column:i+1})),meeting_dates:raw.meeting_dates.map(x=>({...x,weekday:'일요일',source_row:1}))});
   const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,'0')).join('');
   const payload_json=JSON.stringify({...source,futureField:{kept:true}},null,1),sha256=await hash(payload_json),data=JSON.parse(payload_json);
   const topics=Array.from({length:194},(_,i)=>({number:i+1,title:i>=162?'(사용하지 않음)':'Synthetic '+(i+1),active:i<162}));
   const talkRow={date:'2027-01-10',topic_number:1,speaker_name:'Synthetic Speaker',congregation:'Synthetic Congregation'};
   let talk=planTalkChange(emptyTalkState(topics),talkRow,{meetingDates:[{date:talkRow.date,meeting_type:'WEEKEND'}],operationId:'a1',speakerSelection:{kind:'NEW',id:'e1',confirmNew:true}}).state;
   talk=planTalkChange(talk,{...talkRow,topic_number:2,status:'HELD'},{meetingDates:[{date:talkRow.date,meeting_type:'WEEKEND'}],expectedRevision:1,operationId:'a2',confirmed:true,speakerSelection:{kind:'EXISTING',id:'e1'}}).state;
   const state={sourceState:{raw:{schema:source.schema,sha256,payload_json},revision:5,sha256,data},talkState:talk,talkRevision:2,readback:{sourceRevision:5,sourceSha:sha256,talkRevision:2,talkSha:await hash(JSON.stringify(talk))}};
   let captured;const blob=await createReferenceBackup({...state,workbook:tabs=>{captured=tabs;return a.workbook(tabs)}});
   const parsed=await a.readXlsx(await blob.arrayBuffer()),plan=await planIsolatedReferenceRecovery(parsed,{projectId:'demo-atasst-archive',inventory:[],confirmed:true});
   const res={raw:parsed.sourceRaw.payload_json===payload_json&&parsed.source.futureField.kept===true,talk:JSON.stringify(parsed.talk)===JSON.stringify(talk)&&plan.counts.talkHistory===2&&plan.counts.topics===194,scope:plan.officialAttendanceIncluded===false&&plan.activationAllowed===false};
   const tamper=JSON.parse(JSON.stringify(captured));tamper.find(x=>x[0]==='공개 강연 임명')[1][1][2]='edited';
   try{await a.readXlsx(await a.workbook(tamper).arrayBuffer())}catch{res.visibleBlocked=true;}
   try{await createReferenceBackup({...state,readback:{...state.readback,talkRevision:3}})}catch{res.driftBlocked=true;}
   try{await planIsolatedReferenceRecovery(parsed,{projectId:'production-project',inventory:[],confirmed:true})}catch{res.liveBlocked=true;}
   try{await planIsolatedReferenceRecovery(parsed,{projectId:'demo-atasst-archive',inventory:['existing'],confirmed:true})}catch{res.nonemptyBlocked=true;}
   try{await planIsolatedReferenceRecovery({...parsed,talk:{...parsed.talk,history:[]}}, {projectId:'demo-atasst-archive',inventory:[],confirmed:true})}catch{res.editedBlocked=true;}
   return res;
  });assert.deepEqual(referenceBackup,{raw:true,talk:true,scope:true,visibleBlocked:true,driftBlocked:true,liveBlocked:true,nonemptyBlocked:true,editedBlocked:true});pass('expanded reference XLSX exact source, public talk history, integrity and isolated recovery guards');
  const fullBackup=await page.evaluate(async()=>{
   const a=AtSourceIntake105,raw=atTestOps.draftSource().source;
   const source=a.canonical({...raw,source_note:'한글 & <보존>',source_files:[],people:raw.people.map(p=>({...p,source_group_history:{},source_attendee_type:''})),vehicles:raw.vehicles.map(v=>({...v,source_date:'2026-12-01',plate_last4:'0123'})),appointments:raw.appointments.map((x,i)=>({...x,source_row:1,source_column:i+1})),meeting_dates:raw.meeting_dates.map(x=>({...x,weekday:'일요일',source_row:1}))});
   const payload_json=JSON.stringify({...source,unknown_future_field:'미래 필드 🧪'},null,1),sha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(payload_json))),b=>b.toString(16).padStart(2,'0')).join('');
   const server={revision:2,sha256,data:JSON.parse(payload_json),raw:{schema:source.schema,sha256,payload_json}};
   const blob=await a.exportFullBackup(server),candidate=await a.readXlsx(await blob.arrayBuffer()),plan=await a.prepareFullRestore(candidate,server),result={};
   result.exact=plan.raw.payload_json===payload_json&&plan.raw.sha256===sha256&&candidate.backup.revision===2&&plan.unchanged;
   result.future=JSON.parse(plan.raw.payload_json).unknown_future_field==='미래 필드 🧪';
   const modified={...candidate,appointments:candidate.appointments.map((x,i)=>i===0?{...x,assignment_text:'변조'}:x)};
   try{await a.prepareFullRestore(modified,server);}catch{result.editBlocked=true;}
   try{await a.prepareFullRestore({...candidate,backup:{...candidate.backup,raw:{...candidate.backup.raw,payload_json:payload_json+' '}}},server);}catch{result.hashBlocked=true;}
   try{await a.prepareFullRestore(candidate,{...server,data:{...server.data,people:[...server.data.people,{person_id:'new-person'}]}});}catch{result.missingIdBlocked=true;}
   try{await a.prepareFullRestore(await a.readXlsx(await (await a.exportFull(source)).arrayBuffer()),server);}catch{result.legacyBlocked=true;}
   return result;
  });assert.deepEqual(fullBackup,{exact:true,future:true,editBlocked:true,hashBlocked:true,missingIdBlocked:true,legacyBlocked:true});pass('exact full source backup, unknown fields, digest and restore identity guard');
  // Actual latest roster/seat component + runtime, isolated fake network store; Emulator separately exercises real SDK and Rules.
  const integration=await page.evaluate(async()=>{
   const {createAttendanceRuntime}=await import('/attendance-runtime.mjs');
   const {bindingFromSource}=await import('/attendance-mode-store.mjs');
   const source=()=>atTestOps.draftSource(),raw=source(),binding=bindingFromSource(raw.source,raw.sourceSha),values=new Map(),pending=new Set([2]),day={date:'2026-12-06',state:'ONE',types:['WEEKEND']};let seq=0,active=true,counts=[0,0,0,0,0,0];
   function record(n){if(!values.has(n))values.set(n,{mode:n,values:new Map(),revisions:new Map(),counts:Array(n===1?6:2).fill(0),countRevision:0});return values.get(n);}
   const store={resolveToday:async()=>({meetingId:'m',revisionId:'r'}),connect:async()=>({binding}),load:async(c,n)=>{const x=record(n);return {...x,values:new Map(x.values),revisions:new Map(x.revisions),counts:[...x.counts]};},save:async(c,n,x)=>{const r=record(n);if(x.personId){if(x.value==null)r.values.delete(x.personId);else r.values.set(x.personId,x.value);r.revisions.set(x.personId,x.expectedRevision+1);}else{r.counts=[...x.counts];r.countRevision++;}return x.expectedRevision+1;}};
   let chunks=0;store.saveMode2Chunk=async(c,changes)=>{chunks++;for(const x of changes)await store.save(c,2,x);return changes.length;};
   const rt=createAttendanceRuntime({store,source,today:()=>day,capture:n=>n===1?{mode:1,counts:[...counts]}:atTestOps.captureDraft(n),restore:(n,b)=>{if(n===1)counts=[...b.counts];else atTestOps.restoreDraft(n,b);},isPending:n=>pending.has(n),clearPending:n=>pending.delete(n),authorized:()=>active,operationId:()=> 'browser-'+(++seq)});
   const result={};try{await rt.connect(2);}catch(e){result.pending=e.message==='LOCAL_INPUT_REQUIRES_CONFIRMATION';}
   atTestRender(2);await rt.connect(2,{discard:true});const row=document.querySelector('.real-mode2-person'),face=row.querySelector('[data-status="IN_PERSON"]');face.click();result.mode2Dirty=rt.dirty();
   try{await rt.connect(3);}catch(e){result.blocked=e.message==='UNSAVED_CONNECTED_INPUT';}
   await rt.save(2);result.mode2Saved=record(2).values.size===1&&document.querySelector('.real-mode2-person [data-status="IN_PERSON"]').getAttribute('aria-pressed')==='true';
   atTestRender(3);await rt.connect(3);document.querySelector('[data-seat-id="s0"]').click();document.querySelector('.real-inline-picker .real-name').click();await rt.save(3);result.mode3Saved=record(3).values.size===1;
   atTestRender(2);await rt.connect(2);result.mode2Restored=document.querySelector('.real-mode2-person [data-status="IN_PERSON"]').getAttribute('aria-pressed')==='true';
   await rt.connect(1);counts[0]=7;await rt.save(1);result.mode1Saved=record(1).counts[0]===7;
   day.date='2026-12-07';try{await rt.save(1);}catch(e){result.dayBlocked=e.message==='MEETING_DAY_CHANGED';}result.chunkPath=chunks===1;rt.clear();return result;
  });assert.deepEqual(integration,{pending:true,mode2Dirty:true,blocked:true,mode2Saved:true,mode3Saved:true,mode2Restored:true,mode1Saved:true,dayBlocked:true,chunkPath:true});pass('latest actual mode UI runtime integration and independent save/restore (isolated store)');
  await page.evaluate(()=>{
   const panel=document.querySelector('#panel'),make=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;},button=(text,fn)=>{const b=make('button',text);b.type='button';b.onclick=fn;return b;};
   const data={schema:'atasst-private-source-v1',people:[{person_id:'p1',display_name:'시험',gender:'남자',group_id:'g1',group_name:'G1',source_group_history:{},source_attendee_type:''}],vehicles:[],meeting_dates:[],appointments:[],seats:[],source_files:[]};
   let menu;const refresh=()=>{panel.replaceChildren();menu.render(panel);};
   const intake=AtSourceIntake105.create({make,button,authorized:()=>true,refresh,readState:async()=>({revision:2,sha256:'a'.repeat(64),data}),save:async()=>{throw Error('MUST_NOT_WRITE');},afterSave:()=>{}});
   let rev=2,currentSha='a'.repeat(64),oldSha='b'.repeat(64);
   const versionManager={versions:async()=>[currentSha,oldSha].map((sha256,i)=>({sha256,current:i===0})),restore:async req=>{
    if(req.expectedSha!==currentSha||req.expectedRevision!==rev||req.sha256!==oldSha||!req.reason)throw Error('STALE');
    [currentSha,oldSha]=[oldSha,currentSha];return {sha256:currentSha,revision:++rev};
   }};
   menu=AtSettings.create({make,button,authorized:()=>true,refresh,intake,versionManager,readState:async()=>({revision:rev,sha256:currentSha,data}),checkRole:async()=> 'MASTER_ADMIN · ACTIVE · PASS'});
   refresh();
  });
  assert.equal(await page.locator('[data-settings-section]').count(),10);pass('settings ten section menu including diagnostics');
  await page.locator('[data-settings-section="people"]').tap();await page.getByText('서버 원본 확인',{exact:false}).first().waitFor();assert.equal(await page.locator('.at-import input[type=file]').count(),0);assert.equal(await page.locator('.at-import-scroll input').first().inputValue(),'p1');pass('settings scoped existing data edit');
  await page.getByRole('button',{name:'‹ 설정 목록'}).tap();await page.locator('[data-settings-section="excel"]').tap();assert.equal(await page.locator('.at-split-excel').count(),6);pass('six separate Excel backup/import controls');assert.equal(await page.getByRole('button',{name:'신규 입력 양식',exact:true}).count(),4);pass('four independent appointment import templates');assert.equal(await page.getByRole('button',{name:'전체자료 백업하기',exact:true}).count(),1);assert.equal(await page.getByLabel('전체자료 복원하기',{exact:true}).count(),1);assert.equal(await page.getByRole('button',{name:'최초 등록 Excel 양식 다운로드',exact:true}).count(),1);assert.equal(await page.getByLabel('최초 등록 Excel 불러오기',{exact:true}).count(),1);assert.equal(await page.locator('[data-initial-part]').count(),6);pass('separate full source backup and restore controls');
  await page.locator('[data-official-input-desk]').waitFor();
  assert.equal(await page.locator('[data-official-input-scope]').count(),8);
  const deskResult=await page.evaluate(async()=>{
   const a=AtSourceIntake105,{officialInputRegistry,exportOfficialInputTemplate}=await import('./atasst-official-input-candidate.mjs');
   const scopes=officialInputRegistry(a);let empty=0;
   const select=async(id,blob)=>{const f=document.querySelector('[data-official-input-scope="'+id+'"] input'),dt=new DataTransfer();dt.items.add(new File([blob],'standard.xlsx'));f.files=dt.files;await f.onchange();return document.querySelector('[data-official-input-result="'+id+'"]').dataset.state;};
   for(const scope of scopes)if(await select(scope.id,exportOfficialInputTemplate(scope.id,a))==='EMPTY_TEMPLATE')empty++;
   const wrong=await select('membership',exportOfficialInputTemplate('talk',a));
   return {empty,wrong};
  });assert.deepEqual(deskResult,{empty:8,wrong:'BLOCKED'});pass('ordinary settings eight official templates local inspection, wrong scope denied, no registration writer');
  await page.getByText('고급 · 최초 전체 자료 등록',{exact:true}).tap();await page.getByRole('button',{name:'신규 전체 자료 작성'}).tap();await page.getByText('신규 전체 작성은 차단됩니다.',{exact:false}).waitFor();assert.equal(await page.locator('.at-import-scroll input').first().inputValue(),'p1');pass('settings existing source cannot start blank full replacement');
  await page.getByRole('button',{name:'‹ 설정 목록'}).tap();await page.locator('[data-settings-section="versions"]').tap();await page.getByText('현재 버전: 2',{exact:true}).waitFor();pass('settings current version server read');
  assert(await page.locator('.at-version-restore').evaluate(e=>e.scrollWidth<=e.clientWidth&&e.getBoundingClientRect().right<=innerWidth));
  await page.getByRole('button',{name:'선택한 버전 복원'}).tap();await page.getByText('복원 사유를 입력하세요.').waitFor();
  await page.getByLabel('원본 복원 사유').fill('합성 원본 시험');page.once('dialog',dialog=>dialog.accept());
  await page.getByRole('button',{name:'선택한 버전 복원'}).tap();await page.getByText('현재 버전: 3',{exact:true}).waitFor();
  pass('version selection, reason, confirmation and verified revision refresh (injected candidate)');
  await page.getByRole('button',{name:'‹ 설정 목록'}).tap();await page.locator('[data-settings-section="permissions"]').tap();await page.getByRole('button',{name:'현재 권한 서버 재확인'}).tap();await page.getByText('MASTER_ADMIN · ACTIVE · PASS',{exact:true}).waitFor();pass('settings role read only');
  assert.equal(await page.getByText('ADMIN 관리 서버 연결 전 · 계정 변경 비활성화',{exact:true}).count(),1);pass('unconnected administrator write UI disabled');
  await page.getByRole('button',{name:'‹ 설정 목록'}).tap();await page.locator('[data-settings-section="diagnostics"]').tap();await page.getByRole('button',{name:'시스템 상태 점검 시작'}).tap();await page.getByText('점검 완료 · 표시된 범위만 확인',{exact:true}).waitFor();assert((await page.locator('[data-diagnostic="source"]').innerText()).includes('미점검'));assert.equal(await page.locator('[data-diagnostic="attendance"]').count(),1);pass('diagnostic UI reports invalid source and unconnected sample without write');
  const diag=await page.evaluate(async()=>{const a=AtSourceIntake105,raw=atTestOps.draftSource().source,source=a.canonical({...raw,source_note:'diagnostic',source_files:[],people:raw.people.map(p=>({...p,source_group_history:{},source_attendee_type:''})),vehicles:raw.vehicles.map(v=>({...v,source_date:'2026-12-01',plate_last4:'0123'})),appointments:raw.appointments.map((x,i)=>({...x,source_row:1,source_column:i+1})),meeting_dates:raw.meeting_dates.map(x=>({...x,weekday:'일요일',source_row:1}))}),doc=await a.envelope(source),args={checkRole:async()=>true,readState:async()=>({revision:2,sha256:doc.sha256,data:source,raw:doc}),inspectAttendance:async()=>'SAMPLE'},ok=await AtSettings.diagnose(args),bad=await AtSettings.diagnose({...args,readState:async()=>({revision:2,sha256:'0'.repeat(64),data:source,raw:doc})});let reads=0;const blocked=await AtSettings.diagnose({...args,checkRole:async()=>{throw Error('private failure');},readState:async()=>{reads++;}});const empty=await AtSettings.diagnose({...args,readState:async()=>({revision:0,sha256:null,data:null,raw:null}),inspectAttendance:async()=>'EMPTY'});return {ok:ok.every(x=>x.state==='PASS'),private:!JSON.stringify(ok).includes(source.people[0].display_name)&&!JSON.stringify(ok).includes(doc.sha256),bad:bad.some(x=>x.key==='connection'&&x.state==='BLOCKED'),blocked:blocked.length===1&&blocked[0].state==='BLOCKED'&&reads===0,empty:empty.some(x=>x.key==='source'&&x.state==='EMPTY')};});assert.deepEqual(diag,{ok:true,private:true,bad:true,blocked:true,empty:true});pass('diagnostics bounded verified source, backup generation, empty and blocked cases');
    await page.getByRole('button',{name:'‹ 설정 목록'}).tap();await page.locator('[data-settings-section="haptic"]').tap();assert.equal(await page.locator('[data-haptic]').count(),9);pass('settings haptic section accessible');

  const adminTest=await page.evaluate(async()=>{
   const make=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;},button=(text,fn)=>{const b=make('button',text);b.onclick=fn;return b;};
   const host=make('div');document.body.append(host);let menu,changes=[],state='ACTIVE',version=0;const refresh=()=>{host.replaceChildren();menu.render(host);};
   const manager={inspect:async({targetUid})=>({uid:targetUid,role:'ADMIN',account_status:state,person_active:true,version}),change:async x=>{changes.push(x);state=x.nextStatus;version++;return {account_status:state,version};}};
   menu=AtSettings.create({make,button,authorized:()=>true,refresh,intake:{isBusy:()=>false},readState:async()=>({}),checkRole:async()=>'',adminManager:manager});refresh();
   host.querySelector('[data-settings-section="permissions"]').click();const uid=host.querySelector('[aria-label="기존 ADMIN UID"]');uid.value='synthetic-admin';const find=label=>[...host.querySelectorAll('button')].find(x=>x.textContent===label);find('관리자 상태 조회').click();await Promise.resolve();await Promise.resolve();find('관리자 권한 정지').click();await Promise.resolve();const reasonGuard=changes.length===0;host.querySelector('[aria-label="관리자 변경 사유"]').value='test reason';const previous=window.confirm;window.confirm=()=>false;find('관리자 권한 정지').click();await Promise.resolve();const cancelGuard=changes.length===0;window.confirm=()=>true;find('관리자 권한 정지').click();await Promise.resolve();await Promise.resolve();window.confirm=previous;const result={reasonGuard,cancelGuard,changes:changes.length,status:state,expectedVersion:changes[0]?.expectedVersion,operationId:!!changes[0]?.operationId};menu.clear();host.remove();return result;
  });assert.deepEqual(adminTest,{reasonGuard:true,cancelGuard:true,changes:1,status:'SUSPENDED',expectedVersion:0,operationId:true});pass('isolated administrator screen reason, confirm and version guards');
  for(const [kind,p] of Object.entries({select:[25],plus:[40],minus:[40,60,40],success:[50],zoom:[45,65,45],absent:[130],saved:[80],warning:[150,80,150],failure:[150,80,150,80,150]})){
   await expectPulse(page,()=>page.locator('[data-haptic="'+kind+'"]').tap(),[p],'settings haptic '+kind);
   assert((await page.locator('#at-haptic-result').innerText()).includes('진동 요청 수락'));
  }
  await page.evaluate(()=>Object.defineProperty(navigator,'vibrate',{configurable:true,value:()=>false}));await page.locator('[data-haptic="select"]').tap();assert((await page.locator('#at-haptic-result').innerText()).includes('요청 거부'));pass('settings vibration rejection');
  await page.evaluate(()=>Object.defineProperty(navigator,'vibrate',{configurable:true,value:undefined}));await page.locator('[data-haptic="select"]').tap();assert((await page.locator('#at-haptic-result').innerText()).includes('미지원'));pass('settings unsupported vibration');
  await context.close();
 }
 for(const file of ['index.html','integrated-demo-099.html']){
  const context=await browser.newContext({viewport:{width:390,height:844}});await spy(context);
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
  if(file==='index.html'){
   const minus=cards.first().locator('[data-step="-1"]');
   await expectPulse(page,()=>minus.click(),[[40,60,40]],'haptic mode1 minus');
   await expectPulse(page,()=>minus.click(),[[150,80,150]],'haptic mode1 zero-limit warning');
   await expectPulse(page,()=>plus.click(),[[40]],'haptic mode1 plus');assert((await page.locator('#at-save-status').innerText()).includes('미저장 입력'));pass('mode1 unsaved status visible');
   await expectPulse(page,()=>page.getByRole('button',{name:'숫자 초기화',exact:true}).click(),[[150,80,150]],'haptic mode1 reset warning');
   await page.evaluate(()=>Object.defineProperty(navigator,'vibrate',{configurable:true,value:undefined}));
   await plus.click();assert.equal(await cards.first().locator('input').inputValue(),'1');pass('mode1 input works without vibration API');
  }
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
