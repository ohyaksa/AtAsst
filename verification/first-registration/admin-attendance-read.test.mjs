import test from 'node:test';import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {existingAdminAlias,createAdminAttendanceReadCandidate} from '../../atasst-admin-attendance-read-candidate.mjs';
import {legacyAdminAlias} from '../../server/admin-enrollment-candidate.mjs';
import {registeredDayPublicationRules} from './registered-day-publication-rules.mjs';
const require=createRequire(new URL('../attendance-draft-010/package.json',import.meta.url));
const {initializeTestEnvironment,assertFails}=require('@firebase/rules-unit-testing'),sdk=require('firebase/firestore');
const project='demo-atasst-draft-010';
test('existing ADMIN alias and server-authorized minimal attendance projection only',async()=>{
 if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.ATASST_DRAFT_CONFIRM!==project)throw Error('DEMO_ONLY');
 for(const name of ['합성 관리자','  합성 관리자  ','가'.normalize('NFD')])assert.equal(await existingAdminAlias(project,name),legacyAdminAlias(project,name));
 const env=await initializeTestEnvironment({projectId:project,firestore:{host:'127.0.0.1',port:8080,rules:registeredDayPublicationRules()}});
 try{
 const put=async(path,row)=>env.withSecurityRulesDisabled(c=>sdk.setDoc(sdk.doc(c.firestore(),path),row));
 const account={role:'ADMIN',account_status:'ACTIVE',person_id:'p1',demo_policy_group_id:'group',auth_not_before:100,must_change_password:false};
 await put('userAccounts/admin',account);await put('people/p1',{is_active:true,user_account_uid:'admin'});
 await put('attendanceParticipants/p1',{display_name:'합성 성원',is_active:true});
 await put('demoAdminGroupPolicies/group',{attendance_read:'ALLOW'});await put('demoAdminPersonalPolicies/admin',{attendance_read:'UNSET'});
 const db=env.authenticatedContext('admin',{auth_time:200,firebase:{sign_in_provider:'password'}}).firestore();
 const auth={currentUser:{uid:'admin'}},authSdk={getIdTokenResult:async()=>({signInProvider:'password',claims:{auth_time:200}}),signOut:async()=>{auth.currentUser=null;}};
 const client=createAdminAttendanceReadCandidate({db,sdk,auth,authSdk,enabled:true});
 assert.equal((await client.current()).personId,'p1');
 assert.deepEqual(await client.readParticipants(),{role:'ADMIN',participants:[{personId:'p1',displayName:'합성 성원',isActive:true}],readOnly:true});
 await assertFails(sdk.getDocFromServer(sdk.doc(db,'people/p1')));
 await assertFails(sdk.setDoc(sdk.doc(db,'attendanceParticipants/p2'),{display_name:'denied',is_active:true}));
 await put('demoAdminPersonalPolicies/admin',{attendance_read:'DENY'});await assert.rejects(client.readParticipants());
 await put('demoAdminPersonalPolicies/admin',{attendance_read:'UNSET'});
 await put('userAccounts/admin',{...account,account_status:'SUSPENDED'});await assert.rejects(client.current());
 await put('userAccounts/admin',{...account,must_change_password:true});await assert.rejects(client.current());
 await put('userAccounts/admin',{...account,auth_not_before:200});await assert.rejects(client.current());
 await put('userAccounts/admin',account);await put('people/p1',{is_active:true,user_account_uid:'other'});await assert.rejects(client.current());
 await client.signOut();await assert.rejects(client.current());
 }finally{await env.cleanup();}
});
