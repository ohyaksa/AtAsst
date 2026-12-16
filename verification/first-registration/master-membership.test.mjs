import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(new URL('../attendance-draft-010/package.json',import.meta.url));
const {initializeTestEnvironment,assertFails}=require('@firebase/rules-unit-testing');
const sdk=require('firebase/firestore');
import '../../real-source-103.js';
import '../../source-intake-105.js';
import {postRegistrationMembershipRules} from './post-registration-membership-rules.mjs';
import {createMasterMembershipCandidate} from '../../atasst-master-membership-candidate.mjs';
const project='demo-atasst-draft-010';
test('MASTER historical membership UI service: verified A/B correction, immutable attendance and stale plan rejection',async()=>{
 if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.ATASST_DRAFT_CONFIRM!==project)throw Error('DEMO_ONLY');
 const env=await initializeTestEnvironment({projectId:project,firestore:{host:'127.0.0.1',port:8080,rules:postRegistrationMembershipRules()}});
 try{
 const today='2026-12-09',a=globalThis.AtSourceIntake105,uid='u1',person={person_id:'p1',display_name:'합성 성원',gender:'남자',group_id:'g2',group_name:'시험 집단2',source_group_history:{},source_attendee_type:''};
 const raw=await a.envelope({...a.blankInitialSource(),people:[person],seats:['left','center','right'].map((kind,i)=>({seat_id:'s'+i,kind,label:'S'+i,source_row:1,source_col:i+1,source_col_span:1})),meeting_dates:[]});
 const dt=d=>sdk.Timestamp.fromMillis(Date.parse(d+'T00:00:00+09:00')),stamp=dt('2020-01-01');
 const m=(membership_id,group_id,start,end)=>({membership_id,person_id:'p1',group_id,valid_from:dt(start),valid_to:end?dt(end):null,revision:1,last_correction_id:null,created_at:stamp,created_by_uid:uid,updated_at:stamp,updated_by_uid:uid,change_reason:'fixture'});
 const min=m=>({person_id:m.person_id,group_id:m.group_id,valid_from:m.valid_from,valid_to:m.valid_to});
 const h1=m('h1','g1','2020-01-01','2023-01-01'),h2=m('h2','g2','2023-01-01',null),source=await AtRealSource103.decode(raw);
 await env.withSecurityRulesDisabled(async ctx=>{const db=ctx.firestore(),batch=sdk.writeBatch(db),set=(p,v)=>batch.set(sdk.doc(db,p),v);
 set('userAccounts/u1',{person_id:'p1',role:'MASTER_ADMIN',account_status:'ACTIVE'});
 set('people/p1',{person_id:'p1',display_name:person.display_name,is_active:true,user_account_uid:uid});
 set('attendanceParticipants/p1',{display_name:person.display_name,is_active:true});
 for(let i=1;i<=3;i++)set('groups/g'+i,{group_id:'g'+i,group_name:'시험 집단'+i,active_state:i===3?'INACTIVE':'ACTIVE'});
 for(const m of [h1,h2]){set('personGroupMemberships/'+m.membership_id,m);set('attendanceParticipants/p1/groupMemberships/'+m.membership_id,min(m));}
 set('personMembershipControls/p1',{person_id:'p1',membership_revision:0,last_correction_id:null,updated_at:stamp,updated_by_uid:uid});
 set('sparkMembershipEpoch/current',{schema:'spark-membership-epoch-v1',version:0,last_correction_id:null});
 set('sparkSourceActivity/current',{schema:'spark-source-activity-v1',version:0,active_meeting_id:null,active_revision_id:null});
 set('phonePreparationState/bootstrap',{job:'fixture',next:1,ready:true});
 set('sourceImportState/current',{sha256:raw.sha256,revision:1,updated_by:uid,updated_at:stamp});set('sourceImportBatches/'+raw.sha256,{...raw,created_by:uid,created_at:stamp});
 set('attendanceMeetings/historical',{snapshot:'keep'});await batch.commit();});
 const db=env.authenticatedContext(uid,{firebase:{sign_in_provider:'google.com'},auth_time:Math.floor(Date.now()/1000)}).firestore();
 const get=async p=>(await sdk.getDocFromServer(sdk.doc(db,p))).data(),readSource=async()=>{const p=await get('sourceImportState/current'),r=await get('sourceImportBatches/'+p.sha256);return {sha256:p.sha256,revision:p.revision,raw:r,data:await AtRealSource103.decode(r)}};
 let seq=0;const client=createMasterMembershipCandidate({db,sdk,session:()=>({uid,same:()=>true}),readSource,today:()=>today,operationId:()=> 'corr'+(++seq),enabled:true});
 const guest=env.unauthenticatedContext().firestore();
 await assertFails(sdk.getDocFromServer(sdk.doc(guest,'personGroupMemberships','h1')));
 await assertFails(sdk.updateDoc(sdk.doc(db,'sparkMembershipEpoch','current'),{version:1,last_correction_id:'forged'}));
 await assertFails(sdk.updateDoc(sdk.doc(db,'userAccounts','u1'),{role:'ADMIN'}));
 assert.deepEqual((await client.people()).map(p=>p.person_id),['p1']);
 const view=await client.inspect('p1');assert.equal(view.rows.length,2);
 assert.throws(()=>client.preview(view,{kind:'GROUP_REASSIGNMENT',membershipId:'h2',groupId:'g3',reason:'not closed'}),/MEMBER_CLOSED_INTERVAL_REQUIRED/);
 const plan=client.preview(view,{kind:'GROUP_REASSIGNMENT',membershipId:'h1',groupId:'g3',reason:'historical correction'});assert.equal(plan.after[0].group_id,'g3');
 await assert.rejects(client.save(plan),/MEMBER_CONFIRMATION_REQUIRED/);
 const altered=structuredClone(plan);altered.after[0].group_id='g2';await assert.rejects(client.save(altered,{confirmed:true}),/MEMBER_STALE_OR_CHANGED_PLAN/);
 // Active attendance blocks correction; no replay of a stale preview.
 await env.withSecurityRulesDisabled(c=>sdk.updateDoc(sdk.doc(c.firestore(),'sparkSourceActivity','current'),{active_meeting_id:'busy',active_revision_id:'rev-1'}));
 await assert.rejects(client.save(plan,{confirmed:true}),/MEMBER_STATE_NOT_READY/);
 await env.withSecurityRulesDisabled(c=>sdk.updateDoc(sdk.doc(c.firestore(),'sparkSourceActivity','current'),{active_meeting_id:null,active_revision_id:null}));
 const result=await client.save(plan,{confirmed:true});assert.equal(result.view.membershipEpoch,1);assert.equal(result.view.rows[0].group_id,'g3');
 await assert.rejects(client.save(plan,{confirmed:true}),/MEMBER_STALE_OR_CHANGED_PLAN/);
 const boundary=client.preview(result.view,{kind:'PERIOD_BOUNDARY_ADJUSTMENT',membershipId:'h1',boundary:'2023-02-01',reason:'verified boundary'});
 const second=await client.save(boundary,{confirmed:true});assert.equal(second.view.membershipEpoch,2);assert.equal(second.view.rows[0].valid_to,'2023-02-01');assert.equal(second.view.rows[1].valid_from,'2023-02-01');
 assert.equal((await get('membershipCorrectionAudits/'+boundary.operationId)).result_status,'APPLIED');
 assert.equal((await readSource()).sha256,raw.sha256);
 await env.withSecurityRulesDisabled(async c=>assert.equal((await sdk.getDocFromServer(sdk.doc(c.firestore(),'attendanceMeetings/historical'))).data().snapshot,'keep'));
 }finally{await env.cleanup();}
});
