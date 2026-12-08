import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {initializeTestEnvironment,assertFails} from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import {sparkReopenRecoveryRulesCandidate} from './spark-reopen-recovery-rules-candidate.mjs';
import {createLockRecoveryCandidate} from '../../attendance-lock-recovery-candidate.mjs';
import {bindingFromSource,createObservationStore} from '../../attendance-mode-store.mjs';
import {createSparkHistoricalCopyCandidate} from '../../attendance-spark-historical-copy-candidate.mjs';
import {createSparkCloseCandidate} from '../../attendance-spark-close-candidate.mjs';
import {createLockedReviewCandidate} from '../../attendance-locked-review-candidate.mjs';
import {createLockProofCandidate} from '../../attendance-lock-proof-candidate.mjs';
import {buildHistoricalManifestCandidate} from '../../attendance-historical-manifest-candidate.mjs';
import {createClosedStatsReader} from '../../closed-stats-ui.mjs';
import {projectSparkClosed} from '../../attendance-spark-statistics-candidate.mjs';
const project='demo-atasst-draft-010',day='2026-12-07',m='meeting-'+day,r='rev-1',mp='attendanceMeetings/'+m,rp=mp+'/attendanceRevisions/'+r,op='lock-first';
let env;
const db=(uid='master',auth_time=1001,provider='google.com')=>env.authenticatedContext(uid,{auth_time,firebase:{sign_in_provider:provider}}).firestore();
const args=(u='master',d=db(u),enabled=true)=>({db:d,sdk,getUid:()=>u,sessionValid:x=>x===u,enabled});
const api=(u='master',enabled=true)=>createSparkCloseCandidate({...args(u,db(u),enabled),activityGate:true,historicalCorrection:true});
const req=(u='close-first')=>({meetingId:m,revisionId:r,version:1,lockOperationId:op,closeOperationId:u,acknowledgeAll:true});
const proofReq={meetingId:m,revisionId:r,version:1,operationId:op};
const get=async(d,p)=>(await sdk.getDocFromServer(sdk.doc(d,p))).data();
const patch=(u='master',operation='close-first')=>({state:'CLOSED',version:2,official_contract:'spark-locked-v1',closed_at:sdk.serverTimestamp(),closed_by:u,close_operation_id:operation,review_decision:'ACKNOWLEDGE_ALL_LOCKED_EVIDENCE'});
async function seed({n=3,modes=[1,2,3],missing=false,anchor=true,disagree=false,marker=true,guest=0}={}){
 await env.clearFirestore();
 const source={schema:'atasst-private-source-v1',people:Array.from({length:n},(_,i)=>({person_id:'p'+i,display_name:'Synthetic '+i,gender:'남자',group_id:'g-new',group_name:'new'})),seats:Array.from({length:300},(_,i)=>({seat_id:'s'+i,kind:['left','center','right'][i%3],label:'S'+i,source_row:1+Math.floor(i/100),source_col:1+i%100,source_col_span:1})),vehicles:[],appointments:[],meeting_dates:[{date:day,meeting_type:'WEEKEND'}]};
 const payload_json=JSON.stringify(source),sha=createHash('sha256').update(payload_json).digest('hex'),batch={schema:source.schema,sha256:sha,payload_json};
 const h=await buildHistoricalManifestCandidate({batch,meetingDate:day,meetingType:'WEEKEND',inventoryComplete:true,groupDocs:[{id:'g-old',data:{group_id:'g-old'}}],membershipDocs:source.people.map(p=>({id:p.person_id+'-h',data:{membership_id:p.person_id+'-h',person_id:p.person_id,group_id:'g-old',valid_from:'2020-01-01',valid_to:null,revision:1}}))});
 const a={schema:'spark-approved-day-lab-v1',date:day,day_start:sdk.Timestamp.fromMillis(Date.parse(day+'T00:00:00+09:00')),source_revision:1,manifest_sha256:h.manifestSha,manifest:h.manifest};
 await env.withSecurityRulesDisabled(async c=>{
  const d=c.firestore(),rows=[],add=(p,v)=>rows.push([p,v]),stamp=sdk.Timestamp.fromMillis(Date.now());
  for(const [uid,role,status] of [['master','MASTER_ADMIN','ACTIVE'],['other','MASTER_ADMIN','ACTIVE'],['admin','ADMIN','ACTIVE'],['suspended','MASTER_ADMIN','SUSPENDED']]){
   add('userAccounts/'+uid,{role,account_status:status,person_id:'owner-'+uid,auth_not_before:1000});add('people/owner-'+uid,{is_active:true,user_account_uid:uid});
  }
  add('sparkSourceActivity/current',{schema:'spark-source-activity-v1',version:1,active_meeting_id:m,active_revision_id:r});add('sourceImportState/current',{sha256:sha,revision:1});add('sourceImportBatches/'+sha,batch);
  if(anchor)add('sparkDayManifests/'+day,a);
  add(mp,{meeting_id:m,meeting_date:day,meeting_type:'WEEKEND',active_revision_id:r,pending_revision_id:null,latest_finalized_revision_id:null});
  add('attendanceMeetingDays/'+day,{date:day,meeting_type:'WEEKEND',source_sha256:sha,meeting_id:m,revision_id:r});
  add(rp,{meeting_id:m,revision_id:r,revision_no:1,state:'LOCKED_REVIEW',version:1,item_document_count:0,source_sha256:sha,roster_ids:h.manifest.roster_ids,seat_ids:h.manifest.seat_ids,selected_modes:modes,lock_operation_id:op,locked_by:'master',locked_at:stamp,...(marker?{lock_contract:'spark-lock-v1',approved_manifest_sha256:h.manifestSha,approved_manifest_day:day}:{})});
  const meta={source_sha256:sha,revision:1,operation_id:'saved',updated_by:'master',updated_at:stamp};
  for(const mode of modes){
   const p=rp+'/modeObservations/mode'+mode,counts=[0,0,0,0,0,0];for(let i=0;i<n;i++)counts[1+i%3]++;counts[4]+=guest;if(disagree)counts[1]++;
   add(p,{...meta,counts:mode===1?counts:[guest,0],...(mode!==1?{guest_counts:[guest,...Array(11).fill(0)]}:{})});
   if(mode!==1)for(let i=0;i<n;i++){
    if(missing&&i===n-1)continue;
    const status=disagree&&mode===2&&i===0?'ZOOM':'IN_PERSON',position_id=mode===3?'s'+i:null;
    add(p+'/items/p'+i,{...meta,person_id:'p'+i,status,position_id});
    if(mode===3)add(p+'/seatLocks/s'+i,{source_sha256:sha,position_id:'s'+i,person_id:'p'+i,updated_by:'master',updated_at:stamp});
   }
  }
  for(let i=0;i<rows.length;i+=400){const b=sdk.writeBatch(d);for(const [p,v] of rows.slice(i,i+400))b.set(sdk.doc(d,p),v);await b.commit();}
 });
 return {sha,a};
}
before(async()=>{if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.ATASST_DRAFT_CONFIRM!==project)throw Error('DEMO_ONLY');env=await initializeTestEnvironment({projectId:project,firestore:{host:'127.0.0.1',port:8080,rules:sparkReopenRecoveryRulesCandidate()}});});
after(async()=>env?.cleanup());
async function finish(){const p=createLockProofCandidate({...args(),attemptScoped:true});let x=await p.inspect(proofReq);while(!x.observationProofComplete)x=await p.advance({...proofReq,expectedIndex:x.nextIndex});return x;}
async function direct(d,change=patch(),pointer={latest_finalized_revision_id:r}){const b=sdk.writeBatch(d);b.update(sdk.doc(d,rp),change);b.update(sdk.doc(d,mp),pointer);return b.commit();}

