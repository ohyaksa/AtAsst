import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertFails} from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import {bindingFromSource,createObservationStore,planChanges} from '../../attendance-mode-store.mjs';
import {createDraftUIBridge} from '../../attendance-ui-bridge.mjs';
import {createAttendanceRuntime} from '../../attendance-runtime.mjs';
const project='demo-atasst-draft-010',m='mode-meeting',r='mode-rev',mp='attendanceMeetings/'+m,rp=mp+'/attendanceRevisions/'+r;
const source={people:Array.from({length:150},(_,i)=>({person_id:'p'+i})),seats:[{seat_id:'a'},{seat_id:'b'},{seat_id:'c'}]},sourceSha='a'.repeat(64),binding=bindingFromSource(source,sourceSha);
let env,store,c;
const db=uid=>env.authenticatedContext(uid,{firebase:{sign_in_provider:'google.com'}}).firestore();
const makeStore=(uid)=>createObservationStore({db:db(uid),sdk,getUid:()=>uid,sessionValid:x=>x===uid});
before(async()=>{
 if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.ATASST_DRAFT_CONFIRM!==project)throw Error('DEMO_ONLY');
 env=await initializeTestEnvironment({projectId:project,firestore:{host:'127.0.0.1',port:8080,rules:readFileSync(new URL('./firestore.integration.rules',import.meta.url),'utf8')}});
 await env.withSecurityRulesDisabled(async ctx=>{const d=ctx.firestore(),b=sdk.writeBatch(d);for(const uid of ['mode-master','mode-other','mode-admin']){b.set(sdk.doc(d,'userAccounts',uid),{role:uid==='mode-admin'?'ADMIN':'MASTER_ADMIN',account_status:'ACTIVE',person_id:'id-'+uid});b.set(sdk.doc(d,'people','id-'+uid),{is_active:true,user_account_uid:uid});}b.set(sdk.doc(d,'sourceImportState','current'),{sha256:sourceSha,revision:2});b.set(sdk.doc(d,mp),{meeting_id:m,active_revision_id:r,pending_revision_id:null});b.set(sdk.doc(d,rp),{meeting_id:m,state:'OPEN',source_sha256:sourceSha,roster_ids:[...binding.personIds],seat_ids:[...binding.seatIds]});await b.commit();});
 store=makeStore('mode-master');c=await store.connect(m,r,binding);
});
after(async()=>env?.cleanup());
const save=(n,p,v,rev,op)=>store.save(c,n,{personId:p,value:v,expectedRevision:rev,operationId:op});
test('source hash and exact IDs bound; no account merge',async()=>{await assert.rejects(store.connect(m,r,{...binding,sourceSha:'b'.repeat(64)}),/SOURCE_BINDING_MISMATCH/);await assert.rejects(store.connect(m,r,{...binding,personIds:['wrong']}),/SOURCE_BINDING_MISMATCH/);});
test('mode1 six counts, independent CAS, replay, invalid data',async()=>{const x={counts:[1,2,3,4,5,6],expectedRevision:0,operationId:'one'};assert.equal(await store.save(c,1,x),1);assert.equal(await store.save(c,1,x),1);assert.deepEqual((await store.load(c,1)).counts,x.counts);await assert.rejects(store.save(c,1,{...x,operationId:'two'}),/STALE_OBSERVATION/);await assert.rejects(store.save(c,1,{...x,counts:[-1,2,3,4,5,6]}),/INVALID_COUNTS/);});
test('mode2 and mode3 independent for same person',async()=>{await save(2,'p0','ZOOM',0,'m2-one');await save(3,'p0','a',0,'m3-one');assert.equal((await store.load(c,2)).values.get('p0'),'ZOOM');assert.equal((await store.load(c,3)).values.get('p0'),'a');await store.save(c,2,{counts:[2,1],expectedRevision:0,operationId:'temp'});assert.deepEqual((await store.load(c,2)).counts,[2,1]);});
test('mode3 duplicate and unknown seat rejected, explicit release',async()=>{await assert.rejects(save(3,'p1','a',0,'clash'),/SEAT_OCCUPIED/);await assert.rejects(save(3,'p1','unknown',0,'unknown'),/SEAT_NOT_IN_SOURCE/);await save(3,'p0',null,1,'release');await save(3,'p1','a',0,'claim');assert.equal((await store.load(c,3)).values.get('p1'),'a');});
test('different users distinct persons and same seat conflict',async()=>{const other=makeStore('mode-other'),d=await other.connect(m,r,binding);const pair=await Promise.allSettled([save(3,'p2','b',0,'race1'),other.save(d,3,{personId:'p3',value:'b',expectedRevision:0,operationId:'race2'})]);assert.equal(pair.filter(x=>x.status==='fulfilled').length,1);await other.save(d,2,{personId:'p3',value:'ABSENT',expectedRevision:0,operationId:'m2-other'});});
test('unselected delta never changes unedited people',async()=>{const b=await store.load(c,2),v=new Map(b.values);v.delete('p0');const plan=planChanges(b,{mode:2,values:v,counts:b.counts},binding);assert.deepEqual(plan,[{personId:'p0',expectedRevision:1,value:null}]);await store.save(c,2,{...plan[0],operationId:'m2-clear'});assert.equal((await store.load(c,2)).values.get('p3'),'ABSENT');});
test('UI bridge mode1/2/3 save and restore',async()=>{let ui,seq=0;const bridge=createDraftUIBridge({store,source:()=>({source,sourceSha}),capture:()=>ui,restore:(n,b)=>{ui={mode:n,values:new Map(b.values),counts:[...b.counts]};},operationId:()=> 'bridge-'+(++seq)});await bridge.open(m,r,1);ui.counts[0]=9;assert.equal((await bridge.save(1)).saved,1);assert.equal(ui.counts[0],9);await bridge.open(m,r,2);ui.values.set('p4','IN_PERSON');await bridge.save(2);await bridge.open(m,r,3);ui.values.set('p4','c');await bridge.save(3);await bridge.open(m,r,2);assert.equal(ui.values.get('p4'),'IN_PERSON');await bridge.open(m,r,3);assert.equal(ui.values.get('p4'),'c');bridge.clear();});
test('direct unknown participant or unpaired lock denied; nonmaster denied',async()=>{const d=db('mode-master');await assertFails(sdk.setDoc(sdk.doc(d,rp+'/modeObservations/mode2/items/unknown'),{person_id:'unknown',status:'ZOOM',position_id:null,source_sha256:sourceSha,revision:1,operation_id:'direct',updated_by:'mode-master',updated_at:sdk.serverTimestamp()}));await assertFails(sdk.setDoc(sdk.doc(d,rp+'/modeObservations/mode3/seatLocks/c'),{person_id:'p9',position_id:'c',source_sha256:sourceSha,updated_by:'mode-master',updated_at:sdk.serverTimestamp()}));await assert.rejects(makeStore('mode-admin').connect(m,r,binding));});
test('CLOSED cannot write independent observations',async()=>{await env.withSecurityRulesDisabled(ctx=>sdk.updateDoc(sdk.doc(ctx.firestore(),rp),{state:'CLOSED'}));await assert.rejects(save(2,'p9','ZOOM',0,'closed'));});

