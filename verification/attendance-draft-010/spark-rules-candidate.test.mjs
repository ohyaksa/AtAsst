import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertFails,assertSucceeds} from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import {sparkRulesCandidate} from './spark-rules-candidate.mjs';
import {bindingFromSource,createObservationStore} from '../../attendance-mode-store.mjs';
import {compareSavedModes} from '../../attendance-comparison.mjs';
const project='demo-atasst-draft-010',day='2026-12-07',mid='spark-meeting',rid='rev-1';
const mp='attendanceMeetings/'+mid,rp=mp+'/attendanceRevisions/'+rid,dp='attendanceMeetingDays/'+day,sp='sourceImportState/current';
const source={schema:'atasst-private-source-v1',people:Array.from({length:150},(_,i)=>({person_id:'p'+i,display_name:'합성 '+i})),seats:Array.from({length:300},(_,i)=>({seat_id:'s'+i,kind:'left'})),meeting_dates:[{date:day,meeting_type:'WEEKEND'}]};
const hash=s=>createHash('sha256').update(s,'utf8').digest('hex'),payload=JSON.stringify(source),sha=hash(payload),oldSha='0'.repeat(64),binding=bindingFromSource(source,sha),bp=h=>'sourceImportBatches/'+h;
let env;
before(async()=>{
 if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.ATASST_DRAFT_CONFIRM!==project)throw Error('DEMO_ONLY');
 env=await initializeTestEnvironment({projectId:project,firestore:{host:'127.0.0.1',port:8080,rules:sparkRulesCandidate()}});
 await env.clearFirestore();
 await env.withSecurityRulesDisabled(async c=>{
  const d=c.firestore(),b=sdk.writeBatch(d);
  for(const [uid,extra] of [['master',{auth_not_before:1000}],['legacy',{}],['locked',{must_change_password:true}],['suspended',{account_status:'SUSPENDED'}],['admin',{role:'ADMIN'}],['bad-cutoff',{auth_not_before:'1000'}]]){
   b.set(sdk.doc(d,'userAccounts/'+uid),{role:'MASTER_ADMIN',account_status:'ACTIVE',person_id:'owner-'+uid,...extra});
   b.set(sdk.doc(d,'people/owner-'+uid),{is_active:true,user_account_uid:uid});
  }
  for(const [p,v] of [[sp,{sha256:sha,revision:1}],[bp(sha),{schema:source.schema,sha256:sha,payload_json:payload}],[bp(oldSha),{schema:source.schema,sha256:oldSha,payload_json:'legacy fixture'}],[mp,{meeting_id:mid,meeting_date:day,meeting_type:'WEEKEND',active_revision_id:rid,pending_revision_id:null}],[rp,{meeting_id:mid,revision_id:rid,state:'OPEN',revision_no:1,version:0,source_sha256:sha,roster_ids:[...binding.personIds],seat_ids:[...binding.seatIds],selected_modes:[1,2,3]}],[dp,{date:day,meeting_type:'WEEKEND',source_sha256:sha,meeting_id:mid,revision_id:rid}]])b.set(sdk.doc(d,p),v);
  await b.commit();
 });
});
after(async()=>env?.cleanup());
const db=(uid='master',auth_time=1001,provider='google.com')=>env.authenticatedContext(uid,{auth_time,firebase:{sign_in_provider:provider}}).firestore();
const get=(d,p)=>sdk.getDocFromServer(sdk.doc(d,p));
const aggregate=()=>({counts:[0,150,0,0,0,0],source_sha256:sha,revision:1,operation_id:'direct',updated_by:'master',updated_at:sdk.serverTimestamp()});
function pair(d,digest,body,revision=2){const b=sdk.writeBatch(d);b.set(sdk.doc(d,bp(digest)),{schema:source.schema,sha256:digest,payload_json:body,created_by:'master',created_at:sdk.serverTimestamp()});b.set(sdk.doc(d,sp),{sha256:digest,revision,updated_by:'master',updated_at:sdk.serverTimestamp()});return b.commit();}
test('FREE-ONLY release gates remain disabled with no operational endpoint',()=>{
 const html=readFileSync(new URL('../../index.html',import.meta.url),'utf8');
 for(const name of ['DRAFT_CANDIDATE_UI_ENABLED','CLOSED_STATS_ENABLED','OPERATIONAL_ATTENDANCE_ENABLED'])assert.match(html,new RegExp('const '+name+'=false;'));
 assert.match(html,/const OPERATIONAL_ATTENDANCE_ENDPOINT=null;/);
 const policy=readFileSync(new URL('../../docs/ATASST-FREE-ONLY.md',import.meta.url),'utf8');
 assert.match(policy,/Cloudflare \(including Free\)/);assert.match(policy,/Do not enable Blaze/);
});
test('fresh and legacy master can read; stale, equal, malformed and locked sessions cannot',async()=>{
 for(const d of [db(),db('legacy',1)])await assertSucceeds(get(d,sp));
 for(const d of [db('master',999),db('master',1000),db('locked'),db('bad-cutoff'),db('suspended'),db('admin',1001,'password'),db('master',1001,'password'),env.unauthenticatedContext().firestore()])await assertFails(get(d,sp));
 await assertFails(sdk.setDoc(sdk.doc(db('master',1000),rp+'/modeObservations/mode1'),aggregate()));
});
test('existing historical source read retained; old batch cannot be mutated or deleted',async()=>{
 const d=db();assert.equal((await assertSucceeds(get(d,bp(oldSha)))).data().payload_json,'legacy fixture');
 await assertFails(sdk.updateDoc(sdk.doc(d,bp(oldSha)),{payload_json:'tamper'}));
 await assertFails(sdk.deleteDoc(sdk.doc(d,bp(oldSha))));
});
test('hash mismatch rejects atomic source update without changing the pointer',async()=>{
 const d=db(),body=JSON.stringify({...source,fixture:'합성 새 버전'}),wrong=hash(body+' ');
 await assertFails(pair(d,wrong,body));
 assert.equal((await get(d,sp)).data().sha256,sha);
 assert.equal((await get(d,bp(wrong))).exists(),false);
});
test('valid UTF-8 source hash permits atomic new source while preserving history',async()=>{
 const d=db(),body=JSON.stringify({...source,fixture:'합성 새 버전'}),digest=hash(body);
 await assertSucceeds(pair(d,digest,body));
 assert.equal((await get(d,sp)).data().sha256,digest);
 assert.equal((await get(d,bp(digest))).data().payload_json,body);
 assert.equal((await get(d,bp(sha))).data().payload_json,payload);
 // Restore synthetic fixture controls solely for subsequent independent tests.
 await env.withSecurityRulesDisabled(c=>sdk.setDoc(sdk.doc(c.firestore(),sp),{sha256:sha,revision:1}));
});
test('direct official closure, meeting provisioning, role changes and canonical rows remain denied',async()=>{
 const d=db();
 await assertFails(sdk.updateDoc(sdk.doc(d,rp),{state:'CLOSED'}));
 await assertFails(sdk.updateDoc(sdk.doc(d,mp),{latest_finalized_revision_id:rid}));
 await assertFails(sdk.setDoc(sdk.doc(d,'attendanceMeetingDays/2026-12-08'),{date:'2026-12-08'}));
 await assertFails(sdk.setDoc(sdk.doc(d,rp+'/items/p0'),{attendance_status:'IN_PERSON'}));
 await assertFails(sdk.updateDoc(sdk.doc(d,'userAccounts/admin'),{role:'MASTER_ADMIN'}));
});
test('150 people, 300 seats: direct Spark candidate saves all three independent modes',{timeout:120000},async()=>{
 const metrics={documentGets:0,queryGets:0,queryDocuments:0,transactionGets:0,sets:0,deletes:0,transactions:0,transactionAttempts:0};
 const api={...sdk,getDocFromServer:async ref=>{metrics.documentGets++;return sdk.getDocFromServer(ref);},getDocsFromServer:async ref=>{metrics.queryGets++;const s=await sdk.getDocsFromServer(ref);metrics.queryDocuments+=s.size;return s;},runTransaction:(d,fn)=>{metrics.transactions++;return sdk.runTransaction(d,tx=>{metrics.transactionAttempts++;return fn({get:ref=>{metrics.transactionGets++;return tx.get(ref);},set:(...a)=>{metrics.sets++;return tx.set(...a);},delete:(...a)=>{metrics.deletes++;return tx.delete(...a);}});});}};
 const store=createObservationStore({db:db(),sdk:api,getUid:()=> 'master',sessionValid:x=>x==='master'});
 const c=await store.connectToday(day,'WEEKEND',binding);
 const save=(n,x,operationId)=>store.save(c,n,{...x,operationId,expectedRevision:0});
 await save(1,{counts:[0,150,0,0,0,0]},'m1');
 const guestCounts=Array(12).fill(0);
 await save(2,{counts:[0,0],guestCounts},'g2');await save(3,{counts:[0,0],guestCounts},'g3');
 for(let i=0;i<150;i+=10)await store.saveMode2Chunk(c,Array.from({length:10},(_,j)=>({personId:'p'+(i+j),value:'IN_PERSON',operationId:'m2-'+(i+j),expectedRevision:0})));
 for(let i=0;i<150;i++)await save(3,{personId:'p'+i,value:'s'+i},'m3-'+i);
 const records={};for(const n of [1,2,3])records[n]=await store.load(c,n);
 assert.equal(records[2].values.size,150);assert.equal(records[3].values.size,150);assert.equal(new Set(records[3].values.values()).size,150);
 assert.equal(compareSavedModes([1,2,3],records,source).state,'MATCH');
 assert.equal(metrics.sets,453);assert.equal(metrics.transactions,336);assert.equal(metrics.transactionGets,1764);
 console.log('SPARK_SDK_METRICS '+JSON.stringify(metrics)+' (not billed quota)');
});
test('CLOSED observation edits blocked even with a fresh master session',async()=>{
 await env.withSecurityRulesDisabled(c=>sdk.updateDoc(sdk.doc(c.firestore(),rp),{state:'CLOSED'}));
 await assertFails(sdk.updateDoc(sdk.doc(db(),rp+'/modeObservations/mode1'),{counts:[0,151,0,0,0,0],revision:2,operation_id:'closed-edit',updated_at:sdk.serverTimestamp()}));
});