const target='rev-2',jobPath=mp+'/attendanceRevisions/'+target+'/reopenCopy/current',targetPath=mp+'/attendanceRevisions/'+target,request={meetingId:m,sourceRevisionId:r,targetRevisionId:target,operationId:'reopen-first',confirmed:true},copyReq={meetingId:m,revisionId:target,operationId:'reopen-first'};
const copier=(u='master',enabled=true)=>createSparkHistoricalCopyCandidate({...args(u,db(u),enabled),attemptTracking:true});
async function closed(modes=[1,2,3]){
 const f=await seed({modes,n:3,guest:2});await finish();const e=await api().close(req());assert.equal(e.totals.total,5);return f;
}
test('actual CLOSED proof with all modes reopens copy using old roster after new source version; exact observations and seat locks preserved',async()=>{
 const f=await closed(),d=db(),old=await get(d,rp),raw=await get(d,'sourceImportBatches/'+f.sha),newData=JSON.parse(raw.payload_json);newData.people[0].display_name='Changed current name';const payload_json=JSON.stringify(newData),sha256=createHash('sha256').update(payload_json).digest('hex');
 const b=sdk.writeBatch(d);b.set(sdk.doc(d,'sourceImportBatches/'+sha256),{schema:raw.schema,sha256,payload_json,created_by:'master',created_at:sdk.serverTimestamp()});b.update(sdk.doc(d,'sourceImportState/current'),{sha256,revision:2,updated_by:'master',updated_at:sdk.serverTimestamp()});await b.commit();
 let x=await copier().begin(request);assert.equal(x.total,9);assert.equal(x.nextIndex,0);assert.equal((await copier().begin(request)).nextIndex,0);assert.equal((await get(d,targetPath)).source_sha256,f.sha);
 while(!x.copyComplete)x=await copier().advance({...copyReq,expectedIndex:x.nextIndex});
 assert.equal(x.nextIndex,9);assert.equal(x.activationAllowed,false);assert.deepEqual(await get(d,rp),old);
 for(const mode of [1,2,3]){const p='/modeObservations/mode'+mode;assert.deepEqual(await get(d,targetPath+p),await get(d,rp+p));if(mode!==1)for(let i=0;i<3;i++)assert.deepEqual(await get(d,targetPath+p+'/items/p'+i),await get(d,rp+p+'/items/p'+i));}
 for(let i=0;i<3;i++)assert.deepEqual(await get(d,targetPath+'/modeObservations/mode3/seatLocks/s'+i),await get(d,rp+'/modeObservations/mode3/seatLocks/s'+i));
 assert.equal((await get(d,mp)).latest_finalized_revision_id,r);assert.equal((await get(d,mp)).pending_revision_id,target);assert.equal((await get(d,'sparkSourceActivity/current')).active_revision_id,target);
 assert.equal((await api().readClosed(req())).rows[0].display_name,'Synthetic 0');
 await assertFails(sdk.updateDoc(sdk.doc(d,targetPath),{state:'OPEN'}));
});
test('cursor skipping, altered or partial copy, unauthorized begin and conflicting operation fail closed',async()=>{
 await closed([1]);const d=db();await assert.rejects(copier('master',false).begin(request));await assert.rejects(copier('admin').begin(request));await assert.rejects(copier().begin({...request,confirmed:false}));
 await copier().begin(request);await assert.rejects(copier().begin({...request,operationId:'different'}));
 await assertFails(sdk.updateDoc(sdk.doc(d,jobPath),{next_index:1,updated_by:'master',updated_at:sdk.serverTimestamp()}));
 const mode=targetPath+'/modeObservations/mode1',src=await get(d,rp+'/modeObservations/mode1');
 await assertFails(sdk.setDoc(sdk.doc(d,mode),src));const b=sdk.writeBatch(d);b.set(sdk.doc(d,mode),{...src,counts:[0,999,0,0,0,0]});b.update(sdk.doc(d,jobPath),{next_index:1,updated_by:'master',updated_at:sdk.serverTimestamp()});await assertFails(b.commit());
 assert.equal((await copier().inspect(copyReq)).nextIndex,0);assert((await copier().advance({...copyReq,expectedIndex:0})).copyComplete);
 await assert.rejects(copier().advance({...copyReq,expectedIndex:0}),/STALE_REOPEN_CURSOR/);
});