// A listener may report cache/permission state; only a verified server reload may restore UI.
test('realtime remote update, dirty protection, explicit recovery and listener cleanup',async()=>{
 await env.withSecurityRulesDisabled(ctx=>sdk.updateDoc(sdk.doc(ctx.firestore(),rp),{state:'OPEN'}));
 let ui,seq=0,lastState;const b=createDraftUIBridge({store,source:()=>({source,sourceSha}),capture:()=>ui,restore:(n,x)=>{ui={mode:n,values:new Map(x.values),counts:[...x.counts]};},operationId:()=> 'live-'+(++seq),notify:s=>{lastState=s;}});
 const wait=async predicate=>{for(let i=0;i<150;i++){if(predicate())return;await new Promise(r=>setTimeout(r,40));}throw Error('WATCH_TIMEOUT');};
 try{
  await b.open(m,r,2);
  const other=makeStore('mode-other'),d=await other.connect(m,r,binding);
  await other.save(d,2,{personId:'p10',value:'ZOOM',expectedRevision:0,operationId:'live-remote-1'});
  await wait(()=>ui.values.get('p10')==='ZOOM');
  ui.values.set('p11','IN_PERSON');
  await other.save(d,2,{personId:'p12',value:'ABSENT',expectedRevision:0,operationId:'live-remote-2'});
  await wait(()=>lastState?.remotePending===true);
  assert.equal(ui.values.get('p11'),'IN_PERSON');assert.equal(ui.values.has('p12'),false);
  await assert.rejects(b.open(m,r,3),/UNSAVED_INPUT/);await assert.rejects(b.reload(),/UNSAVED_INPUT/);
  assert.equal((await b.save(2)).saved,1);await wait(()=>ui.values.get('p12')==='ABSENT');
  assert.equal(ui.values.get('p11'),'IN_PERSON');
  ui.values.set('p13','ZOOM');await b.reload({discard:true});assert(!ui.values.has('p13'));
  await env.withSecurityRulesDisabled(ctx=>sdk.updateDoc(sdk.doc(ctx.firestore(),rp),{state:'CLOSED'}));await wait(()=>lastState?.blocked===true);
  await assert.rejects(b.save(2),/DRAFT_NOT_READY/);b.clear();assert.equal(b.current().connected,false);
 }finally{b.clear();}
});

