import test from 'node:test';import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(new URL('../attendance-draft-010/package.json',import.meta.url));
const {initializeTestEnvironment,assertFails}=require('@firebase/rules-unit-testing'),sdk=require('firebase/firestore');
import {managedBackupFenceRules} from './managed-backup-fence-rules.mjs';
import {adminMode3Rules} from './admin-mode3-rules.mjs';
import {createManagedBackupFenceCandidate} from '../../atasst-managed-backup-fence-candidate.mjs';
import {sealMaintenanceIntent,createMaintenanceFenceCandidate} from '../../atasst-maintenance-fence-candidate.mjs';
const project='demo-atasst-draft-010';
test('all original non-deny write grants are preserved with backup guard; only fence transitions are added',()=>{
 const grants=x=>[...x.matchAll(/\ballow\s+([a-z,\s]+):\s*if\s+([^;]+);/g)].filter(m=>m[2].trim()!=='false'&&m[1].split(',').some(v=>['write','create','update','delete'].includes(v.trim()))).map(m=>[m[1].split(',').map(v=>v.trim()).join(','),m[2]]);
 const base=grants(adminMode3Rules()),next=grants(managedBackupFenceRules());
 const expected=base.map(([v,c])=>[v,/^mfNormalWrite\(\)\s*&&/.test(c.trim())?c:'bfNoBackupWrite() && ('+c+')']);
 const old=next.filter(([,c])=>!c.startsWith('bfAcquire(request.resource.data)')&&!c.startsWith('(bfNeutral(resource.data)'));
 assert.equal(next.length,base.length+2);assert.deepEqual(old,expected);
});
test('backup reservation conflicts with maintenance and active meetings; owner reload and release',async()=>{
 if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.ATASST_DRAFT_CONFIRM!==project)throw Error('DEMO_ONLY');
 const env=await initializeTestEnvironment({projectId:project,firestore:{host:'127.0.0.1',port:8080,rules:managedBackupFenceRules()}});
 try{
 const h='a'.repeat(64),th='b'.repeat(64),json='{"schema":"atasst-private-source-v1","synthetic":true}',nh=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(json))),x=>x.toString(16).padStart(2,'0')).join(''),stamp=sdk.Timestamp.fromMillis(1000);
 await env.withSecurityRulesDisabled(async c=>{const d=c.firestore(),batch=sdk.writeBatch(d),set=(p,v)=>batch.set(sdk.doc(d,p),v);
 for(const [u,p,role] of [['u1','p1','MASTER_ADMIN'],['u2','p2','MASTER_ADMIN'],['u3','p3','ADMIN']]){set('userAccounts/'+u,{person_id:p,role,account_status:'ACTIVE'});set('people/'+p,{person_id:p,display_name:'synthetic',is_active:true,user_account_uid:u});}
 set('sourceImportState/current',{sha256:h,revision:1,updated_by:'u1',updated_at:stamp});
 set('publicTalkState/current',{schema:'atasst-public-talk-pointer-v1',sha256:th,revision:1,source_sha256:h,source_revision:1,catalog_sha256:'c'.repeat(64),updated_by:'u1',updated_at:stamp});
 set('sparkMembershipEpoch/current',{schema:'spark-membership-epoch-v1',version:0,last_correction_id:null});
 set('sparkSourceActivity/current',{schema:'spark-source-activity-v1',version:0,active_meeting_id:null,active_revision_id:null});
 set('phonePreparationState/bootstrap',{job:'fixture',ready:true,next:1});set('groups/g1',{group_id:'g1',group_name:'synthetic',active_state:'ACTIVE'});await batch.commit();});
 const db=u=>env.authenticatedContext(u,{firebase:{sign_in_provider:'google.com'},auth_time:Math.floor(Date.now()/1000)}).firestore(),d=db('u1'),other=db('u2'),admin=db('u3');
 const client=(d,u)=>createManagedBackupFenceCandidate({db:d,sdk,session:()=>({uid:u,same:()=>true}),enabled:true}),a=client(d,'u1'),b=client(other,'u2');
 const ref=(d,p)=>sdk.doc(d,p),f=ref(d,'maintenanceFence/current');
 const plan={schema:'atasst-roster-lifecycle-preview-v1',operationId:'job1',actorUid:'u1',kind:'REGISTER_PERSON',expected:{sourceSha:h,sourceRevision:1,talkSha:th,talkRevision:1,membershipEpoch:0,activityVersion:0},next:{sourceRaw:{schema:'atasst-private-source-v1',sha256:nh,payload_json:json},sourceRevision:2,talkSha:th,talkRevision:2,membershipEpoch:1},writes:0,operationalWriteAllowed:false};
 const maintenance=createMaintenanceFenceCandidate({db:d,sdk,session:()=>({uid:'u1',same:()=>true}),enabled:true});
 assert.equal((await maintenance.acquire(plan,{confirmed:true})).phase,'REVIEWED');
 await assert.rejects(a.acquire('backup0',{confirmed:true}),/NOT_IDLE/);
 await maintenance.cancelBeforeStart('job1',{confirmed:true});
 await assert.rejects(a.acquire('backup1'),/CONFIRMATION/);
 await assertFails(sdk.setDoc(ref(admin,'maintenanceFence/current'),{schema:'atasst-maintenance-fence-v1',phase:'BACKUP',version:3,jobId:'forged',actorUid:'u3',updatedAt:sdk.serverTimestamp()}));
 const lock=await a.acquire('backup1',{confirmed:true});assert.equal(lock.version,3);assert.equal(lock.phase,'BACKUP');
 assert.equal((await client(d,'u1').status()).owned,true);assert.equal((await b.status()).owned,false);
 await assertFails(sdk.getDocFromServer(ref(d,'groups/g1')));await assertFails(sdk.updateDoc(ref(d,'sourceImportState/current'),{revision:2}));
 await assert.rejects(b.acquire('backup2',{confirmed:true}),/NOT_IDLE/);
 const release={schema:'atasst-maintenance-fence-v1',phase:'IDLE',version:4,jobId:null,actorUid:null,updatedAt:sdk.serverTimestamp()};
 await assertFails(sdk.setDoc(ref(other,'maintenanceFence/current'),release));
 const intent=await sealMaintenanceIntent({...plan,operationId:'job2'}),job=ref(d,'maintenanceJobs/job2');
 const atomic=sdk.writeBatch(d);atomic.set(f,release);atomic.set(job,{...intent,createdAt:sdk.serverTimestamp()});await assertFails(atomic.commit());
 await assertFails(sdk.deleteDoc(f));await assert.rejects(a.release({...lock,version:2,confirmed:true}),/STALE_OR_FOREIGN/);
 assert.equal((await a.release({...lock,confirmed:true})).phase,'IDLE');
 assert.equal((await maintenance.acquire({...plan,operationId:'job2'},{confirmed:true})).phase,'REVIEWED');await maintenance.cancelBeforeStart('job2',{confirmed:true});
 assert.equal((await sdk.getDocFromServer(ref(d,'groups/g1'))).data().group_id,'g1');
 await env.withSecurityRulesDisabled(c=>sdk.updateDoc(ref(c.firestore(),'sparkSourceActivity/current'),{active_meeting_id:'busy',active_revision_id:'rev-1'}));
 await assertFails(a.acquire('busy',{confirmed:true}));
 }finally{await env.cleanup();}
});