test('complete copy activates atomically, old official stays visible, correction locks/aborts/relocks/recloses with original membership and source',async()=>{
 const f=await closed(),d=db(),old=await get(d,rp),raw=await get(d,'sourceImportBatches/'+f.sha),original=JSON.parse(raw.payload_json),changed=JSON.parse(raw.payload_json);changed.people[0].display_name='Current name';
 const payload_json=JSON.stringify(changed),sha256=createHash('sha256').update(payload_json).digest('hex'),b=sdk.writeBatch(d);
 b.set(sdk.doc(d,'sourceImportBatches/'+sha256),{schema:raw.schema,sha256,payload_json,created_by:'master',created_at:sdk.serverTimestamp()});b.update(sdk.doc(d,'sourceImportState/current'),{sha256,revision:2,updated_by:'master',updated_at:sdk.serverTimestamp()});await b.commit();
 let x=await copier().begin(request);const activate={...copyReq,activationId:'activate-one',confirmed:true};
 await assert.rejects(copier().activate(activate),/REOPEN_COPY_INCOMPLETE/);
 while(!x.copyComplete)x=await copier().advance({...copyReq,expectedIndex:x.nextIndex});
 await assertFails(sdk.updateDoc(sdk.doc(d,targetPath),{state:'OPEN',version:1,activation_operation_id:'fake',activated_by:'master',activated_at:sdk.serverTimestamp()}));
 assert.equal((await copier().activate(activate)).state,'OPEN');assert((await copier().activate(activate)).replayed);
 assert.equal((await get(d,mp)).latest_finalized_revision_id,r);assert.equal((await api().readClosed(req())).totals.total,5);
 assert.equal((await get(d,'attendanceMeetingDays/'+day)).revision_id,target);
 const store=createObservationStore(args('master',d)),ctx=await store.connect(m,target,bindingFromSource(original,f.sha,[1,2,3]));
 await store.save(ctx,3,{personId:'p0',value:'ABSENT',expectedRevision:1,operationId:'correction-1'});
 const lock=createLockedReviewCandidate(args('master',d));await lock.lock({meetingId:m,revisionId:target,operationId:'review-cancel',expectedVersion:1});
 const recovery=createLockRecoveryCandidate(args('master',d));await recovery.abort({meetingId:m,revisionId:target,operationId:'review-cancel',version:2,reason:'REVIEW_CANCELLED'});
 await lock.lock({meetingId:m,revisionId:target,operationId:'review-correct',expectedVersion:3});
 const p=createLockProofCandidate({...args('master',d),attemptScoped:true}),q={meetingId:m,revisionId:target,version:4,operationId:'review-correct'};let z=await p.inspect(q);while(!z.observationProofComplete)z=await p.advance({...q,expectedIndex:z.nextIndex});
 const out=await api().close({meetingId:m,revisionId:target,version:4,lockOperationId:'review-correct',closeOperationId:'reclose',acknowledgeAll:true});
 assert.equal(out.official,true);assert.equal(out.totals.total,4);assert.equal(out.rows[0].status,'ABSENT');assert.equal(out.rows[0].display_name,'Synthetic 0');assert.equal(out.rows[0].group_id_at_meeting,'g-old');
 assert.deepEqual(await get(d,rp),old);assert.equal((await get(d,mp)).latest_finalized_revision_id,target);assert.equal((await get(d,'sparkSourceActivity/current')).active_meeting_id,null);assert.equal((await get(d,'sourceImportState/current')).sha256,sha256);
 await env.withSecurityRulesDisabled(async c=>assert.equal((await get(c.firestore(),rp+'/modeObservations/mode3/items/p0')).status,'IN_PERSON'));
 const stats=createClosedStatsReader({db:d,sdk,authorized:()=>true,sparkReader:api()});const report=await stats.period({from:'2026-12-01',to:'2026-12-31'});assert.equal(report.total,4);assert.equal(report.meetingCount,1);
});
test('competing activation attempts elect one exact operation and prior official stays intact',async()=>{
 await closed([1]);let x=await copier().begin(request);x=await copier().advance({...copyReq,expectedIndex:x.nextIndex});assert(x.copyComplete);
 const a={...copyReq,confirmed:true,activationId:'a'},b={...copyReq,confirmed:true,activationId:'b'};
 const result=await Promise.allSettled([copier().activate(a),copier('other').activate(b)]);assert.equal(result.filter(x=>x.status==='fulfilled').length,1);assert.equal((await get(db(),mp)).latest_finalized_revision_id,r);
});

