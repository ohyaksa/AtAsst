import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {initializeTestEnvironment,assertFails} from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import {attendanceMembershipAuthorityRulesCandidate} from './attendance-membership-authority-rules-candidate.mjs';
import {createAttendanceLifecycleWorkflow} from '../../attendance-lifecycle-workflow-candidate.mjs';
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
before(async()=>{if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.ATASST_DRAFT_CONFIRM!==project)throw Error('DEMO_ONLY');env=await initializeTestEnvironment({projectId:project,firestore:{host:'127.0.0.1',port:8080,rules:attendanceMembershipAuthorityRulesCandidate()}});});
after(async()=>env?.cleanup());

function flow(d=db(),{enabled=true,uid='master',canMutate=()=>true,same=()=>true}={}){
 let n=0;return createAttendanceLifecycleWorkflow({db:d,sdk,enabled,session:()=>({uid,same}),canMutate,operationId:()=> 'lifecycle-'+(++n)});
}
async function proof(f,s){let p;do{p=await f.advanceProof(s,{steps:4});}while(!p.observationProofComplete);return p;}
test('real Rules: review, bounded proof, explicit official close, restart and exact historical correction',async()=>{
 const original=await seed({n:3,guest:2}),d=db(),f=flow(d);
 let s=await f.inspect(day);assert.equal(s.state,'LOCKED_REVIEW');
 let v=await f.review(s);assert.equal(v.evidence.totals.total,5);assert.equal(v.official,false);
 await assert.rejects(f.close(s,{token:v.token,confirmed:true}),/PROOF_INCOMPLETE/);
 assert.equal(f.current().uncertain,true);await f.inspect(day);
 v=await f.review(s);await proof(f,s);
 const out=await f.close(s,{token:v.token,confirmed:true});assert.equal(out.official,true);assert.equal(out.totals.total,5);
 const old=await get(d,rp);
 s=await f.inspect(day);assert.equal(s.state,'CLOSED');
 // source changes after official close; historical edit must still use pinned source.
 const raw=await get(d,'sourceImportBatches/'+original.sha),next=JSON.parse(raw.payload_json);next.people[0].display_name='Changed current name';
 const payload_json=JSON.stringify(next),sha256=createHash('sha256').update(payload_json).digest('hex'),b=sdk.writeBatch(d);
 b.set(sdk.doc(d,'sourceImportBatches/'+sha256),{schema:raw.schema,sha256,payload_json,created_by:'master',created_at:sdk.serverTimestamp()});b.update(sdk.doc(d,'sourceImportState/current'),{sha256,revision:2,updated_by:'master',updated_at:sdk.serverTimestamp()});await b.commit();
 s=await f.beginReopen(s,{confirmed:true});assert.equal(s.state,'COPY_IN_PROGRESS');assert.equal((await f.readOfficial(day)).totals.total,5);
 const first=await f.advanceCopy(s,{steps:2});assert.equal(first.nextIndex,2);f.clear();
 const fresh=flow(d);s=await fresh.inspect(day);let p=await fresh.advanceCopy(s,{steps:2});assert.equal(p.nextIndex,4);
 while(!p.copyComplete)p=await fresh.advanceCopy(s,{steps:4});
 s=await fresh.activateCopy(s,{confirmed:true});assert.equal(s.state,'OPEN');
 const pinned=await fresh.pinnedInput(s);assert.equal(pinned.source.people[0].display_name,'Synthetic 0');assert.equal(pinned.sourceSha,original.sha);
 const store=createObservationStore(args('master',d)),ctx=await store.connect(s.meetingId,s.revisionId,bindingFromSource(pinned.source,pinned.sourceSha,s.selectedModes));
 await store.save(ctx,3,{personId:'p0',value:'ABSENT',expectedRevision:1,operationId:'edit'});
 s=await fresh.lock(s,{confirmed:true});s=await fresh.abortReview(s,{confirmed:true});s=await fresh.lock(s,{confirmed:true});
 v=await fresh.review(s);assert.equal(v.evidence.totals.total,4);await proof(fresh,s);
 const corrected=await fresh.close(s,{confirmed:true,token:v.token});assert.equal(corrected.totals.total,4);assert.equal(corrected.rows[0].display_name,'Synthetic 0');assert.deepEqual(await get(d,rp),old);
});
test('unsaved input, disabled, stale selection, unauthorized and expired session block mutation',async()=>{
 await seed({modes:[1]});const d=db(),f=flow(d),s=await f.inspect(day);
 await assert.rejects(flow(d,{enabled:false}).inspect(day),/SESSION_INVALID/);
 await assert.rejects(flow(db('admin'),{uid:'admin'}).inspect(day));
 await assert.rejects(flow(d,{canMutate:()=>false}).advanceProof(s),/REFRESH_OR_SAVE_REQUIRED/);
 await assert.rejects(f.advanceProof({...s,version:99}),/STALE_SELECTION/);await f.inspect(day);
 const v=await f.review(s);await proof(f,s);f.clear();await assert.rejects(f.close(s,{confirmed:true,token:v.token}),/REVIEW_REQUIRED/);
 let logged=true;const q=flow(d,{same:()=>logged});await q.inspect(day);logged=false;await assert.rejects(q.abortReview(s,{confirmed:true}),/SESSION_INVALID/);
 assert.equal((await get(d,rp)).state,'LOCKED_REVIEW');
});
test('explicit abandon of a partial copy keeps old official and next attempt gets a new revision',async()=>{
 await seed({modes:[1]});const d=db(),f=flow(d);let s=await f.inspect(day);const v=await f.review(s);await proof(f,s);await f.close(s,{confirmed:true,token:v.token});s=await f.inspect(day);
 const pending=await f.beginReopen(s,{confirmed:true});await assert.rejects(f.abandon(pending,{confirmed:false}),/CONFIRMATION_REQUIRED/);
 const restored=await f.abandon(pending,{confirmed:true});assert.equal(restored.revisionId,'rev-1');assert.equal(restored.state,'CLOSED');assert.equal((await get(d,mp+'/attendanceRevisions/rev-2')).state,'ABANDONED');
 const again=await f.beginReopen(restored,{confirmed:true});assert.equal(again.revisionId,'rev-3');assert.equal((await f.readOfficial(day)).totals.total,3);
});

