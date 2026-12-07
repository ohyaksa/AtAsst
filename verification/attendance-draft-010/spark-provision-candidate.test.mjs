import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {initializeTestEnvironment,assertFails} from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import {sparkProvisionRulesCandidate} from './spark-provision-rules-candidate.mjs';
import {createSparkProvisionCandidate} from '../../attendance-spark-provision-candidate.mjs';
import {buildHistoricalManifestCandidate} from '../../attendance-historical-manifest-candidate.mjs';
import {bindingFromSource,createObservationStore} from '../../attendance-mode-store.mjs';
import {createLockedReviewCandidate} from '../../attendance-locked-review-candidate.mjs';
import {createLockProofCandidate} from '../../attendance-lock-proof-candidate.mjs';
const project='demo-atasst-draft-010',today=new Date(Date.now()+9*3600000).toISOString().slice(0,10),type='WEEKEND';
let env;
const db=(uid='master',auth_time=1001,provider='google.com')=>env.authenticatedContext(uid,{auth_time,firebase:{sign_in_provider:provider}}).firestore();
const args=(uid='master',d=db(uid),enabled=true)=>({db:d,sdk,getUid:()=>uid,sessionValid:x=>x===uid,enabled});
const api=(u='master',enabled=true)=>createSparkProvisionCandidate(args(u,db(u),enabled));
const refs=day=>{const m='meeting-'+day;return ['attendanceMeetings/'+m,'attendanceMeetings/'+m+'/attendanceRevisions/rev-1','attendanceMeetingDays/'+day];};
async function seed({n=100,day=today,anchor=true,drift=false,partial=false,damaged=false}={}){
 await env.clearFirestore();
 const source={schema:'atasst-private-source-v1',people:Array.from({length:n},(_,i)=>({person_id:'p'+i,display_name:'합성 '+i,gender:'남자',group_id:'g',group_name:'synthetic'})),seats:Array.from({length:300},(_,i)=>({seat_id:'s'+i,kind:['left','center','right'][i%3],label:'S'+i,source_row:1+Math.floor(i/100),source_col:1+i%100,source_col_span:1})),vehicles:[],appointments:[],meeting_dates:[{date:day,meeting_type:type}]};
 const payload_json=JSON.stringify(source),sha=createHash('sha256').update(payload_json).digest('hex'),batch={schema:source.schema,sha256:sha,payload_json};
 const manifest=await buildHistoricalManifestCandidate({batch,meetingDate:day,meetingType:type,inventoryComplete:true,groupDocs:[{id:'g',data:{group_id:'g'}}],membershipDocs:source.people.map(p=>({id:p.person_id+'-m',data:{membership_id:p.person_id+'-m',person_id:p.person_id,group_id:'g',valid_from:'2020-01-01',valid_to:null,revision:1}}))});
 const a={schema:'spark-approved-day-lab-v1',date:day,day_start:sdk.Timestamp.fromMillis(Date.parse(day+'T00:00:00+09:00')),source_revision:1,manifest_sha256:manifest.manifestSha,manifest:manifest.manifest};
 const m='meeting-'+day,meeting={meeting_id:m,meeting_date:day,meeting_type:type,active_revision_id:'rev-1',pending_revision_id:null,latest_finalized_revision_id:null},
 revision={meeting_id:m,revision_id:'rev-1',revision_no:1,state:'OPEN',version:0,item_document_count:0,source_sha256:sha,roster_ids:a.manifest.roster_ids,seat_ids:a.manifest.seat_ids,selected_modes:[1],lock_contract:'spark-lock-v1',approved_manifest_sha256:a.manifest_sha256,approved_manifest_day:day},
 pointer={date:day,meeting_type:type,source_sha256:sha,meeting_id:m,revision_id:'rev-1'};
 await env.withSecurityRulesDisabled(async c=>{
  const d=c.firestore(),b=sdk.writeBatch(d),add=(p,x)=>b.set(sdk.doc(d,p),x);
  for(const [uid,role,status] of [['master','MASTER_ADMIN','ACTIVE'],['other','MASTER_ADMIN','ACTIVE'],['admin','ADMIN','ACTIVE'],['suspended','MASTER_ADMIN','SUSPENDED']]){
   add('userAccounts/'+uid,{role,account_status:status,person_id:'owner-'+uid,auth_not_before:1000});add('people/owner-'+uid,{is_active:true,user_account_uid:uid});
  }
  add('sourceImportState/current',{sha256:sha,revision:drift?2:1});
  add('sourceImportBatches/'+sha,damaged?{...batch,payload_json:payload_json+' '}:batch);
  if(anchor)add('sparkDayManifests/'+day,a);
  if(partial)add(refs(day)[0],meeting);
  await b.commit();
 });
 return {req:{meetingDate:day,meetingType:type,selectedModes:[1],expectedSourceSha:sha,expectedSourceRevision:1},source,sha,a,rows:[meeting,revision,pointer]};
}
before(async()=>{if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.ATASST_DRAFT_CONFIRM!==project)throw Error('DEMO_ONLY');env=await initializeTestEnvironment({projectId:project,firestore:{host:'127.0.0.1',port:8080,rules:sparkProvisionRulesCandidate()}});});
after(async()=>env?.cleanup());
async function direct(d,f,rows=f.rows,paths=refs(f.req.meetingDate)){const b=sdk.writeBatch(d);rows.forEach((x,i)=>b.set(sdk.doc(d,paths[i]),x));return b.commit();}
async function empty(day=today){await env.withSecurityRulesDisabled(async c=>{for(const path of refs(day))assert.equal((await sdk.getDocFromServer(sdk.doc(c.firestore(),path))).exists(),false);});}
test('protected anchor absent or disabled candidate fails closed; no client anchor creation',async()=>{
 const f=await seed({anchor:false});await assert.rejects(api('master',false).provision(f.req),/PROVISION_NOT_AUTHORIZED/);await assert.rejects(api().provision(f.req),/APPROVED_DAY_REQUIRED/);
 await assertFails(sdk.setDoc(sdk.doc(db(),'sparkDayManifests/'+today),f.a));await assertFails(direct(db(),f));await empty();
});
test('80/100/150 protected manifests provision exact initial records and retain original order',{timeout:120000},async()=>{
 for(const n of [80,100,150]){
  const f=await seed({n});const x=await api().provision(f.req);assert.equal(x.state,'CREATED');assert.equal(x.personCount,n);assert.equal(x.seatCount,300);assert.equal(x.official,false);
  assert.equal((await api().provision(f.req)).state,'EXISTS');
  const v=(await sdk.getDocFromServer(sdk.doc(db(),refs(today)[1]))).data();
  assert.deepEqual(v.roster_ids,f.a.manifest.roster_ids);assert.deepEqual(v.seat_ids,f.a.manifest.seat_ids);assert.equal(v.approved_manifest_sha256,f.a.manifest_sha256);
 }
});
test('only a fresh active MASTER can create a complete bundle',async()=>{
 const f=await seed();for(const d of [db('admin',1001,'password'),db('suspended'),db('master',1000),db('master',1001,'password'),env.unauthenticatedContext().firestore()])await assertFails(direct(d,f));await empty();
});
test('truncated, reordered, substituted or forged revision and alternate meeting ID rejected',async()=>{
 const f=await seed();const v=f.rows[1];
 for(const patch of [{roster_ids:v.roster_ids.slice(1)},{roster_ids:[...v.roster_ids].reverse()},{seat_ids:[]},{approved_manifest_sha256:'b'.repeat(64)},{selected_modes:[1,1]},{state:'CLOSED'},{finalized_summary:{total:1}}]){
  await assertFails(direct(db(),f,[f.rows[0],{...v,...patch},f.rows[2]]));await empty();
 }
 await assertFails(direct(db(),f,f.rows,['attendanceMeetings/alternate','attendanceMeetings/alternate/attendanceRevisions/rev-1',refs(today)[2]]));
});
test('partial creates and preexisting partial record cannot be repaired by browser',async()=>{
 let f=await seed();await assertFails(sdk.setDoc(sdk.doc(db(),refs(today)[0]),f.rows[0]));
 const b=sdk.writeBatch(db());b.set(sdk.doc(db(),refs(today)[0]),f.rows[0]);b.set(sdk.doc(db(),refs(today)[1]),f.rows[1]);await assertFails(b.commit());await empty();
 f=await seed({partial:true});await assert.rejects(api().provision(f.req),/EXISTING_MEETING_CONFLICT/);
 const c=sdk.writeBatch(db());c.set(sdk.doc(db(),refs(today)[1]),f.rows[1]);c.set(sdk.doc(db(),refs(today)[2]),f.rows[2]);await assertFails(c.commit());
});
test('server-time KST date window and stale source revision enforced; tampered batch client rejects',async()=>{
 const tomorrow=new Date(Date.parse(today+'T00:00:00Z')+86400000).toISOString().slice(0,10);
 let f=await seed({day:tomorrow});await assertFails(direct(db(),f));await empty(tomorrow);
 f=await seed({drift:true});await assertFails(direct(db(),f));await assert.rejects(api().provision(f.req),/STALE_SOURCE_POINTER/);
 f=await seed({damaged:true});await assert.rejects(api().provision(f.req));await empty();
});
test('protected manifest remains immutable and concurrent provisioning creates one bundle',async()=>{
 const f=await seed();const d=db();await assertFails(sdk.updateDoc(sdk.doc(d,'sparkDayManifests/'+today),{source_revision:2}));await assertFails(sdk.deleteDoc(sdk.doc(d,'sparkDayManifests/'+today)));
 const out=await Promise.all([api().provision(f.req),api('other').provision(f.req)]);assert.deepEqual(out.map(x=>x.state).sort(),['CREATED','EXISTS']);
});
test('newly provisioned record connects to existing save, lock, and attempt-scoped proof',async()=>{
 const f=await seed({n:80});const x=await api().provision(f.req),d=db();
 const store=createObservationStore(args('master',d)),c=await store.connectToday(today,type,bindingFromSource(f.source,f.sha,[1]));
 await store.save(c,1,{counts:[0,80,0,0,0,0],expectedRevision:0,operationId:'save'});
 const locker=createLockedReviewCandidate(args('master',d));await locker.lock({meetingId:x.meetingId,revisionId:x.revisionId,operationId:'first',expectedVersion:0});
 const p=createLockProofCandidate({...args('master',d),attemptScoped:true}),req={meetingId:x.meetingId,revisionId:x.revisionId,operationId:'first',version:1};
 await p.advance({...req,expectedIndex:null});assert.equal((await p.advance({...req,expectedIndex:0})).observationProofComplete,true);
 assert.equal((await locker.readLocked(req)).totals.total,80);await assertFails(sdk.updateDoc(sdk.doc(d,refs(today)[1]),{state:'CLOSED'}));
});
