import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {initializeTestEnvironment,assertFails,assertSucceeds} from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import {lockReviewRulesCandidate} from './lock-review-rules-candidate.mjs';
import {createLockedReviewCandidate} from '../../attendance-locked-review-candidate.mjs';
import {bindingFromSource,createObservationStore} from '../../attendance-mode-store.mjs';
const project='demo-atasst-draft-010';
let env;
const day='2026-12-07';
const uid='master';
const oldSha='0'.repeat(64);
const mkSource=n=>({schema:'atasst-private-source-v1',people:Array.from({length:n},(_,i)=>({person_id:'p'+i,display_name:'합성 '+i})),seats:Array.from({length:300},(_,i)=>({seat_id:'s'+i,kind:'left'})),meeting_dates:[{date:day,meeting_type:'WEEKEND'}]});
const digest=x=>createHash('sha256').update(x).digest('hex');
const client=(u=uid,auth_time=1001,provider='google.com')=>env.authenticatedContext(u,{auth_time,firebase:{sign_in_provider:provider}}).firestore();
const module=(d=client(),u=uid,enabled=true)=>createLockedReviewCandidate({db:d,sdk,getUid:()=>u,sessionValid:x=>x===u,enabled});
const paths={mp:'attendanceMeetings/meeting-1',rp:'attendanceMeetings/meeting-1/attendanceRevisions/rev-1',dp:'attendanceMeetingDays/'+day,sp:'sourceImportState/current'};
const req=(operationId='lock-1',expectedVersion=0)=>({meetingId:'meeting-1',revisionId:'rev-1',operationId,expectedVersion});
const get=(d,p)=>sdk.getDocFromServer(sdk.doc(d,p));
const modePath=n=>paths.rp+'/modeObservations/mode'+n;
const lockPatch=(op='lock-1',actor=uid)=>({state:'LOCKED_REVIEW',version:1,lock_operation_id:op,locked_by:actor,locked_at:sdk.serverTimestamp()});
async function seed({n=80,modes=[1,2,3],missing=false,marker=true,damaged=false,wrongLock=false}={}){
 await env.clearFirestore();
 const source=mkSource(n),payload=JSON.stringify(source),sha=digest(payload);
 await env.withSecurityRulesDisabled(async c=>{
  const d=c.firestore(),rows=[];
  const add=(p,x)=>rows.push([p,x]);
  for(const [u,extra] of [['master',{auth_not_before:1000}],['other',{auth_not_before:1000}],['admin',{role:'ADMIN'}],['suspended',{account_status:'SUSPENDED'}]]){add('userAccounts/'+u,{role:'MASTER_ADMIN',account_status:'ACTIVE',person_id:'owner-'+u,...extra});add('people/owner-'+u,{is_active:true,user_account_uid:u});}
  add(paths.sp,{sha256:sha,revision:1});add('sourceImportBatches/'+sha,{schema:source.schema,sha256:sha,payload_json:damaged?payload+' ':payload});
  add('sourceImportBatches/'+oldSha,{schema:source.schema,sha256:oldSha,payload_json:'old'});
  add(paths.mp,{meeting_id:'meeting-1',meeting_date:day,meeting_type:'WEEKEND',active_revision_id:'rev-1',pending_revision_id:null,latest_finalized_revision_id:null});
  add(paths.rp,{meeting_id:'meeting-1',revision_id:'rev-1',revision_no:1,state:'OPEN',version:0,item_document_count:0,source_sha256:sha,roster_ids:source.people.map(x=>x.person_id),seat_ids:source.seats.map(x=>x.seat_id),selected_modes:modes,...(marker?{lock_contract:'spark-lock-v1'}:{})});
  add(paths.dp,{date:day,meeting_type:'WEEKEND',source_sha256:sha,meeting_id:'meeting-1',revision_id:'rev-1'});
  const stamp=sdk.Timestamp.fromMillis(Date.now()),meta={source_sha256:sha,revision:1,operation_id:'initial',updated_by:uid,updated_at:stamp};
  for(const m of modes){
   add(modePath(m),{...meta,counts:m===1?[0,n,0,0,0,0]:[0,0],...(m!==1?{guest_counts:Array(12).fill(0)}:{})});
   if(m!==1)for(let i=0;i<n-(missing?1:0);i++){add(modePath(m)+'/items/p'+i,{...meta,person_id:'p'+i,status:'IN_PERSON',position_id:m===3?'s'+i:null});if(m===3)add(modePath(m)+'/seatLocks/s'+i,{source_sha256:sha,position_id:'s'+i,person_id:wrongLock&&i===0?'p1':'p'+i,updated_by:uid,updated_at:stamp});}
  }
  for(let i=0;i<rows.length;i+=400){const b=sdk.writeBatch(d);for(const [p,x] of rows.slice(i,i+400))b.set(sdk.doc(d,p),x);await b.commit();}
 });
 return {source,sha,payload};
}
before(async()=>{if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.ATASST_DRAFT_CONFIRM!==project)throw Error('DEMO_ONLY');env=await initializeTestEnvironment({projectId:project,firestore:{host:'127.0.0.1',port:8080,rules:lockReviewRulesCandidate()}});});
after(async()=>env?.cleanup());
test('default disabled and unmarked legacy revision cannot acquire review lock',async()=>{
 await seed({marker:false,modes:[1]});
 await assert.rejects(module(client(),uid,false).lock(req()),/LOCK_REVIEW_NOT_AUTHORIZED/);
 await assert.rejects(module().lock(req()),/LOCK_CONTRACT_REQUIRED/);
 await assertFails(sdk.updateDoc(sdk.doc(client(),paths.rp),lockPatch()));
});
test('only active fresh MASTER may acquire lock; no arbitrary summary or manifest edit',async()=>{
 await seed({modes:[1]});const d=client();
 for(const [u,t,p] of [['admin',1001,'password'],['suspended',1001,'google.com'],['master',1000,'google.com'],['master',1001,'password']]){
  const x=client(u,t,p);await assertFails(sdk.updateDoc(sdk.doc(x,paths.rp),lockPatch('unauthorized',u)));
 }
 await assertFails(sdk.updateDoc(sdk.doc(d,paths.rp),{...lockPatch(),finalized_summary:{total:9999}}));
 await assertFails(sdk.updateDoc(sdk.doc(d,paths.rp),{...lockPatch(),roster_ids:[]}));
 await assertFails(sdk.updateDoc(sdk.doc(d,paths.rp),{...lockPatch(),state:'CLOSED'}));
 assert.equal((await module().lock(req())).official,false);
});
test('same atomic commit cannot lock and modify any observation',async()=>{
 await seed({modes:[1,2,3],n:2});const d=client(),b=sdk.writeBatch(d);
 b.update(sdk.doc(d,paths.rp),lockPatch());b.update(sdk.doc(d,modePath(1)),{counts:[0,99,0,0,0,0],revision:2,operation_id:'tamper',updated_at:sdk.serverTimestamp()});
 await assertFails(b.commit());
 assert.equal((await get(d,paths.rp)).data().state,'OPEN');
 assert.equal((await get(d,modePath(1))).data().counts[1],2);
});
test('concurrent lock attempts elect one winner; exact replay is read-only',async()=>{
 await seed({modes:[1],n:2});const a=module(),b=module(client('other'),'other');
 const results=await Promise.allSettled([a.lock(req('a')),b.lock(req('b'))]);
 assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
 const d=client(),v=(await get(d,paths.rp)).data();
 const win=v.locked_by==='master'?a:b;
 assert.equal((await win.lock(req(v.lock_operation_id))).version,1);
 assert.equal((await get(d,paths.rp)).data().version,1);
});
test('after review lock all direct observation edits/deletes and revision changes are denied',async()=>{
 await seed({n:2});const d=client();await module().lock(req());
 await assertFails(sdk.updateDoc(sdk.doc(d,modePath(1)),{counts:[0,99,0,0,0,0],revision:2,operation_id:'tamper',updated_at:sdk.serverTimestamp()}));
 await assertFails(sdk.updateDoc(sdk.doc(d,modePath(2)+'/items/p0'),{status:'ABSENT',revision:2,operation_id:'tamper',updated_at:sdk.serverTimestamp()}));
 await assertFails(sdk.deleteDoc(sdk.doc(d,modePath(3)+'/seatLocks/s0')));
 await assertFails(sdk.updateDoc(sdk.doc(d,paths.rp),{state:'OPEN'}));
 await assertFails(sdk.updateDoc(sdk.doc(d,paths.rp),{state:'CLOSED',finalized_summary:{total:9999}}));
 await assertFails(sdk.updateDoc(sdk.doc(d,paths.mp),{latest_finalized_revision_id:'rev-1'}));
 const r=await module().readLocked(req());assert.equal(r.official,false);assert.equal(r.observationReady,true);assert.equal(r.totals.total,2);
});
test('incomplete observations stay nonofficial and produce review blockers',async()=>{
 await seed({n:80,modes:[2,3],missing:true});const s=module();await s.lock(req());const r=await s.readLocked(req());
 assert.equal(r.official,false);assert.equal(r.observationReady,false);assert.ok(r.blockers.includes('MODE_2_INCOMPLETE'));assert.ok(r.blockers.includes('MODE_3_INCOMPLETE'));
});
test('locked source hash or seat inventory mismatch blocks review',async()=>{
 await seed({n:2,damaged:true});let s=module();await s.lock(req());await assert.rejects(s.readLocked(req()),/SOURCE_PAYLOAD_INVALID/);
 await seed({n:2,wrongLock:true});s=module();await s.lock(req());await assert.rejects(s.readLocked(req()),/SEAT_LOCK_MISMATCH/);
});
test('100-person all-seven mode combinations yield deterministic locked review only',{timeout:120000},async()=>{
 for(const modes of [[1],[2],[3],[1,2],[1,3],[2,3],[1,2,3]]){
  await seed({n:100,modes});const s=module();await s.lock(req());const r=await s.readLocked(req());
  assert.equal(r.official,false);assert.equal(r.observationReady,true);assert.equal(r.totals.total,100);assert.equal(r.preferredMode,Math.max(...modes));assert.equal(r.regular===null,modes.length===1&&modes[0]===1);
 }
});
test('150-person expansion and 300-seat manifest: old source preserved after current pointer advances',{timeout:120000},async()=>{
 const {sha,payload}=await seed({n:150});const s=module(),d=client();await s.lock(req());
 const newer=JSON.stringify({...mkSource(150),fixture:'new'}),next=digest(newer),b=sdk.writeBatch(d);
 b.set(sdk.doc(d,'sourceImportBatches/'+next),{schema:'atasst-private-source-v1',sha256:next,payload_json:newer,created_by:uid,created_at:sdk.serverTimestamp()});
 b.set(sdk.doc(d,paths.sp),{sha256:next,revision:2,updated_by:uid,updated_at:sdk.serverTimestamp()});
 await assertSucceeds(b.commit());
 const r=await s.readLocked(req());assert.equal(r.observationReady,true);assert.equal(r.totals.total,150);assert.equal(r.official,false);
 assert.equal((await get(d,'sourceImportBatches/'+sha)).data().payload_json,payload);
});
test('actual direct observation save before lock succeeds under after-state guard',async()=>{
 const {source,sha}=await seed({n:2,modes:[1]});const d=client(),store=createObservationStore({db:d,sdk,getUid:()=>uid,sessionValid:x=>x===uid});
 const c=await store.connectToday(day,'WEEKEND',bindingFromSource(source,sha,[1]));
 await store.save(c,1,{counts:[0,3,0,0,0,0],expectedRevision:1,operationId:'actual-save'});
 const s=module();await s.lock(req());assert.equal((await s.readLocked(req())).totals.total,3);
 await assert.rejects(store.save(c,1,{counts:[0,4,0,0,0,0],expectedRevision:2,operationId:'late-save'}));
});
