import test from 'node:test';import assert from 'node:assert/strict';import {createRequire} from 'node:module';
import {adminPinnedRosterRules} from './admin-pinned-roster-rules.mjs';
import {createAdminAttendanceReadCandidate} from '../../atasst-admin-attendance-read-candidate.mjs';
import {createAdminMode2Candidate} from '../../atasst-admin-mode2-candidate.mjs';
const require=createRequire(new URL('../attendance-draft-010/package.json',import.meta.url));
const {initializeTestEnvironment,assertFails}=require('@firebase/rules-unit-testing'),sdk=require('firebase/firestore');
const project='demo-atasst-draft-010';
test('ADMIN exact pinned roster display, exclusion of unrelated names and missing-name failure',async()=>{
 if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.ATASST_DRAFT_CONFIRM!==project)throw Error('DEMO_ONLY');
 const env=await initializeTestEnvironment({projectId:project,firestore:{host:'127.0.0.1',port:8080,rules:adminPinnedRosterRules()}});
 try{
 const d=new Date(Date.now()+9*3600000).toISOString().slice(0,10),m='meeting-'+d,r='rev-1',h='a'.repeat(64),receipt='b'.repeat(64),rp='attendanceMeetings/'+m+'/attendanceRevisions/'+r,op=rp+'/modeObservations/mode1';
 const acct={role:'ADMIN',account_status:'ACTIVE',person_id:'p1',demo_policy_group_id:'group',auth_not_before:100,must_change_password:false},gp={attendance_read:'ALLOW',attendance_input:'ALLOW'},over={attendance_read:'UNSET',attendance_input:'UNSET'},revision={meeting_id:m,revision_id:r,revision_no:1,state:'OPEN',lock_contract:'spark-lock-v1',selected_modes:[1,2,3],roster_ids:['p1'],seat_ids:[],source_sha256:h,approved_manifest_day:d,projected_source_receipt_id:receipt};
 const put=async(path,row)=>env.withSecurityRulesDisabled(c=>sdk.setDoc(sdk.doc(c.firestore(),path),row));
 await env.withSecurityRulesDisabled(async c=>{const db=c.firestore(),b=sdk.writeBatch(db);for(const [p,v] of [['userAccounts/admin',acct],['people/p1',{is_active:true,user_account_uid:'admin'}],['demoAdminGroupPolicies/group',gp],['demoAdminPersonalPolicies/admin',over],['sparkSourceActivity/current',{schema:'spark-source-activity-v1',active_meeting_id:m,active_revision_id:r,version:1}],['attendanceMeetingDays/'+d,{date:d,meeting_id:m,revision_id:r,source_sha256:h,meeting_type:'WEEKEND'}],[rp,revision],['phonePreparationDays/'+d,{sourceMode:'MASTER_REGISTERED',binding:{meetingId:m,revisionId:r,projectionSha:h,receiptId:receipt,dayStart:sdk.Timestamp.fromMillis(Date.parse(d+'T00:00:00+09:00'))}}],['sourceImportBatches/'+h,{sha256:h,payload_json:'private'}],['attendanceParticipants/p1',{display_name:'합성',is_active:true}],['attendanceParticipants/p2',{display_name:'집회 명단 외',is_active:true}]])b.set(sdk.doc(db,p),v);await b.commit();});
 const db=env.authenticatedContext('admin',{auth_time:200,firebase:{sign_in_provider:'password'}}).firestore(),auth={currentUser:{uid:'admin'}},authSdk={getIdTokenResult:async()=>({signInProvider:'password',claims:{auth_time:200}})};
 const account=createAdminAttendanceReadCandidate({db,sdk,auth,authSdk,enabled:true}),client=createAdminMode2Candidate({db,sdk,account,today:()=>d,enabled:true});
 const v=await client.load();assert.deepEqual(v.participants.map(x=>x.personId),['p1']);assert.equal(v.items.length,0);
 await put(rp,{...revision,roster_ids:['p1','p2']});assert.deepEqual((await client.load()).participants.map(x=>x.personId),['p1','p2']);
 await put('attendanceParticipants/p2',{display_name:'집회 명단 외',is_active:false});await assert.rejects(client.load(),/ADMIN_MODE2_PINNED_NAME_MISSING/);
 await put(rp,revision);await put('attendanceParticipants/p2',{display_name:'집회 명단 외',is_active:true});
 await assertFails(sdk.getDocFromServer(sdk.doc(db,'sourceImportBatches/'+h)));await assertFails(sdk.getDocFromServer(sdk.doc(db,'people/p1')));
 await put(rp,{...revision,unexpected_private_field:'blocked'});await assert.rejects(client.load());await put(rp,revision);
 await put(rp,{...revision,selected_modes:[1]});await assert.rejects(client.load());await put(rp,revision);
 await put(rp,{...revision,state:'LOCKED_REVIEW'});await assert.rejects(client.load());
 }finally{await env.cleanup();}
});
