import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {initializeTestEnvironment,assertFails} from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import {lockRecoveryRulesCandidate} from './lock-recovery-rules-candidate.mjs';
import {createLockedReviewCandidate} from '../../attendance-locked-review-candidate.mjs';
import {createLockProofCandidate} from '../../attendance-lock-proof-candidate.mjs';
import {createLockRecoveryCandidate} from '../../attendance-lock-recovery-candidate.mjs';
import {bindingFromSource,createObservationStore} from '../../attendance-mode-store.mjs';
const project='demo-atasst-draft-010',day='2026-12-07',m='recovery-meeting',r='rev-1',mp='attendanceMeetings/'+m,rp=mp+'/attendanceRevisions/'+r,sp='sourceImportState/current';
const source={schema:'atasst-private-source-v1',people:[{person_id:'p1',display_name:'synthetic'}],seats:[{seat_id:'s1',kind:'left'}],meeting_dates:[{date:day,meeting_type:'WEEKEND'}]},payload_json=JSON.stringify(source),sha=createHash('sha256').update(payload_json).digest('hex');
let env;
const db=(uid='master',auth_time=1001,provider='google.com')=>env.authenticatedContext(uid,{auth_time,firebase:{sign_in_provider:provider}}).firestore();
const args=(uid='master',d=db(uid),enabled=true)=>({db:d,sdk,getUid:()=>uid,sessionValid:x=>x===uid,enabled});
const locker=(uid='master')=>createLockedReviewCandidate(args(uid));
const recovery=(uid='master',enabled=true)=>createLockRecoveryCandidate(args(uid,db(uid),enabled));
const proof=(uid='master')=>createLockProofCandidate({...args(uid),attemptScoped:true});
const lockReq=(operationId='first',expectedVersion=0)=>({meetingId:m,revisionId:r,operationId,expectedVersion});
const abortReq=(operationId='first',version=1)=>({meetingId:m,revisionId:r,operationId,version,reason:'INCOMPLETE_INPUT'});
const proofReq=(operationId='first',version=1)=>({meetingId:m,revisionId:r,operationId,version});
const abortRef=a=>rp+'/reviewAborts/'+a,proofRef=a=>rp+'/reviewProof/'+a;
const get=async(d,p)=>(await sdk.getDocFromServer(sdk.doc(d,p))).data();
const patch=version=>({state:'OPEN',version,lock_operation_id:sdk.deleteField(),locked_by:sdk.deleteField(),locked_at:sdk.deleteField()});
const receipt=(uid='master',reason='INCOMPLETE_INPUT')=>({meeting_id:m,revision_id:r,lock_operation_id:'first',locked_version:1,open_version:2,source_sha256:sha,aborted_by:uid,aborted_at:sdk.serverTimestamp(),reason});
async function seed({state='OPEN',marker=true,closedPointer=null}={}){
 await env.clearFirestore();await env.withSecurityRulesDisabled(async c=>{
  const d=c.firestore(),b=sdk.writeBatch(d),add=(p,x)=>b.set(sdk.doc(d,p),x);
  for(const [uid,role,status] of [['master','MASTER_ADMIN','ACTIVE'],['other','MASTER_ADMIN','ACTIVE'],['admin','ADMIN','ACTIVE'],['suspended','MASTER_ADMIN','SUSPENDED']]){
   add('userAccounts/'+uid,{role,account_status:status,person_id:'owner-'+uid,auth_not_before:1000});add('people/owner-'+uid,{is_active:true,user_account_uid:uid});
  }
  add(sp,{sha256:sha,revision:1});add('sourceImportBatches/'+sha,{schema:source.schema,sha256:sha,payload_json});
  add(mp,{meeting_id:m,meeting_date:day,meeting_type:'WEEKEND',active_revision_id:r,pending_revision_id:null,latest_finalized_revision_id:closedPointer});
  add(rp,{meeting_id:m,revision_id:r,revision_no:1,state,version:0,item_document_count:0,source_sha256:sha,roster_ids:['p1'],seat_ids:['s1'],selected_modes:[1],...(marker?{lock_contract:'spark-lock-v1'}:{})});
  add('attendanceMeetingDays/'+day,{date:day,meeting_type:'WEEKEND',source_sha256:sha,meeting_id:m,revision_id:r});
  add(rp+'/modeObservations/mode1',{counts:[0,1,0,0,0,0],source_sha256:sha,revision:1,operation_id:'initial',updated_by:'master',updated_at:sdk.Timestamp.fromMillis(Date.now())});
  await b.commit();
 });
}
before(async()=>{if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.ATASST_DRAFT_CONFIRM!==project)throw Error('DEMO_ONLY');env=await initializeTestEnvironment({projectId:project,firestore:{host:'127.0.0.1',port:8080,rules:lockRecoveryRulesCandidate()}});});
after(async()=>env?.cleanup());
test('disabled recovery and OPEN or CLOSED revisions cannot be cancelled',async()=>{
 await seed();await assert.rejects(recovery('master',false).abort(abortReq()),/RECOVERY_NOT_AUTHORIZED/);await assert.rejects(recovery().abort(abortReq()),/STALE_RECOVERY/);
 await seed({state:'CLOSED'});await assert.rejects(recovery().abort(abortReq()),/STALE_RECOVERY/);await assertFails(sdk.updateDoc(sdk.doc(db(),rp),patch(2)));
});
test('receipt and transition must be atomic; unauthenticated and stale roles rejected',async()=>{
 await seed();await locker().lock(lockReq());const d=db();
 await assertFails(sdk.updateDoc(sdk.doc(d,rp),patch(2)));await assertFails(sdk.setDoc(sdk.doc(d,abortRef('first')),receipt()));
 for(const [uid,t,p] of [['admin',1001,'password'],['suspended',1001,'google.com'],['master',1000,'google.com'],['master',1001,'password']]){
  const x=db(uid,t,p),b=sdk.writeBatch(x);b.set(sdk.doc(x,abortRef('first')),receipt(uid));b.update(sdk.doc(x,rp),patch(2));await assertFails(b.commit());
 }
 const b=sdk.writeBatch(d);b.set(sdk.doc(d,abortRef('first')),receipt('master','bad'));b.update(sdk.doc(d,rp),patch(2));await assertFails(b.commit());
 assert.equal((await recovery().abort(abortReq())).state,'OPEN');
});
test('cancel returns same nonofficial observations to OPEN and preserves immutable receipt',async()=>{
 await seed();await locker().lock(lockReq());const d=db(),before=await get(d,rp+'/modeObservations/mode1');
 const out=await recovery().abort(abortReq());assert.equal(out.version,2);assert.equal(out.official,false);
 assert.deepEqual(await get(d,rp+'/modeObservations/mode1'),before);assert.equal((await get(d,mp)).latest_finalized_revision_id,null);
 const a=await get(d,abortRef('first'));assert.equal(a.locked_version,1);assert.equal(a.open_version,2);
 await assertFails(sdk.updateDoc(sdk.doc(d,abortRef('first')),{reason:'REVIEW_CANCELLED'}));await assertFails(sdk.deleteDoc(sdk.doc(d,abortRef('first'))));
 assert.equal((await recovery().abort(abortReq())).version,2);
});
test('old proof is invalidated by cancel; new lock requires new operation and new proof',async()=>{
 await seed();await locker().lock(lockReq());const p=proof(),old=proofReq();await p.advance({...old,expectedIndex:null});assert.equal((await p.inspect(old)).nextIndex,0);
 await recovery().abort(abortReq());await assert.rejects(p.inspect(old),/PROOF_LOCK_CHANGED/);
 await assert.rejects(locker().lock(lockReq('first',2)));
 const d=db(),store=createObservationStore({...args(),rotateSeats:null}),c=await store.connectToday(day,'WEEKEND',bindingFromSource(source,sha,[1]));
 await store.save(c,1,{counts:[0,2,0,0,0,0],expectedRevision:1,operationId:'fix'});
 await locker().lock(lockReq('second',2));const fresh=proofReq('second',3);assert.equal((await p.inspect(fresh)).nextIndex,null);
 await p.advance({...fresh,expectedIndex:null});assert.equal((await p.advance({...fresh,expectedIndex:0})).observationProofComplete,true);
 await assertFails(sdk.updateDoc(sdk.doc(d,proofRef('first')),{next_index:1,updated_at:sdk.serverTimestamp()}));
 await env.withSecurityRulesDisabled(async ctx=>{assert.equal((await get(ctx.firestore(),proofRef('first'))).next_index,0);});
 assert.equal((await locker().readLocked(lockReq('second',2))).totals.total,2);
});
test('same commit cannot cancel and mutate an observation or proof',async()=>{
 await seed();await locker().lock(lockReq());await proof().advance({...proofReq(),expectedIndex:null});const d=db();
 for(const type of ['observation','proof']){
  const b=sdk.writeBatch(d);b.set(sdk.doc(d,abortRef('first')),receipt());b.update(sdk.doc(d,rp),patch(2));
  if(type==='observation')b.update(sdk.doc(d,rp+'/modeObservations/mode1'),{counts:[0,9,0,0,0,0],revision:2,operation_id:'tamper',updated_at:sdk.serverTimestamp()});
  else b.update(sdk.doc(d,proofRef('first')),{next_index:1,updated_at:sdk.serverTimestamp()});
  await assertFails(b.commit());
 }
 assert.equal((await get(d,rp)).state,'LOCKED_REVIEW');
 assert.equal((await proof().inspect(proofReq())).nextIndex,0);
});
test('competing recovery attempts elect one actor; old finalized pointer and source drift block recovery',async()=>{
 await seed();await locker().lock(lockReq());
 const out=await Promise.allSettled([recovery().abort(abortReq()),recovery('other').abort(abortReq())]);assert.equal(out.filter(x=>x.status==='fulfilled').length,1);
 await seed();await locker().lock(lockReq());await env.withSecurityRulesDisabled(async c=>sdk.updateDoc(sdk.doc(c.firestore(),mp),{latest_finalized_revision_id:'old-closed'}));
 await assert.rejects(recovery().abort(abortReq()));assert.equal((await get(db(),rp)).state,'LOCKED_REVIEW');
 await seed();await locker().lock(lockReq());await env.withSecurityRulesDisabled(async c=>sdk.updateDoc(sdk.doc(c.firestore(),sp),{sha256:'b'.repeat(64),revision:2}));
 await assert.rejects(recovery().abort(abortReq()));assert.equal((await get(db(),rp)).state,'LOCKED_REVIEW');
});