test('trusted today pointer, exact schedule and source binding, read-only rules',async()=>{
 const day='2026-12-06',type='WEEKEND';
 await env.withSecurityRulesDisabled(async ctx=>{const d=ctx.firestore();await sdk.updateDoc(sdk.doc(d,rp),{state:'OPEN'});await sdk.updateDoc(sdk.doc(d,mp),{meeting_date:day,meeting_type:type});await sdk.setDoc(sdk.doc(d,'attendanceMeetingDays',day),{date:day,meeting_type:type,source_sha256:sourceSha,meeting_id:m,revision_id:r});});
 assert.deepEqual(await store.resolveToday(day,type,binding),{meetingId:m,revisionId:r});
 await assert.rejects(store.resolveToday(day,'OTHER',binding),/TODAY_POINTER_MISSING_OR_MISMATCH/);
 await assert.rejects(store.resolveToday('2026-12-07',type,binding),/TODAY_POINTER_MISSING_OR_MISMATCH/);
 await assert.rejects(store.resolveToday(day,type,{...binding,sourceSha:'b'.repeat(64)}),/TODAY_POINTER_MISSING_OR_MISMATCH/);
 await assertFails(sdk.setDoc(sdk.doc(db('mode-master'),'attendanceMeetingDays','2026-12-07'),{date:'2026-12-07'}));
 let ui;const bridge=createDraftUIBridge({store,source:()=>({source,sourceSha}),capture:()=>ui,restore:(n,x)=>{ui={mode:n,values:new Map(x.values),counts:[...x.counts]};}});
 try{await bridge.openToday(day,type,1);assert.equal(bridge.current().mode,1);ui.counts[0]++;await assert.rejects(bridge.openToday(day,type,2),/UNSAVED_INPUT_OR_BUSY/);assert.equal(ui.mode,1);}finally{bridge.clear();}
});

test('runtime connects today, guards pending input, protects independent mode state and blocks new KST day',async()=>{
 const state=new Map(),pending=new Set([1]),day={date:'2026-12-06',state:'ONE',types:['WEEKEND']};let seq=0;
 const rt=createAttendanceRuntime({store,source:()=>({source,sourceSha}),today:()=>day,capture:n=>state.get(n),restore:(n,x)=>state.set(n,{mode:n,values:new Map(x.values),counts:[...x.counts]}),isPending:n=>pending.has(n),clearPending:n=>pending.delete(n),authorized:()=>true,operationId:()=> 'rt-'+(++seq)});
 try{
  await assert.rejects(rt.connect(1),/LOCAL_INPUT_REQUIRES_CONFIRMATION/);assert(pending.has(1));
  await rt.connect(1,{discard:true});assert(!pending.has(1));state.get(1).counts[0]++;
  await assert.rejects(rt.connect(2),/UNSAVED_CONNECTED_INPUT/);assert.equal(rt.current().mode,1);
  await rt.save(1);await rt.connect(2);state.get(2).values.set('p15','ZOOM');await rt.save(2);
  await rt.connect(3);assert.equal(state.get(2).values.get('p15'),'ZOOM');assert.equal(state.get(3).values.has('p15'),false);
  day.date='2026-12-07';assert(rt.current().dayChanged);await assert.rejects(rt.save(3),/MEETING_DAY_CHANGED/);
 }finally{rt.clear();}
});
test('release Rules deny canonical writes, client provisioning, stale source and unauthorized access',async()=>{
 const d=db('mode-master'),a=env.unauthenticatedContext().firestore();
 await assertFails(sdk.getDoc(sdk.doc(a,rp)));
 await assertFails(sdk.setDoc(sdk.doc(d,rp+'/items/p0'),{person_id:'p0'}));
 await assertFails(sdk.updateDoc(sdk.doc(d,rp),{state:'CLOSED'}));
 await env.withSecurityRulesDisabled(ctx=>sdk.updateDoc(sdk.doc(ctx.firestore(),'sourceImportState','current'),{sha256:'b'.repeat(64)}));
 await assert.rejects(store.save(c,2,{personId:'p18',value:'ZOOM',expectedRevision:0,operationId:'stale-source'}));
 await assertFails(sdk.setDoc(sdk.doc(d,rp+'/modeObservations/mode2/items/p18'),{person_id:'p18',status:'ZOOM',position_id:null,source_sha256:sourceSha,revision:1,operation_id:'direct-stale',updated_by:'mode-master',updated_at:sdk.serverTimestamp()}));
 await env.withSecurityRulesDisabled(ctx=>sdk.updateDoc(sdk.doc(ctx.firestore(),'sourceImportState','current'),{sha256:sourceSha}));
});

