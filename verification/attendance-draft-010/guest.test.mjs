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
test('guest details CAS, explicit zero, no legacy fabrication, totals and Rules enforcement',{timeout:45000},async()=>{
 console.log('GUEST phase 1: seed legacy total');await store.save(c,2,{counts:[3,1],expectedRevision:0,operationId:'legacy-total'});
 const before=await store.load(c,2);assert.equal(before.guestCounts,null);
 console.log('GUEST phase 2: migrate legacy total with explicit categories');const g=[1,0,0,1,2,0,0,0,0,0,0,0];const rev=await store.save(c,2,{counts:[3,1],guestCounts:g,expectedRevision:before.countRevision,operationId:'guest2'});assert.deepEqual((await store.load(c,2)).guestCounts,g);
 console.log('GUEST phase 3: reject invalid aggregate');await assert.rejects(store.save(c,2,{counts:[4,1],guestCounts:g,expectedRevision:rev,operationId:'guest-bad'}),/GUEST_TOTAL_MISMATCH/);
 await assert.rejects(store.save(c,2,{counts:[3,1],expectedRevision:rev,operationId:'guest-remove'}),/GUEST_DETAILS_REQUIRED/);
 console.log('GUEST phase 4: mode3 explicit zero');const zeros=Array(12).fill(0);await store.save(c,3,{counts:[0,0],guestCounts:zeros,expectedRevision:0,operationId:'guest3zero'});assert.deepEqual((await store.load(c,3)).guestCounts,zeros);
 console.log('GUEST phase 5: direct invalid Rules write');const d=db('mode-master');await assertFails(sdk.setDoc(sdk.doc(d,rp+'/modeObservations/mode3'),{counts:[1,0],guest_counts:zeros,source_sha256:sourceSha,revision:2,operation_id:'direct-bad-guest',updated_by:'mode-master',updated_at:sdk.serverTimestamp()}));
});
