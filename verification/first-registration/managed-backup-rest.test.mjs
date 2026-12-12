import test from 'node:test';import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {managedBackupClosureRules} from './managed-backup-closure-rules.mjs';
import {managedBackupReadPlan} from './managed-backup-read-rules.mjs';
import {createManagedBackupFenceCandidate} from '../../atasst-managed-backup-fence-candidate.mjs';
import {scanExactBackupRestLab} from '../../atasst-managed-backup-rest-candidate.mjs';
import {archiveSheets,inspectTypedArchive} from '../../atasst-operational-archive-xlsx-candidate.mjs';
const require=createRequire(new URL('../attendance-draft-010/package.json',import.meta.url));
const {initializeTestEnvironment,assertFails}=require('@firebase/rules-unit-testing'),sdk=require('firebase/firestore'),{createMockUserToken}=require('@firebase/util');
const project='demo-atasst-draft-010';
test('new closure guard and exact REST scan into existing typed Excel sheet contract',async()=>{
 if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.ATASST_DRAFT_CONFIRM!==project)throw Error('DEMO_ONLY');
 const env=await initializeTestEnvironment({projectId:project,firestore:{host:'127.0.0.1',port:8080,rules:managedBackupClosureRules()}});
 try{
 const auth={sub:'u1',user_id:'u1',auth_time:Math.floor(Date.now()/1000),firebase:{sign_in_provider:'google.com'}},h='a'.repeat(64),stamp=new sdk.Timestamp(1700000000,123456000);
 const seed=async rows=>env.withSecurityRulesDisabled(async c=>{const d=c.firestore(),b=sdk.writeBatch(d);for(const [p,v] of rows)b.set(sdk.doc(d,p),v);await b.commit();});
 const projection={person_id:'p2',group_id:'g1',valid_from:stamp,valid_to:null};
 await seed([['userAccounts/u1',{person_id:'p1',role:'MASTER_ADMIN',account_status:'ACTIVE'}],['people/p1',{person_id:'p1',display_name:'synthetic',is_active:true,user_account_uid:'u1'}],['sourceImportState/current',{sha256:h,revision:1}],
 ['phonePreparationAuthority/current',{actorUid:'u1',job:'job1',sourceSha:h,sourceRevision:1,count:1}],['phonePreparationState/bootstrap',{job:'job1',next:0,ready:false}],['phonePreparationPlans/job1/steps/0',{kind:'projection',key:'m1',parent:'p2',row:projection}]]);
 const d=env.authenticatedContext('u1',auth).firestore(),ref=p=>sdk.doc(d,p);
 const write=()=>{const b=sdk.writeBatch(d);b.set(ref('attendanceParticipants/p2/groupMemberships/m1'),projection);b.set(ref('phonePreparationState/bootstrap'),{job:'job1',next:1,ready:false});return b.commit();};
 await assertFails(write());await seed([['attendanceParticipants/p2',{display_name:'synthetic',is_active:true}]]);await write();
 await seed([['phonePreparationState/bootstrap',{job:'job1',next:1,ready:true}],['sparkSourceActivity/current',{schema:'spark-source-activity-v1',version:0,active_meeting_id:null,active_revision_id:null}],['sparkMembershipEpoch/current',{schema:'spark-membership-epoch-v1',version:0,last_correction_id:null}],
 ['attendanceMeetings/m1',{synthetic:true}],['attendanceMeetings/m1/attendanceRevisions/r1',{synthetic:true}],['attendanceMeetings/m1/attendanceRevisions/r1/modeObservations/mode2/items/p1',{count:1,stamp}],['phonePreparationDays/2026-12-12',{synthetic:true}],['phonePreparationDayReviews/2026-12-12/versions/v1',{synthetic:true}],['demoAdminGroupPolicies/g1',{synthetic:true}],['demoAdminPersonalPolicies/u1',{synthetic:true}]]);
 const client=createManagedBackupFenceCandidate({db:d,sdk,session:()=>({uid:'u1',same:()=>true}),enabled:true}),lock=await client.acquire('scan1',{confirmed:true});
 const args={projectId:project,readPlan:managedBackupReadPlan(),getToken:()=>createMockUserToken(auth,project),readFence:client.status,lock,pageSize:2};
 const result=await scanExactBackupRestLab(args),body=await inspectTypedArchive(result.archive),paths=body.documents.map(x=>x.path);
 // Privileged synthetic fixture oracle; never used in the scanner.
 assert.equal(paths.length,18,'synthetic fixture plus fence and projection');
 for(const p of ['attendanceParticipants/p2/groupMemberships/m1','phonePreparationPlans/job1/steps/0','phonePreparationDayReviews/2026-12-12/versions/v1','attendanceMeetings/m1/attendanceRevisions/r1/modeObservations/mode2/items/p1','demoAdminGroupPolicies/g1','demoAdminPersonalPolicies/u1'])assert.ok(paths.includes(p),p);
 assert.ok(!paths.includes('attendanceMeetings/m1/attendanceRevisions/r1/modeObservations/mode2'));
 const item=body.documents.find(x=>x.path.endsWith('mode2/items/p1'));assert.deepEqual(item.value,['map',[['count',['int64','1']],['stamp',['timestamp','1700000000',123456000]]]]);
 assert.equal(result.liveCompletenessVerified,false);assert.equal(result.backupAllowed,false);
 const sheets=await archiveSheets(result.archive,{createdAt:'2026-12-12T00:00:00.000Z'});assert.ok(sheets.some(([n])=>n==='DB원본_001'));
 await client.release({...lock,confirmed:true});await assert.rejects(scanExactBackupRestLab(args),/FENCE_CHANGED/);
 console.log('BACKUP_REST_TYPED_SHEETS_PASS '+JSON.stringify({docs:result.documentCount,requests:result.requests,sheets:sheets.length}));
 }finally{await env.cleanup();}
});
