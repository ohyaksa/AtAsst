import test from 'node:test';import assert from 'node:assert/strict';import {createRequire} from 'node:module';
import {adminMode3Rules} from './admin-mode3-rules.mjs';
import {createAdminAttendanceReadCandidate} from '../../atasst-admin-attendance-read-candidate.mjs';
import {createAdminMode3Candidate} from '../../atasst-admin-mode2-candidate.mjs';
const require=createRequire(new URL('../attendance-draft-010/package.json',import.meta.url));
const {initializeTestEnvironment,assertFails}=require('@firebase/rules-unit-testing'),sdk=require('firebase/firestore');
const project='demo-atasst-draft-010';
test('ADMIN mode3 shared seat locks, moves and duplicate denial',async()=>{
 if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.ATASST_DRAFT_CONFIRM!==project)throw Error('DEMO_ONLY');
 const env=await initializeTestEnvironment({projectId:project,firestore:{host:'127.0.0.1',port:8080,rules:adminMode3Rules()}});
 try{
 const d=new Date(Date.now()+9*3600000).toISOString().slice(0,10),m='meeting-'+d,r='rev-1',h='a'.repeat(64),receipt='b'.repeat(64),rp='attendanceMeetings/'+m+'/attendanceRevisions/'+r,op=rp+'/modeObservations/mode1';
 const acct={role:'ADMIN',account_status:'ACTIVE',person_id:'p1',demo_policy_group_id:'group',auth_not_before:100,must_change_password:false},gp={attendance_read:'ALLOW',attendance_input:'ALLOW'},over={attendance_read:'UNSET',attendance_input:'UNSET'},revision={meeting_id:m,revision_id:r,revision_no:1,state:'OPEN',lock_contract:'spark-lock-v1',selected_modes:[1,2,3],roster_ids:['p1','p2'],seat_ids:['s1','s2'],source_sha256:h,approved_manifest_day:d,projected_source_receipt_id:receipt};
 const put=async(path,row)=>env.withSecurityRulesDisabled(c=>sdk.setDoc(sdk.doc(c.firestore(),path),row));
 await env.withSecurityRulesDisabled(async c=>{const db=c.firestore(),b=sdk.writeBatch(db);for(const [p,v] of [['userAccounts/admin',acct],['people/p1',{is_active:true,user_account_uid:'admin'}],['demoAdminGroupPolicies/group',gp],['demoAdminPersonalPolicies/admin',over],['sparkSourceActivity/current',{schema:'spark-source-activity-v1',active_meeting_id:m,active_revision_id:r,version:1}],['attendanceMeetingDays/'+d,{date:d,meeting_id:m,revision_id:r,source_sha256:h,meeting_type:'WEEKEND'}],[rp,revision],['phonePreparationDays/'+d,{sourceMode:'MASTER_REGISTERED',binding:{meetingId:m,revisionId:r,projectionSha:h,receiptId:receipt,dayStart:sdk.Timestamp.fromMillis(Date.parse(d+'T00:00:00+09:00'))}}],['sourceImportBatches/'+h,{sha256:h,payload_json:'private'}],['attendanceParticipants/p1',{display_name:'합성',is_active:true}],['attendanceParticipants/p2',{display_name:'집회 명단 외',is_active:true}]])b.set(sdk.doc(db,p),v);await b.commit();});
 const db=env.authenticatedContext('admin',{auth_time:200,firebase:{sign_in_provider:'password'}}).firestore(),auth={currentUser:{uid:'admin'}},authSdk={getIdTokenResult:async()=>({signInProvider:'password',claims:{auth_time:200}})};
 const account=createAdminAttendanceReadCandidate({db,sdk,auth,authSdk,enabled:true}),client=createAdminMode3Candidate({db,sdk,account,today:()=>d,enabled:true});
 const v=await client.load();assert.deepEqual(v.seatIds,['s1','s2']);
 const change=(personId,positionId,expectedRevision=0)=>({personId,status:'IN_PERSON',positionId,expectedRevision}),opts=x=>({confirmed:true,operationId:x});
 assert.equal((await client.save(v,change('p1','s1'),opts('seat1'))).revision,1);
 await assert.rejects(client.save(v,change('p2','s1'),opts('collision')),/ADMIN_MODE3_SEAT_OCCUPIED/);
 await assert.rejects(client.save(v,change('p2','unknown'),opts('invalid-seat')));
 assert.equal((await client.save(v,change('p1','s2',1),opts('move'))).revision,2);
 assert.equal((await client.save(v,change('p2','s1'),opts('seat2'))).revision,1);
 await assertFails(sdk.deleteDoc(sdk.doc(db,rp+'/modeObservations/mode3/seatLocks/s1')));
 const x=await client.load();assert.deepEqual(x.items.map(y=>y.positionId).sort(),['s1','s2']);
 assert.equal((await client.save(v,{personId:'p1',status:'ZOOM',expectedRevision:2},opts('zoom'))).revision,3);
 await env.withSecurityRulesDisabled(async c=>{assert.equal((await sdk.getDocFromServer(sdk.doc(c.firestore(),rp+'/modeObservations/mode3/seatLocks/s2'))).exists(),false);});
 await put(rp,{...revision,state:'LOCKED_REVIEW'});await assert.rejects(client.load());
 }finally{await env.cleanup();}
});