test('revoked master is blocked without changing local data',async()=>{
 const other=makeStore('mode-other'),c2=await other.connect(m,r,binding);
 await env.withSecurityRulesDisabled(ctx=>sdk.updateDoc(sdk.doc(ctx.firestore(),'userAccounts','mode-other'),{account_status:'SUSPENDED'}));
 await assert.rejects(other.save(c2,2,{personId:'p19',value:'ZOOM',expectedRevision:0,operationId:'revoked'}));
 await assert.rejects(other.load(c2,2));
 await env.withSecurityRulesDisabled(ctx=>sdk.updateDoc(sdk.doc(ctx.firestore(),'userAccounts','mode-other'),{account_status:'ACTIVE'}));
});

test('atomic source switch plus attendance write denied by getAfter source guard',async()=>{
 const d=db('mode-master'),batch=sdk.writeBatch(d),next='c'.repeat(64),target=rp+'/modeObservations/mode2/items/p20';
 batch.set(sdk.doc(d,'sourceImportBatches',next),{schema:'atasst-private-source-v1',sha256:next,payload_json:'{"fixture":true}',created_by:'mode-master',created_at:sdk.serverTimestamp()});
 batch.set(sdk.doc(d,'sourceImportState','current'),{sha256:next,revision:3,updated_by:'mode-master',updated_at:sdk.serverTimestamp()});
 batch.set(sdk.doc(d,target),{person_id:'p20',status:'ZOOM',position_id:null,source_sha256:sourceSha,revision:1,operation_id:'mixed',updated_by:'mode-master',updated_at:sdk.serverTimestamp()});
 await assertFails(batch.commit());assert.equal((await sdk.getDocFromServer(sdk.doc(d,'sourceImportState','current'))).data().sha256,sourceSha);
});

test('guest details CAS, explicit zero, no legacy fabrication, totals and Rules enforcement',async()=>{
 const before=await store.load(c,2);assert.equal(before.guestCounts,null);
 const g=[1,0,0,1,2,0,0,0,0,0,0,0];const rev=await store.save(c,2,{counts:[3,1],guestCounts:g,expectedRevision:before.countRevision,operationId:'guest2'});assert.deepEqual((await store.load(c,2)).guestCounts,g);
 await assert.rejects(store.save(c,2,{counts:[4,1],guestCounts:g,expectedRevision:rev,operationId:'guest-bad'}),/GUEST_TOTAL_MISMATCH/);
 await assert.rejects(store.save(c,2,{counts:[3,1],expectedRevision:rev,operationId:'guest-remove'}),/GUEST_DETAILS_REQUIRED/);
 const zeros=Array(12).fill(0);await store.save(c,3,{counts:[0,0],guestCounts:zeros,expectedRevision:0,operationId:'guest3zero'});assert.deepEqual((await store.load(c,3)).guestCounts,zeros);
 const d=db('mode-master');await assertFails(sdk.setDoc(sdk.doc(d,rp+'/modeObservations/mode3'),{counts:[1,0],guest_counts:zeros,source_sha256:sourceSha,revision:2,operation_id:'direct-bad-guest',updated_by:'mode-master',updated_at:sdk.serverTimestamp()}));
});
