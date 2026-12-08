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
 await env.withSecurityRulesDisabled(async ctx=>{const d=ctx.firestore(),b=sdk.writeBatch(d);for(const uid of ['mode-master','mode-other','mode-admin']){b.set(sdk.doc(d,'userAccounts',uid),{role:uid==='mode-admin'?'ADMIN':'MASTER_ADMIN',account_status:'ACTIVE',person_id:'id-'+uid});b.set(sdk.doc(d,'people','id-'+uid),{is_active:true,user_account_uid:uid});}b.set(sdk.doc(d,'sourceImportState','current'),{sha256:sourceSha,revision:2});b.set(sdk.doc(d,mp),{meeting_id:m,active_revision_id:r,pending_revision_id:null,meeting_date:'2026-12-06',meeting_type:'WEEKEND'});b.set(sdk.doc(d,rp),{meeting_id:m,state:'OPEN',source_sha256:sourceSha,roster_ids:[...binding.personIds],seat_ids:[...binding.seatIds],selected_modes:[1,2,3]});b.set(sdk.doc(d,'attendanceMeetingDays','2026-12-06'),{date:'2026-12-06',meeting_type:'WEEKEND',source_sha256:sourceSha,meeting_id:m,revision_id:r});await b.commit();});
 store=makeStore('mode-master');c=await store.connect(m,r,binding);
});
after(async()=>env?.cleanup());
test('runtime connects today, guards pending input, protects independent mode state and blocks new KST day',{timeout:45000},async()=>{
 const state=new Map(),pending=new Set([1]),day={date:'2026-12-06',state:'ONE',types:['WEEKEND']};let seq=0;
 const rt=createAttendanceRuntime({store,source:()=>({source,sourceSha}),today:()=>day,capture:n=>state.get(n),restore:(n,x)=>state.set(n,{mode:n,values:new Map(x.values),counts:[...x.counts]}),isPending:n=>pending.has(n),clearPending:n=>pending.delete(n),authorized:()=>true,operationId:()=> 'rt-'+(++seq)});
 await env.withSecurityRulesDisabled(async ctx=>{const d=ctx.firestore();await sdk.updateDoc(sdk.doc(d,mp),{meeting_date:day.date,meeting_type:day.types[0]});await sdk.setDoc(sdk.doc(d,'attendanceMeetingDays',day.date),{date:day.date,meeting_type:day.types[0],source_sha256:sourceSha,meeting_id:m,revision_id:r});});
 try{
  console.log('RUNTIME phase 1: pending guard');await assert.rejects(rt.connect(1),/LOCAL_INPUT_REQUIRES_CONFIRMATION/);assert(pending.has(1));
  console.log('RUNTIME phase 2: open mode1');await rt.connect(1,{discard:true});assert(!pending.has(1));state.get(1).counts[0]++;
  await assert.rejects(rt.connect(2),/UNSAVED_CONNECTED_INPUT/);assert.equal(rt.current().mode,1);
  console.log('RUNTIME phase 3: save mode1');await rt.save(1);console.log('RUNTIME phase 4: open mode2');await rt.connect(2);state.get(2).values.set('p15','ZOOM');console.log('RUNTIME phase 5: save mode2');await rt.save(2);
  console.log('RUNTIME phase 6: open mode3');await rt.connect(3);assert.equal(state.get(2).values.get('p15'),'ZOOM');assert.equal(state.get(3).values.has('p15'),false);
  day.date='2026-12-07';assert(rt.current().dayChanged);await assert.rejects(rt.save(3),/MEETING_DAY_CHANGED/);
 }finally{rt.clear();}
});