test('new KST day: protected epoch provisioning through controller and guarded input selection',async()=>{
 await env.clearFirestore();const today=new Date(Date.now()+9*3600000).toISOString().slice(0,10),type='WEEKEND',d=db();
 const source={schema:'atasst-private-source-v1',people:[{person_id:'p1',display_name:'Synthetic member',gender:'남자',group_id:'g1',group_name:'Synthetic group'}],seats:['left','center','right'].map((kind,i)=>({seat_id:'s'+i,kind,label:'S'+i,source_row:1,source_col:i+1,source_col_span:1})),vehicles:[],appointments:[],meeting_dates:[{date:today,meeting_type:type}]};
 const payload_json=JSON.stringify(source),sha=createHash('sha256').update(payload_json).digest('hex'),batch={schema:source.schema,sha256:sha,payload_json};
 const h=await buildHistoricalManifestCandidate({batch,meetingDate:today,meetingType:type,inventoryComplete:true,groupDocs:[{id:'g1',data:{group_id:'g1'}}],membershipDocs:[{id:'h1',data:{membership_id:'h1',person_id:'p1',group_id:'g1',valid_from:'2020-01-01',valid_to:null,revision:1}}]});
 const pointer={schema:'spark-day-manifest-pointer-v1',date:today,source_revision:1,source_sha256:sha,manifest_sha256:h.manifestSha,membership_epoch:0};
 await env.withSecurityRulesDisabled(async c=>{const d=c.firestore(),b=sdk.writeBatch(d),add=(p,x)=>b.set(sdk.doc(d,p),x);
  add('userAccounts/master',{role:'MASTER_ADMIN',account_status:'ACTIVE',person_id:'owner-master',auth_not_before:1000});add('people/owner-master',{is_active:true,user_account_uid:'master'});
  add('sourceImportState/current',{sha256:sha,revision:1});add('sourceImportBatches/'+sha,batch);
  add('sparkSourceActivity/current',{schema:'spark-source-activity-v1',version:0,active_meeting_id:null,active_revision_id:null});
  add('sparkMembershipEpoch/current',{schema:'spark-membership-epoch-v1',version:1,last_correction_id:'correction'});
  add('sparkManifestVersions/'+h.manifestSha,{schema:'spark-approved-day-lab-v1',date:today,day_start:sdk.Timestamp.fromMillis(Date.parse(today+'T00:00:00+09:00')),source_revision:1,manifest_sha256:h.manifestSha,manifest:h.manifest});
  add('sparkDayManifestPointers/'+today,pointer);await b.commit();});
 const f=flow(d),input={meetingDate:today,meetingType:type,selectedModes:[1,2,3],expectedSourceSha:sha,expectedSourceRevision:1};
 assert.equal((await f.inspect(today)).state,'MISSING');
 await assert.rejects(f.provision(input,{confirmed:false}),/CONFIRMATION_REQUIRED/);
 await assert.rejects(f.provision(input,{confirmed:true}),/MEMBERSHIP_MANIFEST_STALE/);assert.equal((await f.inspect(today)).state,'MISSING');
 await env.withSecurityRulesDisabled(async c=>sdk.setDoc(sdk.doc(c.firestore(),'sparkDayManifestPointers/'+today),{...pointer,membership_epoch:1}));
 const s=await f.provision(input,{confirmed:true});assert.equal(s.state,'OPEN');assert.deepEqual(s.selectedModes,[1,2,3]);assert.equal(s.officialRevisionId,null);
 const pinned=await f.pinnedInput(s);assert.equal(pinned.sourceSha,sha);assert.deepEqual(pinned.source,source);
 await assert.rejects(f.provision(input,{confirmed:true}),/MEETING_EXISTS/);await f.inspect(today);
 assert.equal((await get(d,'sparkSourceActivity/current')).active_revision_id,'rev-1');
});
