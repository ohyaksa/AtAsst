import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(new URL('../attendance-draft-010/package.json',import.meta.url));
const {initializeTestEnvironment,assertFails}=require('@firebase/rules-unit-testing'),sdk=require('firebase/firestore');
import {maintenanceFenceRules} from './maintenance-fence-rules.mjs';
import {createMaintenanceFenceCandidate} from '../../atasst-maintenance-fence-candidate.mjs';
const project='demo-atasst-draft-010';
test('A maintenance reservation fences both Rules scopes, survives reload, rejects foreign cancel and retains immutable intent',async()=>{
 if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.ATASST_DRAFT_CONFIRM!==project)throw Error('DEMO_ONLY');
 const env=await initializeTestEnvironment({projectId:project,firestore:{host:'127.0.0.1',port:8080,rules:maintenanceFenceRules()}});
 try{
 const h='a'.repeat(64),th='b'.repeat(64),json='{"schema":"atasst-private-source-v1","synthetic":true}',nh=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(json))),b=>b.toString(16).padStart(2,'0')).join('');
 const stamp=sdk.Timestamp.fromMillis(1000);
 await env.withSecurityRulesDisabled(async c=>{const d=c.firestore(),b=sdk.writeBatch(d),set=(p,v)=>b.set(sdk.doc(d,p),v);
 for(const [u,p] of [['u1','p1'],['u2','p2']]){set('userAccounts/'+u,{person_id:p,role:'MASTER_ADMIN',account_status:'ACTIVE'});set('people/'+p,{person_id:p,display_name:'합성',is_active:true,user_account_uid:u});}
 set('sourceImportState/current',{sha256:h,revision:1,updated_by:'u1',updated_at:stamp});
 set('publicTalkState/current',{schema:'atasst-public-talk-pointer-v1',sha256:th,revision:1,source_sha256:h,source_revision:1,catalog_sha256:'c'.repeat(64),updated_by:'u1',updated_at:stamp});
 set('sparkMembershipEpoch/current',{schema:'spark-membership-epoch-v1',version:0,last_correction_id:null});set('sparkSourceActivity/current',{schema:'spark-source-activity-v1',version:0,active_meeting_id:null,active_revision_id:null});set('phonePreparationState/bootstrap',{job:'fixture',ready:true,next:1});
 set('groups/g1',{group_id:'g1',group_name:'합성',active_state:'ACTIVE'});set('attendanceMeetings/old',{snapshot:'keep'});await b.commit();});
 const auth=u=>env.authenticatedContext(u,{firebase:{sign_in_provider:'google.com'},auth_time:Math.floor(Date.now()/1000)}).firestore(),db=auth('u1'),other=auth('u2'),ref=(d,p)=>sdk.doc(d,p),get=(d,p)=>sdk.getDocFromServer(ref(d,p)),client=(d,u)=>createMaintenanceFenceCandidate({db:d,sdk,session:()=>({uid:u,same:()=>true}),enabled:true});
 const a=client(db,'u1'),b=client(other,'u2'),plan={schema:'atasst-roster-lifecycle-preview-v1',operationId:'job1',actorUid:'u1',kind:'REGISTER_PERSON',expected:{sourceSha:h,sourceRevision:1,talkSha:th,talkRevision:1,membershipEpoch:0,activityVersion:0},next:{sourceRaw:{schema:'atasst-private-source-v1',sha256:nh,payload_json:json},sourceRevision:2,talkSha:th,talkRevision:2,membershipEpoch:1},writes:0,operationalWriteAllowed:false};
 assert.equal((await a.status()).phase,'IDLE');await assert.rejects(a.acquire(plan),/MAINTENANCE_CONFIRMATION_REQUIRED/);
 const held=await a.acquire(plan,{confirmed:true});assert.equal(held.phase,'REVIEWED');assert.deepEqual(held.plan,plan);assert.equal((await b.status()).owned,false);
 await assertFails(get(other,'sourceImportState/current'));await assertFails(get(db,'groups/g1'));await assertFails(get(other,'attendanceMeetings/old'));await assertFails(get(other,'maintenanceJobs/job1'));
 assert.equal((await get(db,'userAccounts/u1')).data().role,'MASTER_ADMIN');assert.equal((await get(db,'people/p1')).data().user_account_uid,'u1');
 await assertFails(sdk.updateDoc(ref(db,'sourceImportState/current'),{revision:2}));
 await assertFails(sdk.updateDoc(ref(db,'maintenanceJobs/job1'),{kind:'TRANSFER_CURRENT_GROUP'}));
 await assertFails(sdk.setDoc(ref(other,'maintenanceFence/current'),{schema:'atasst-maintenance-fence-v1',phase:'IDLE',version:2,jobId:null,actorUid:null,updatedAt:sdk.serverTimestamp()}));
 assert.deepEqual((await client(db,'u1').resume()).plan,plan);await assert.rejects(a.acquire({...plan,operationId:'job2'},{confirmed:true}));
 const end=await a.cancelBeforeStart('job1',{confirmed:true});assert.equal(end.phase,'IDLE');assert.equal(end.version,2);assert.equal((await get(db,'attendanceMeetings/old')).data().snapshot,'keep');assert.equal((await get(db,'groups/g1')).data().group_id,'g1');
 await assert.rejects(a.acquire(plan,{confirmed:true}));assert.equal((await get(db,'maintenanceJobs/job1')).data().jobId,'job1');
 }finally{await env.cleanup();}
});
