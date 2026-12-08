import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {initializeTestEnvironment,assertFails} from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import {sparkVersionedManifestRulesCandidate} from './spark-versioned-manifest-rules-candidate.mjs';
import {createSparkCloseCandidate} from '../../attendance-spark-close-candidate.mjs';
import {createSparkHistoricalCopyCandidate} from '../../attendance-spark-historical-copy-candidate.mjs';
import {createSparkProvisionCandidate} from '../../attendance-spark-provision-candidate.mjs';
import {buildHistoricalManifestCandidate} from '../../attendance-historical-manifest-candidate.mjs';
import {bindingFromSource,createObservationStore} from '../../attendance-mode-store.mjs';
import {createLockedReviewCandidate} from '../../attendance-locked-review-candidate.mjs';
import {createLockProofCandidate} from '../../attendance-lock-proof-candidate.mjs';
const project='demo-atasst-draft-010',today=new Date(Date.now()+9*3600000).toISOString().slice(0,10),type='WEEKEND';
let env;
const db=(uid='master',auth_time=1001,provider='google.com')=>env.authenticatedContext(uid,{auth_time,firebase:{sign_in_provider:provider}}).firestore();
const args=(uid='master',d=db(uid),enabled=true)=>({db:d,sdk,getUid:()=>uid,sessionValid:x=>x===uid,enabled});
const api=(u='master',enabled=true)=>createSparkProvisionCandidate({...args(u,db(u),enabled),activityGate:true,versionedAnchors:true});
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
  add('sparkSourceActivity/current',{schema:'spark-source-activity-v1',version:0,active_meeting_id:null,active_revision_id:null});
  add('sourceImportState/current',{sha256:sha,revision:drift?2:1});
  add('sourceImportBatches/'+sha,damaged?{...batch,payload_json:payload_json+' '}:batch);
  if(anchor)add('sparkDayManifests/'+day,a);
  if(partial)add(refs(day)[0],meeting);
  await b.commit();
 });
 return {req:{meetingDate:day,meetingType:type,selectedModes:[1],expectedSourceSha:sha,expectedSourceRevision:1},source,sha,a,rows:[meeting,revision,pointer]};
}
before(async()=>{if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.ATASST_DRAFT_CONFIRM!==project)throw Error('DEMO_ONLY');env=await initializeTestEnvironment({projectId:project,firestore:{host:'127.0.0.1',port:8080,rules:sparkVersionedManifestRulesCandidate()}});});
after(async()=>env?.cleanup());
async function direct(d,f,rows=f.rows,paths=refs(f.req.meetingDate)){const b=sdk.writeBatch(d);rows.forEach((x,i)=>b.set(sdk.doc(d,paths[i]),x));return b.commit();}
async function empty(day=today){await env.withSecurityRulesDisabled(async c=>{for(const path of refs(day))assert.equal((await sdk.getDocFromServer(sdk.doc(c.firestore(),path))).exists(),false);});}

