import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {initializeTestEnvironment,assertFails} from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import {sparkSourceActivityRulesCandidate} from './spark-source-activity-rules-candidate.mjs';
import {createSparkSourceRestoreCandidate} from '../../attendance-spark-source-restore-candidate.mjs';
import {createSparkProvisionCandidate} from '../../attendance-spark-provision-candidate.mjs';
import {createSparkCloseCandidate} from '../../attendance-spark-close-candidate.mjs';
import {createLockedReviewCandidate} from '../../attendance-locked-review-candidate.mjs';
import {createLockProofCandidate} from '../../attendance-lock-proof-candidate.mjs';
import {buildHistoricalManifestCandidate} from '../../attendance-historical-manifest-candidate.mjs';
import {bindingFromSource,createObservationStore} from '../../attendance-mode-store.mjs';
const project='demo-atasst-draft-010',day=new Date(Date.now()+9*3600000).toISOString().slice(0,10),m='meeting-'+day,r='rev-1',gp='sparkSourceActivity/current',sp='sourceImportState/current',mp='attendanceMeetings/'+m,rp=mp+'/attendanceRevisions/'+r;
let env;
const db=(u='master',auth_time=1001,provider='google.com')=>env.authenticatedContext(u,{auth_time,firebase:{sign_in_provider:provider}}).firestore();
const args=(u='master',d=db(u))=>({db:d,sdk,getUid:()=>u,sessionValid:x=>x===u,enabled:true,activityGate:true});
const get=async(d,p)=>(await sdk.getDocFromServer(sdk.doc(d,p))).data();
const raw=s=>{const payload_json=JSON.stringify(s);return {schema:s.schema,payload_json,sha256:createHash('sha256').update(payload_json).digest('hex')};};
async function seed({gate=true,active=false}={}){
 await env.clearFirestore();
 const source={schema:'atasst-private-source-v1',people:[{person_id:'p1',display_name:'Synthetic',gender:'남자',group_id:'g',group_name:'G'}],seats:['left','center','right'].map((kind,i)=>({seat_id:'s'+i,kind,label:'S'+i,source_row:1,source_col:i+1,source_col_span:1})),vehicles:[],appointments:[],meeting_dates:[{date:day,meeting_type:'WEEKEND'}]},old=raw({...source,source_note:'old'}),current=raw({...source,source_note:'current'});
 const h=await buildHistoricalManifestCandidate({batch:current,meetingDate:day,meetingType:'WEEKEND',inventoryComplete:true,groupDocs:[{id:'g',data:{group_id:'g'}}],membershipDocs:[{id:'mem',data:{membership_id:'mem',person_id:'p1',group_id:'g',valid_from:'2020-01-01',valid_to:null,revision:1}}]});
 await env.withSecurityRulesDisabled(async c=>{const d=c.firestore(),b=sdk.writeBatch(d),add=(p,v)=>b.set(sdk.doc(d,p),v);
 for(const [u,role] of [['master','MASTER_ADMIN'],['other','MASTER_ADMIN'],['admin','ADMIN']]){add('userAccounts/'+u,{role,account_status:'ACTIVE',person_id:'owner-'+u,auth_not_before:1000});add('people/owner-'+u,{is_active:true,user_account_uid:u});}
 add(sp,{sha256:current.sha256,revision:2});for(const x of [old,current])add('sourceImportBatches/'+x.sha256,x);
 if(gate)add(gp,{schema:'spark-source-activity-v1',version:0,active_meeting_id:active?m:null,active_revision_id:active?r:null});
 add('sparkDayManifests/'+day,{schema:'spark-approved-day-lab-v1',date:day,day_start:sdk.Timestamp.fromMillis(Date.parse(day+'T00:00:00+09:00')),source_revision:2,manifest_sha256:h.manifestSha,manifest:h.manifest});
 await b.commit();});
 return {source,old,current,req:{raw:old,expectedSha:current.sha256,expectedRevision:2,operationId:'restore-first',reason:'synthetic restore',confirmed:true},provision:{meetingDate:day,meetingType:'WEEKEND',selectedModes:[1],expectedSourceSha:current.sha256,expectedSourceRevision:2}};
}
before(async()=>{if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.ATASST_DRAFT_CONFIRM!==project)throw Error('DEMO_ONLY');env=await initializeTestEnvironment({projectId:project,firestore:{host:'127.0.0.1',port:8080,rules:sparkSourceActivityRulesCandidate()}});});
after(async()=>env?.cleanup());
const api=(u='master',enabled=true)=>createSparkSourceRestoreCandidate({...args(u),enabled});
async function direct(d,f){const b=sdk.writeBatch(d);b.update(sdk.doc(d,sp),{sha256:f.old.sha256,revision:3,updated_by:'master',updated_at:sdk.serverTimestamp()});b.set(sdk.doc(d,'sourceRestoreEvents/3'),{schema:'spark-source-restore-v1',previous_sha256:f.current.sha256,sha256:f.old.sha256,revision:3,actor:'master',at:sdk.serverTimestamp(),operation_id:'restore-first',reason:'synthetic restore'});return b.commit();}
test('exact immutable historical restore, monotonic revision and immutable audit',async()=>{
 const f=await seed(),d=db(),x=await api().restore(f.req);assert.equal(x.revision,3);assert.equal(x.sha256,f.old.sha256);assert((await api().restore(f.req)).replayed);assert.deepEqual(await get(d,'sourceImportBatches/'+f.current.sha256),f.current);assert.deepEqual(await get(d,'sourceImportBatches/'+f.old.sha256),f.old);
 await assertFails(sdk.deleteDoc(sdk.doc(d,'sourceRestoreEvents/3')));await assertFails(sdk.updateDoc(sdk.doc(d,'sourceRestoreEvents/3'),{reason:'altered'}));await assertFails(sdk.updateDoc(sdk.doc(d,'sourceImportBatches/'+f.old.sha256),{payload_json:'{}'}));
});
test('missing gate, active meeting, stale authorization and direct pointer-only mutation fail closed',async()=>{
 for(const opts of [{gate:false},{active:true}]){const f=await seed(opts);await assert.rejects(api().restore(f.req));await assertFails(direct(db(),f));}
 const f=await seed(),d=db();await assert.rejects(api('master',false).restore(f.req));await assert.rejects(api().restore({...f.req,confirmed:false}));
 await assertFails(sdk.updateDoc(sdk.doc(d,sp),{sha256:f.old.sha256,revision:3,updated_by:'master',updated_at:sdk.serverTimestamp()}));
 await assertFails(direct(db('master',1000),f));await assertFails(direct(db('admin',1001,'password'),f));
 await assertFails(sdk.updateDoc(sdk.doc(d,gp),{active_meeting_id:m,active_revision_id:r,version:1}));
});
test('new source import and restore blocked during OPEN/LOCKED; official close releases gate',{timeout:120000},async()=>{
 const f=await seed(),d=db(),provision=createSparkProvisionCandidate(args('master',d));const x=await provision.provision(f.provision);assert.equal(x.state,'CREATED');assert.equal((await get(d,gp)).active_meeting_id,m);
 const newBatch=raw({...f.source,source_note:'new'}),b=sdk.writeBatch(d);b.set(sdk.doc(d,'sourceImportBatches/'+newBatch.sha256),{...newBatch,created_by:'master',created_at:sdk.serverTimestamp()});b.update(sdk.doc(d,sp),{sha256:newBatch.sha256,revision:3,updated_by:'master',updated_at:sdk.serverTimestamp()});await assertFails(b.commit());
 await assertFails(direct(d,f));const store=createObservationStore(args('master',d)),ctx=await store.connectToday(day,'WEEKEND',bindingFromSource(f.source,f.current.sha256,[1]));await store.save(ctx,1,{counts:[0,1,0,0,0,0],expectedRevision:0,operationId:'save'});
 const lock=createLockedReviewCandidate(args('master',d));await lock.lock({meetingId:m,revisionId:r,operationId:'lock',expectedVersion:0});await assertFails(direct(d,f));
 const proof=createLockProofCandidate({...args('master',d),attemptScoped:true}),req={meetingId:m,revisionId:r,operationId:'lock',version:1};await proof.advance({...req,expectedIndex:null});await proof.advance({...req,expectedIndex:0});
 const closed=await createSparkCloseCandidate(args('master',d)).close({meetingId:m,revisionId:r,version:1,lockOperationId:'lock',closeOperationId:'close',acknowledgeAll:true});assert.equal(closed.totals.total,1);assert.equal((await get(d,gp)).active_meeting_id,null);
 const before=await get(d,rp);await api().restore(f.req);assert.deepEqual(await get(d,rp),before);assert.equal((await createSparkCloseCandidate(args('master',d)).readClosed({meetingId:m,revisionId:r})).totals.total,1);
});
test('provision versus restore race: exactly one mutation wins',async()=>{
 const f=await seed();const results=await Promise.allSettled([createSparkProvisionCandidate(args()).provision(f.provision),api('other').restore(f.req)]);
 assert.equal(results.filter(x=>x.status==='fulfilled').length,1);const d=db(),g=await get(d,gp),p=await get(d,sp);assert((g.active_meeting_id===m&&p.sha256===f.current.sha256)||(g.active_meeting_id===null&&p.sha256===f.old.sha256));
});
