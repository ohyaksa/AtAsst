import {test,before,after} from 'node:test';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';import {readFileSync} from 'node:fs';import {performance} from 'node:perf_hooks';
import {initializeTestEnvironment,assertFails} from '@firebase/rules-unit-testing';import * as sdk from 'firebase/firestore';
import {bindingFromSource,createObservationStore,planChanges} from '../../attendance-mode-store.mjs';
import {compareSavedModes} from '../../attendance-comparison.mjs';
const project='demo-atasst-draft-010',day='2026-12-06',mid='scale',rid='r',mp='attendanceMeetings/'+mid,rp=mp+'/attendanceRevisions/'+rid;
const source={schema:'atasst-private-source-v1',people:Array.from({length:150},(_,i)=>({person_id:'p'+i})),seats:Array.from({length:300},(_,i)=>({seat_id:'s'+i,kind:'left'})),meeting_dates:[{date:day,meeting_type:'WEEKEND'}]},payload=JSON.stringify(source),hash=createHash('sha256').update(payload).digest('hex'),binding=bindingFromSource(source,hash);
let env;before(async()=>{if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.ATASST_DRAFT_CONFIRM!==project)throw Error('DEMO_ONLY');env=await initializeTestEnvironment({projectId:project,firestore:{host:'127.0.0.1',port:8080,rules:readFileSync(new URL('./firestore.integration.rules',import.meta.url),'utf8')}});await env.withSecurityRulesDisabled(async ctx=>{const d=ctx.firestore(),b=sdk.writeBatch(d);for(const [p,v] of [['userAccounts/master',{role:'MASTER_ADMIN',account_status:'ACTIVE',person_id:'owner'}],['people/owner',{is_active:true,user_account_uid:'master'}],['sourceImportState/current',{sha256:hash,revision:1}],['sourceImportBatches/'+hash,{schema:source.schema,sha256:hash,payload_json:payload}],[mp,{meeting_id:mid,meeting_date:day,meeting_type:'WEEKEND',active_revision_id:rid,pending_revision_id:null}],[rp,{meeting_id:mid,revision_id:rid,state:'OPEN',revision_no:1,version:0,source_sha256:hash,roster_ids:[...binding.personIds],seat_ids:[...binding.seatIds],selected_modes:[1,2,3]}],['attendanceMeetingDays/'+day,{date:day,meeting_type:'WEEKEND',source_sha256:hash,meeting_id:mid,revision_id:rid}]])b.set(sdk.doc(d,p),v);await b.commit();});});after(async()=>env?.cleanup());
function instrument(){const metrics={documentGets:0,queryGets:0,queryDocuments:0,transactions:0,transactionAttempts:0,transactionGets:0,sets:0,deletes:0};
 const api={...sdk,getDocFromServer:async ref=>{metrics.documentGets++;return sdk.getDocFromServer(ref);},getDocsFromServer:async ref=>{metrics.queryGets++;const s=await sdk.getDocsFromServer(ref);metrics.queryDocuments+=s.size;return s;},runTransaction:(db,fn)=>{metrics.transactions++;return sdk.runTransaction(db,tx=>{metrics.transactionAttempts++;return fn({get:ref=>{metrics.transactionGets++;return tx.get(ref);},set:(...a)=>{metrics.sets++;return tx.set(...a);},delete:(...a)=>{metrics.deletes++;return tx.delete(...a);}});});}};
 return {api,metrics};}
test('150 people, 300 positions; full mode2/mode3 save and exact comparison, read/write instrumentation',{timeout:110000},async()=>{
 const client=env.authenticatedContext('master',{firebase:{sign_in_provider:'google.com'}}).firestore(),{api,metrics}=instrument(),store=createObservationStore({db:client,sdk:api,getUid:()=> 'master',sessionValid:x=>x==='master'});
 const t0=performance.now(),c=await store.connectToday(day,'WEEKEND',binding);assert.equal(metrics.documentGets,4);
 const zeros=Array(12).fill(0);
 const save=(n,change,op,expectedRevision=0)=>store.save(c,n,{...change,operationId:op,expectedRevision});
 await save(1,{counts:[0,150,0,0,0,0]},'scale-m1');await save(2,{counts:[0,0],guestCounts:zeros},'scale-m2');await save(3,{counts:[0,0],guestCounts:zeros},'scale-m3');
 const t2=performance.now();for(let i=0;i<150;i+=10)await store.saveMode2Chunk(c,Array.from({length:10},(_,j)=>({personId:'p'+(i+j),value:'IN_PERSON',operationId:'scale-m2-'+(i+j),expectedRevision:0})));
 const t3=performance.now();for(let i=0;i<150;i++)await save(3,{personId:'p'+i,value:'s'+i},'scale-m3-'+i);
 const t4=performance.now(),records={};for(const n of [1,2,3])records[n]=await store.load(c,n);
 assert.equal(records[2].values.size,150);assert.equal(records[3].values.size,150);assert.equal(new Set(records[3].values.values()).size,150);assert.equal(compareSavedModes([1,2,3],records,source).state,'MATCH');
 assert.equal(metrics.queryDocuments,300);assert.equal(metrics.sets,453);assert.equal(metrics.deletes,0);assert.equal(metrics.transactions,336);assert.equal(metrics.transactionGets,1764);
 // No mutation for unchanged captured data, and all expected seat claims exist.
 assert.deepEqual(planChanges(records[3],records[3],binding),[]);
 const initialMetrics={...metrics,connectMs:Math.round(t2-t0),mode2Ms:Math.round(t3-t2),mode3Ms:Math.round(t4-t3),loadMs:Math.round(performance.now()-t4)};
 console.log('SCALE_METRICS '+JSON.stringify(initialMetrics));
 // A stale entry must abort its entire chunk; exact replay must not rewrite.
 const chunk=[{personId:'p0',value:'ZOOM',operationId:'chunk-valid',expectedRevision:1},{personId:'p1',value:'ABSENT',operationId:'chunk-stale',expectedRevision:0}];
 await assert.rejects(store.saveMode2Chunk(c,chunk),/STALE_OBSERVATION/);assert.equal((await store.load(c,2)).values.get('p0'),'IN_PERSON');
 const beforeReplay=metrics.sets;assert.equal(await store.saveMode2Chunk(c,Array.from({length:10},(_,i)=>({personId:'p'+i,value:'IN_PERSON',operationId:'scale-m2-'+i,expectedRevision:0}))),10);assert.equal(metrics.sets,beforeReplay);
 await assert.rejects(save(3,{personId:'p149',value:'s0'},'clash',1),/SEAT_OCCUPIED/);
 await save(3,{personId:'p149',value:'ZOOM'},'release',1);await save(2,{personId:'p149',value:'ZOOM'},'m2-zoom',1);await save(1,{counts:[0,149,0,0,0,1]},'m1-zoom',1);
 for(const n of [1,2,3])records[n]=await store.load(c,n);
 assert.equal(compareSavedModes([1,2,3],records,source).state,'MATCH');assert.equal(records[3].values.get('p149'),'ZOOM');
 assert.equal((await sdk.getDocFromServer(sdk.doc(client,rp+'/modeObservations/mode3/seatLocks/s149'))).exists(),false);
 await assertFails(sdk.setDoc(sdk.doc(client,rp+'/modeObservations/mode2/items/p150'),{person_id:'p150',status:'ZOOM',position_id:null,source_sha256:hash,revision:1,operation_id:'out-of-roster',updated_by:'master',updated_at:sdk.serverTimestamp()}));
});