const anchorPointer=(a,revision)=>({schema:'spark-day-manifest-pointer-v1',date:a.date,source_sha256:a.manifest.source_sha256,source_revision:revision,manifest_sha256:a.manifest_sha256});
async function publish(a,revision){await env.withSecurityRulesDisabled(async c=>{const d=c.firestore(),b=sdk.writeBatch(d);const ref=sdk.doc(d,'sparkManifestVersions/'+a.manifest_sha256);const existing=await sdk.getDocFromServer(ref);if(!existing.exists())b.set(ref,a);b.set(sdk.doc(d,'sparkDayManifestPointers/'+a.date),anchorPointer(a,revision));await b.commit();});}
async function read(d,path){return (await sdk.getDocFromServer(sdk.doc(d,path))).data();}
async function replaceSource(f,revision,name){
 const source={...f.source,people:f.source.people.map((p,i)=>i?{...p}:{...p,display_name:name})},payload_json=JSON.stringify(source),sha=createHash('sha256').update(payload_json).digest('hex'),batch={schema:source.schema,sha256:sha,payload_json},d=db(),b=sdk.writeBatch(d);
 b.set(sdk.doc(d,'sourceImportBatches/'+sha),{...batch,created_by:'master',created_at:sdk.serverTimestamp()});b.update(sdk.doc(d,'sourceImportState/current'),{sha256:sha,revision,updated_by:'master',updated_at:sdk.serverTimestamp()});await b.commit();
 const h=await buildHistoricalManifestCandidate({batch,meetingDate:today,meetingType:type,inventoryComplete:true,groupDocs:[{id:'g',data:{group_id:'g'}}],membershipDocs:source.people.map(p=>({id:p.person_id+'-m',data:{membership_id:p.person_id+'-m',person_id:p.person_id,group_id:'g',valid_from:'2020-01-01',valid_to:null,revision:1}}))});
 return {source,sha,a:{...f.a,source_revision:revision,manifest_sha256:h.manifestSha,manifest:h.manifest},req:{...f.req,expectedSourceSha:sha,expectedSourceRevision:revision}};
}
test('versioned manifest permits newer source before meeting while retaining earlier immutable anchor',async()=>{
 const f=await seed({n:3,anchor:false});await publish(f.a,1);const newer=await replaceSource(f,2,'Updated name');
 await assert.rejects(api().provision(newer.req),/APPROVED_DAY_REQUIRED/);await empty();
 await publish(newer.a,2);const out=await api().provision(newer.req);assert.equal(out.state,'CREATED');
 const d=db(),v=await read(d,refs(today)[1]);assert.equal(v.approved_manifest_sha256,newer.a.manifest_sha256);assert.equal(v.source_sha256,newer.sha);
 assert.equal((await read(d,'sparkManifestVersions/'+f.a.manifest_sha256)).manifest_sha256,f.a.manifest_sha256);
 await assertFails(sdk.updateDoc(sdk.doc(d,'sparkDayManifestPointers/'+today),{source_revision:99}));await assertFails(sdk.deleteDoc(sdk.doc(d,'sparkManifestVersions/'+f.a.manifest_sha256)));
});
test('current day pointer cannot replace immutable historical anchor in CLOSED/reopen',async()=>{
 const f=await seed({n:3,anchor:false});await publish(f.a,1);
 const out=await api().provision(f.req),m=out.meetingId,r=out.revisionId,d=db(),store=createObservationStore(args('master',d)),ctx=await store.connectToday(today,type,bindingFromSource(f.source,f.sha,[1]));
 await store.save(ctx,1,{counts:[0,3,0,0,0,0],expectedRevision:0,operationId:'save'});
 const lock=createLockedReviewCandidate(args('master',d));await lock.lock({meetingId:m,revisionId:r,operationId:'lock',expectedVersion:0});
 const proof=createLockProofCandidate({...args('master',d),attemptScoped:true}),req={meetingId:m,revisionId:r,operationId:'lock',version:1};let z=await proof.inspect(req);while(!z.observationProofComplete)z=await proof.advance({...req,expectedIndex:z.nextIndex});
 const close=createSparkCloseCandidate({...args('master',d),activityGate:true,historicalCorrection:true,versionedAnchors:true});
 await close.close({meetingId:m,revisionId:r,version:1,lockOperationId:'lock',closeOperationId:'close',acknowledgeAll:true});
 const newer=await replaceSource(f,2,'New current name');await publish(newer.a,2);
 assert.equal((await close.readClosed({meetingId:m,revisionId:r})).totals.total,3);
 const copy=createSparkHistoricalCopyCandidate({...args('master',d),attemptTracking:true,versionedAnchors:true});
 await copy.begin({meetingId:m,sourceRevisionId:r,targetRevisionId:'rev-2',operationId:'reopen',confirmed:true});
 assert.equal((await read(d,'attendanceMeetings/'+m+'/attendanceRevisions/rev-2')).approved_manifest_sha256,f.a.manifest_sha256);
});
test('legacy day anchors remain readable, malformed current pointer fails closed without fallback',async()=>{
 const f=await seed({n:3});const d=db();await env.withSecurityRulesDisabled(async c=>sdk.setDoc(sdk.doc(c.firestore(),'sparkDayManifestPointers/'+today),{...anchorPointer(f.a,1),manifest_sha256:'a'.repeat(64)}));
 await assert.rejects(api().provision(f.req),/APPROVED_MANIFEST_VERSION_MISSING/);await empty();
 await env.withSecurityRulesDisabled(async c=>sdk.deleteDoc(sdk.doc(c.firestore(),'sparkDayManifestPointers/'+today)));
 assert.equal((await api().provision(f.req)).state,'CREATED');
});
