import test from 'node:test';import assert from 'node:assert/strict';import {createRequire} from 'node:module';
import {adminMode2Rules} from './admin-mode2-rules.mjs';
import {createAdminAttendanceReadCandidate} from '../../atasst-admin-attendance-read-candidate.mjs';
import {createAdminMode2Candidate} from '../../atasst-admin-mode2-baseline-candidate.mjs';
const require=createRequire(new URL('../attendance-draft-010/package.json',import.meta.url));
const {initializeTestEnvironment,assertFails}=require('@firebase/rules-unit-testing'),sdk=require('firebase/firestore');
const project='demo-atasst-draft-010';
test('ADMIN mode2 item and guests: same observations, roster and revision guard',async()=>{
 if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.ATASST_DRAFT_CONFIRM!==project)throw Error('DEMO_ONLY');
 const env=await initializeTestEnvironment({projectId:project,firestore:{host:'127.0.0.1',port:8080,rules:adminMode2Rules()}});
 try{
 const d=new Date(Date.now()+9*3600000).toISOString().slice(0,10),m='meeting-'+d,r='rev-1',h='a'.repeat(64),receipt='b'.repeat(64),rp='attendanceMeetings/'+m+'/attendanceRevisions/'+r,op=rp+'/modeObservations/mode1';
 const acct={role:'ADMIN',account_status:'ACTIVE',person_id:'p1',demo_policy_group_id:'group',auth_not_before:100,must_change_password:false},gp={attendance_read:'ALLOW',attendance_input:'ALLOW'},over={attendance_read:'UNSET',attendance_input:'UNSET'},revision={meeting_id:m,revision_id:r,revision_no:1,state:'OPEN',lock_contract:'spark-lock-v1',selected_modes:[1,2,3],roster_ids:['p1'],seat_ids:[],source_sha256:h,approved_manifest_day:d,projected_source_receipt_id:receipt};
 const put=async(path,row)=>env.withSecurityRulesDisabled(c=>sdk.setDoc(sdk.doc(c.firestore(),path),row));
 await env.withSecurityRulesDisabled(async c=>{const db=c.firestore(),b=sdk.writeBatch(db);for(const [p,v] of [['userAccounts/admin',acct],['people/p1',{is_active:true,user_account_uid:'admin'}],['demoAdminGroupPolicies/group',gp],['demoAdminPersonalPolicies/admin',over],['sparkSourceActivity/current',{schema:'spark-source-activity-v1',active_meeting_id:m,active_revision_id:r,version:1}],['attendanceMeetingDays/'+d,{date:d,meeting_id:m,revision_id:r,source_sha256:h,meeting_type:'WEEKEND'}],[rp,revision],['phonePreparationDays/'+d,{sourceMode:'MASTER_REGISTERED',binding:{meetingId:m,revisionId:r,projectionSha:h,receiptId:receipt,dayStart:sdk.Timestamp.fromMillis(Date.parse(d+'T00:00:00+09:00'))}}],['sourceImportBatches/'+h,{sha256:h,payload_json:'private'}],['attendanceParticipants/p1',{display_name:'합성',is_active:true}]])b.set(sdk.doc(db,p),v);await b.commit();});
 const db=env.authenticatedContext('admin',{auth_time:200,firebase:{sign_in_provider:'password'}}).firestore(),auth={currentUser:{uid:'admin'}},authSdk={getIdTokenResult:async()=>({signInProvider:'password',claims:{auth_time:200}})};
 const account=createAdminAttendanceReadCandidate({db,sdk,auth,authSdk,enabled:true}),client=createAdminMode2Candidate({db,sdk,account,today:()=>d,enabled:true});
 const v=await client.load();assert.equal(v.items.length,0);assert.equal(v.countRevision,0);assert.equal(v.participants[0].personId,'p1');
 const x={personId:'p1',status:'IN_PERSON',expectedRevision:0},opts={confirmed:true,operationId:'admin-item-1'};
 assert.equal((await client.save(v,x,opts)).revision,1);assert.equal((await client.save(v,x,opts)).revision,1);
 await assert.rejects(client.save(v,{...x,status:'ZOOM'},{confirmed:true,operationId:'stale'}),/ADMIN_MODE2_STALE/);
 await assert.rejects(client.save(v,{...x,personId:'not-in-roster'},{confirmed:true,operationId:'outside'}));
 const g=Array(12).fill(0);g[0]=1;g[3]=2;assert.deepEqual((await client.save(v,{guestCounts:g,expectedRevision:0},{confirmed:true,operationId:'guests'})).counts,[1,2]);
 const saved=await client.load();assert.deepEqual(saved.items,[{personId:'p1',status:'IN_PERSON',revision:1}]);assert.deepEqual(saved.counts,[1,2]);
 await assertFails(sdk.getDocFromServer(sdk.doc(db,'sourceImportBatches/'+h)));await assertFails(sdk.getDocFromServer(sdk.doc(db,rp)));await assertFails(sdk.setDoc(sdk.doc(db,rp+'/modeObservations/mode3'),{counts:[0,0]}));
 await put('demoAdminPersonalPolicies/admin',{...over,attendance_input:'DENY'});await assert.rejects(client.load());await put('demoAdminPersonalPolicies/admin',over);
 await put(rp,{...revision,state:'LOCKED_REVIEW'});await assert.rejects(client.load());await put(rp,revision);
 await put('maintenanceFence/current',{schema:'atasst-maintenance-fence-v1',phase:'REVIEWED',version:1,jobId:'job',actorUid:'master'});await assert.rejects(client.load());
 }finally{await env.cleanup();}
});
