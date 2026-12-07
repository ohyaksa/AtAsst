import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {initializeTestEnvironment,assertFails} from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import {lockProofRulesCandidate} from './lock-proof-rules-candidate.mjs';
import {createLockProofCandidate} from '../../attendance-lock-proof-candidate.mjs';
const project='demo-atasst-draft-010',m='proof-meeting',r='rev-1',rp='attendanceMeetings/'+m+'/attendanceRevisions/'+r,pp=rp+'/reviewProof/progress',sha='a'.repeat(64);
let env;
const db=(uid='master',auth_time=1001,provider='google.com')=>env.authenticatedContext(uid,{auth_time,firebase:{sign_in_provider:provider}}).firestore();
const api=(uid='master',enabled=true,d=db(uid))=>createLockProofCandidate({db:d,sdk,getUid:()=>uid,sessionValid:x=>x===uid,enabled});
const req={meetingId:m,revisionId:r,version:1,operationId:'lock-1'};
const payload=(next_index,uid='master',extra={})=>({version:1,lock_operation_id:'lock-1',source_sha256:sha,next_index,updated_by:uid,updated_at:sdk.serverTimestamp(),...extra});
const get=async(d,p)=>(await sdk.getDocFromServer(sdk.doc(d,p))).data();
async function seed({n=3,modes=[1,2,3],missing=null,aggregateMissing=null,guestMissing=null,seatWrong=false,state='LOCKED_REVIEW',marker=true,unselected=false}={}){
 await env.clearFirestore();await env.withSecurityRulesDisabled(async c=>{
  const d=c.firestore(),rows=[],add=(p,v)=>rows.push([p,v]),stamp=sdk.Timestamp.fromMillis(Date.now());
  for(const [u,role,status] of [['master','MASTER_ADMIN','ACTIVE'],['other','MASTER_ADMIN','ACTIVE'],['admin','ADMIN','ACTIVE'],['suspended','MASTER_ADMIN','SUSPENDED']]){
   add('userAccounts/'+u,{role,account_status:status,person_id:'owner-'+u,auth_not_before:1000});add('people/owner-'+u,{is_active:true,user_account_uid:u});
  }
  add(rp,{meeting_id:m,revision_id:r,revision_no:1,state,version:1,source_sha256:sha,selected_modes:modes,roster_ids:Array.from({length:n},(_,i)=>'p'+i),seat_ids:Array.from({length:300},(_,i)=>'s'+i),lock_operation_id:'lock-1',...(marker?{lock_contract:'spark-lock-v1'}:{})});
  const meta={source_sha256:sha,revision:1,operation_id:'saved',updated_by:'master',updated_at:stamp};
  for(const mode of modes){
   const path=rp+'/modeObservations/mode'+mode;
   if(aggregateMissing!==mode)add(path,{...meta,counts:mode===1?[0,n,0,0,0,0]:[0,0],...(mode!==1&&guestMissing!==mode?{guest_counts:Array(12).fill(0)}:{})});
   if(mode!==1)for(let i=0;i<n;i++){
    if(missing===mode&&i===n-1)continue;
    const status=unselected&&i===n-1?'UNSELECTED':'IN_PERSON';
    add(path+'/items/p'+i,{...meta,person_id:'p'+i,status,position_id:mode===3&&status==='IN_PERSON'?'s'+i:null});
    if(mode===3&&status==='IN_PERSON')add(path+'/seatLocks/s'+i,{source_sha256:sha,position_id:'s'+i,person_id:seatWrong&&i===n-1?'wrong':'p'+i,updated_by:'master',updated_at:stamp});
   }
  }
  for(let i=0;i<rows.length;i+=400){const b=sdk.writeBatch(d);for(const [p,v] of rows.slice(i,i+400))b.set(sdk.doc(d,p),v);await b.commit();}
 });
}
before(async()=>{if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.ATASST_DRAFT_CONFIRM!==project)throw Error('DEMO_ONLY');env=await initializeTestEnvironment({projectId:project,firestore:{host:'127.0.0.1',port:8080,rules:lockProofRulesCandidate()}});});
after(async()=>env?.cleanup());
async function next(a){const x=await a.inspect(req);return a.advance({...req,expectedIndex:x.nextIndex});}
async function finish(a){let x=await a.inspect(req);while(!x.observationProofComplete)x=await a.advance({...req,expectedIndex:x.nextIndex});return x;}
test('proof is disabled by default; OPEN and unmarked revisions reject progress',async()=>{
 await seed({state:'OPEN'});await assert.rejects(api('master',false).inspect(req),/PROOF_NOT_AUTHORIZED/);
 await assertFails(sdk.setDoc(sdk.doc(db(),pp),payload(0)));
 await seed({marker:false});await assertFails(sdk.setDoc(sdk.doc(db(),pp),payload(0)));
});
test('only fresh active MASTER can create or advance proof; no anonymous or stale session',async()=>{
 await seed();
 for(const d of [db('admin',1001,'password'),db('suspended'),db('master',1000),db('master',1001,'password'),env.unauthenticatedContext().firestore()])await assertFails(sdk.setDoc(sdk.doc(d,pp),payload(0)));
 await next(api());await assertFails(sdk.updateDoc(sdk.doc(db('master',1000),pp),payload(1)));
});
test('creation must start zero; jumps, rollback, forged binding, totals and deletion rejected',async()=>{
 await seed();const d=db();
 for(const x of [payload(1),payload(0,'master',{version:2}),payload(0,'master',{lock_operation_id:'forged'}),payload(0,'master',{source_sha256:'b'.repeat(64)}),payload(0,'master',{total:999})])await assertFails(sdk.setDoc(sdk.doc(d,pp),x));
 await next(api());await assertFails(sdk.updateDoc(sdk.doc(d,pp),payload(2)));
 await next(api());await assertFails(sdk.updateDoc(sdk.doc(d,pp),payload(0)));
 await assertFails(sdk.deleteDoc(sdk.doc(d,pp)));
 assert.equal((await get(d,pp)).next_index,1);
});
test('each selected aggregate and explicit guest categories are required',async()=>{
 for(const options of [{aggregateMissing:1},{aggregateMissing:2},{aggregateMissing:3},{guestMissing:2},{guestMissing:3}]){
  await seed(options);const a=api();await next(a);const blocked=({1:0,2:1,3:4})[options.aggregateMissing??options.guestMissing];for(let i=0;i<blocked;i++)await next(a);await assert.rejects(next(a));assert.equal((await a.inspect(req)).nextIndex,blocked);
 }
});
test('missing, unselected and inconsistent seat rows cannot pass last manifest index',async()=>{
 for(const options of [{missing:2},{missing:3},{unselected:true},{seatWrong:true}]){
  await seed({n:3,...options});const a=api();for(let i=0;i<10;i++)await next(a);
  await assert.rejects(next(a));const x=await a.inspect(req);assert.equal(x.nextIndex,9);assert.equal(x.observationProofComplete,false);
 }
});
test('two devices contend for one index; resume from server progress without skipping',async()=>{
 await seed();const a=api(),b=api('other');await next(a);
 const both=await Promise.allSettled([a.advance({...req,expectedIndex:0}),b.advance({...req,expectedIndex:0})]);assert.equal(both.filter(x=>x.status==='fulfilled').length,1);
 assert.equal((await b.inspect(req)).nextIndex,1);await assert.rejects(a.advance({...req,expectedIndex:0}),/STALE_PROOF_INDEX/);
 const done=await finish(b);assert.equal(done.observationProofComplete,true);assert.equal(done.official,false);
});
test('all seven combinations, mode1 does not fabricate person verification',async()=>{
 for(const modes of [[1],[2],[3],[1,2],[1,3],[2,3],[1,2,3]]){
  await seed({n:3,modes});const x=await finish(api());assert.equal(x.totalSteps,modes.reduce((n,mode)=>n+(mode===1?1:3),0)+(modes.some(n=>n!==1)?3:0));assert.equal(x.nextIndex,x.totalSteps);assert.equal(x.official,false);
  await assertFails(sdk.updateDoc(sdk.doc(db(),pp),payload(x.totalSteps+1)));
 }
});
test('100-person full three-mode proof, no official summary or CLOSED writes',{timeout:120000},async()=>{
 await seed({n:100});const a=api();const x=await finish(a);assert.equal(x.nextIndex,107);assert.equal(x.observationProofComplete,true);assert.equal(x.official,false);
 await assertFails(sdk.updateDoc(sdk.doc(db(),rp),{state:'CLOSED',finalized_summary:{total:100}}));
 assert.equal((await get(db(),rp)).state,'LOCKED_REVIEW');
});
test('80-person incomplete final row blocks completion without losing progress',{timeout:120000},async()=>{
 await seed({n:80,missing:3});const a=api();await assert.rejects(finish(a));const x=await a.inspect(req);assert.equal(x.nextIndex,86);assert.equal(x.totalSteps,87);assert.equal(x.observationProofComplete,false);
});
test('150-person expansion with 300-seat manifest verifies without arbitrary totals',{timeout:120000},async()=>{
 await seed({n:150});const x=await finish(api());assert.equal(x.nextIndex,157);assert.equal(x.observationProofComplete,true);assert.equal(x.official,false);
});

test('malformed or mismatched guest category values cannot advance guest proof',async()=>{
 for(const detail of [{index:0,value:-1},{index:11,value:1},{index:8,value:10000},{index:3,value:'0'}]){
  await seed({modes:[2]});await env.withSecurityRulesDisabled(async ctx=>{const g=Array(12).fill(0);g[detail.index]=detail.value;await sdk.updateDoc(sdk.doc(ctx.firestore(),rp+'/modeObservations/mode2'),{guest_counts:g});});
  const a=api();await next(a);await next(a);if(detail.index%2===1)await next(a);await assert.rejects(next(a));assert.equal((await a.inspect(req)).observationProofComplete,false);
 }
});