const abandonReq={...copyReq,abandonId:'cancel-one',expectedVersion:0,reason:'USER_CANCELLED',confirmed:true};
test('abandon partial copy keeps immutable draft, releases gate and next attempt uses new revision ID',async()=>{
 await closed();let x=await copier().begin(request);x=await copier().advance({...copyReq,expectedIndex:x.nextIndex});assert.equal(x.nextIndex,1);
 const d=db(),old=await get(d,rp),copyRow=await get(d,targetPath+'/modeObservations/mode1');
 await assertFails(sdk.updateDoc(sdk.doc(d,targetPath),{state:'ABANDONED',version:1}));
 assert.equal((await copier().abandon(abandonReq)).state,'ABANDONED');assert((await copier().abandon(abandonReq)).replayed);
 assert.deepEqual(await get(d,rp),old);assert.equal((await get(d,mp)).latest_finalized_revision_id,r);assert.equal((await get(d,'sparkSourceActivity/current')).active_meeting_id,null);
 await assert.rejects(copier().advance({...copyReq,expectedIndex:1}));await assert.rejects(copier().begin(request));
 await env.withSecurityRulesDisabled(async c=>assert.deepEqual(await get(c.firestore(),targetPath+'/modeObservations/mode1'),copyRow));
 const req3={...request,targetRevisionId:'rev-3',operationId:'reopen-second'};
 assert.equal((await copier().begin(req3)).nextIndex,0);
 assert.equal((await get(d,mp)).latest_attempt_revision_id,'rev-3');
 assert.equal((await get(d,targetPath)).state,'ABANDONED');
});
test('abandon activated and locked corrections restores date pointer and prior official statistics',async()=>{
 for(const locked of [false,true]){
  await closed([1]);let x=await copier().begin(request);x=await copier().advance({...copyReq,expectedIndex:x.nextIndex});await copier().activate({...copyReq,activationId:'activate',confirmed:true});
  const d=db(),store=createObservationStore(args('master',d)),raw=await get(d,'sourceImportBatches/'+(await get(d,rp)).source_sha256),ctx=await store.connect(m,target,bindingFromSource(JSON.parse(raw.payload_json),raw.sha256,[1]));
  await store.save(ctx,1,{counts:[0,9,0,0,0,0],expectedRevision:1,operationId:'edit'});
  if(locked)await createLockedReviewCandidate(args('master',d)).lock({meetingId:m,revisionId:target,operationId:'lock-edit',expectedVersion:1});
  const old=await get(d,rp);
  await copier().abandon({...abandonReq,expectedVersion:locked?2:1});
  assert.deepEqual(await get(d,rp),old);assert.equal((await get(d,'attendanceMeetingDays/'+day)).revision_id,r);assert.equal((await get(d,mp)).active_revision_id,r);assert.equal((await api().readClosed(req())).totals.total,5);
  await env.withSecurityRulesDisabled(async c=>assert.deepEqual((await get(c.firestore(),targetPath+'/modeObservations/mode1')).counts,[0,9,0,0,0,0]));
  await assert.rejects(store.save(ctx,1,{counts:[0,2,0,0,0,0],expectedRevision:2,operationId:'late'}));
 }
});