test('linked peer server updates preserve independent local pending records and stop on disconnect',{timeout:45000},async()=>{
 const day={date:'2026-12-06',state:'ONE',types:['WEEKEND']},state=new Map(),pending=new Set(),other=makeStore('mode-other');let seq=0,last;
 const rt=createAttendanceRuntime({store,source:()=>({source,sourceSha}),today:()=>day,capture:n=>state.get(n),restore:(n,x)=>state.set(n,{mode:n,values:new Map(x.values),counts:[...x.counts],guestCounts:x.guestCounts}),isPending:n=>pending.has(n),clearPending:n=>pending.delete(n),authorized:()=>true,linkedModes:()=>[2,3],notify:x=>last=x,operationId:()=> 'peer-'+(++seq)});
 const wait=async fn=>{for(let i=0;i<150;i++){if(fn())return;await new Promise(r=>setTimeout(r,40));}throw Error('PEER_TIMEOUT');};
 try{
  await rt.connect(2);assert.equal(last.peerMode,3);assert.equal(last.peerState,'SYNCED');assert(last.projectionReady);
  const c2=await other.connect(m,r,binding);await other.save(c2,3,{personId:'p30',value:'ZOOM',expectedRevision:0,operationId:'peer-remote'});
  await wait(()=>state.get(3)?.values.get('p30')==='ZOOM');
  pending.add(3);state.get(3).values.set('p31','ABSENT');await other.save(c2,3,{personId:'p32',value:'ZOOM',expectedRevision:0,operationId:'peer-remote2'});
  await wait(()=>last.peerState==='LOCAL_PENDING');assert(last.projectionReady);assert.equal(state.get(3).values.get('p31'),'ABSENT');assert(!state.get(3).values.has('p32'));
  assert(!state.get(2).values.has('p30'));rt.clear();assert.equal(rt.current().peerMode,null);
 }finally{rt.clear();}
});

test('new context with pending or failed peer cannot project previous meeting records',async()=>{const state=new Map(),pending=new Set(),day={date:'2026-12-06',state:'ONE',types:['WEEKEND']};let ref='a',fail=false,last;const record=(n)=>({mode:n,values:new Map([[ref,'ZOOM']]),revisions:new Map([[ref,1]]),counts:[0,0],countRevision:1});const fake={resolveToday:async()=>({meetingId:ref,revisionId:'r'}),connect:async(m,r,binding)=>({meetingId:m,revisionId:r,binding}),load:async(c,n)=>{if(n===3&&fail)throw Error('READ_DENIED');return record(n);}};const rt=createAttendanceRuntime({store:fake,source:()=>({source,sourceSha}),today:()=>day,capture:n=>state.get(n),restore:(n,x)=>state.set(n,x),isPending:n=>pending.has(n),clearPending:n=>pending.delete(n),authorized:()=>true,linkedModes:()=>[2,3],notify:x=>last=x});await rt.connect(2);assert(last.projectionReady);ref='b';pending.add(3);await rt.connect(2);assert.equal(last.peerState,'LOCAL_PENDING');assert(!last.projectionReady);assert(state.get(3).values.has('a'));pending.delete(3);fail=true;await rt.connect(2);assert.equal(last.peerState,'READ_BLOCKED');assert(!last.projectionReady);fail=false;await rt.reload(2);assert(last.projectionReady);assert(state.get(3).values.has('b'));rt.clear();assert(!rt.current().serverAttempted);});

test('disconnected Web SDK retains unsaved input, blocks stale replay and reloads a second client’s verified change', {timeout:45000}, async()=>{
 const device=db('mode-master');
 const local=createObservationStore({db:device,sdk,getUid:()=>'mode-master',sessionValid:uid=>uid==='mode-master'});
 const other=makeStore('mode-other'),peer=await other.connect(m,r,binding);
 let screen;
 const bridge=createDraftUIBridge({store:local,source:()=>({source,sourceSha}),capture:()=>screen,
  restore:(n,row)=>{screen={...row,values:new Map(row.values)};}});
 async function until(predicate){
  for(let i=0;i<200;i++){if(predicate())return;await new Promise(resolve=>setTimeout(resolve,50));}
  throw Error('CLIENT_STATE_TIMEOUT');
 }
 try{
  await bridge.open(m,r,2);screen.values.set('p147','ABSENT');
  await sdk.disableNetwork(device);await until(()=>bridge.current().offline);
  await assert.rejects(bridge.save(2),/DRAFT_NOT_READY/);
  await other.save(peer,2,{personId:'p147',value:'ZOOM',expectedRevision:0,operationId:'offline-peer-write'});
  await sdk.enableNetwork(device);await until(()=>!bridge.current().offline&&bridge.current().remotePending);
  assert.equal(screen.values.get('p147'),'ABSENT');
  await assert.rejects(bridge.save(2),/STALE_OBSERVATION/);
  assert.equal((await other.load(peer,2)).values.get('p147'),'ZOOM');
  await bridge.reload({discard:true});assert.equal(screen.values.get('p147'),'ZOOM');
 }finally{bridge.clear();await sdk.enableNetwork(device);}
});
