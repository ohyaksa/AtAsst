import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(new URL('../attendance-draft-010/package.json',import.meta.url));
const {initializeTestEnvironment,assertFails}=require('@firebase/rules-unit-testing');
const sdk=require('firebase/firestore');
import {masterFirstRegistrationRules} from './master-first-registration-rules.mjs';
import {createMasterReferenceCandidate} from '../../atasst-master-reference-candidate.mjs';
import {registeredOperationRules} from './registered-operation-rules.mjs';
const initialOnly=process.env.ATASST_INITIAL_ONLY==='1';
import {previewFirstRegistration} from '../../atasst-first-registration-candidate.mjs';
import {createFirstRegistrationPhoneReader} from '../../atasst-first-registration-phone-candidate.mjs';
import {prepareMasterFirstRegistration,createMasterFirstRegistrationCandidate} from '../../atasst-master-first-registration-candidate.mjs';
const project='demo-atasst-draft-010';
test('single MASTER eight-input initialization, protected receipt, exact recovery and materialization',async()=>{
 if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.ATASST_DRAFT_CONFIRM!==project)throw Error('DEMO_ONLY');
 const env=await initializeTestEnvironment({projectId:project,firestore:{host:'127.0.0.1',port:8080,rules:initialOnly?registeredOperationRules():masterFirstRegistrationRules()}});
 try{
  await env.clearFirestore();
  const a=globalThis.AtSourceIntake105,day='2027-01-10',person={person_id:'p1',display_name:'합성 성원',gender:'남자',group_id:'g1',group_name:'시험 집단',source_group_history:{},source_attendee_type:''};
  const raw=await a.envelope({...a.blankInitialSource(),people:[person],seats:['left','center','right'].map((kind,i)=>({seat_id:'s'+i,kind,label:'S'+i,source_row:1,source_col:i+1,source_col_span:1})),meeting_dates:[{date:day,meeting_type:'주말 집회',weekday:'일요일',source_row:1}],vehicles:[]});
  const account={person_id:'p1',role:'MASTER_ADMIN',account_status:'ACTIVE'},linked={person_id:'p1',display_name:person.display_name,is_active:true,user_account_uid:'u1'};
  await env.withSecurityRulesDisabled(async c=>{const d=c.firestore(),b=sdk.writeBatch(d);b.set(sdk.doc(d,'people','p1'),linked);b.set(sdk.doc(d,'userAccounts','u1'),account);b.set(sdk.doc(d,'sourceImportState','current'),{sha256:raw.sha256,revision:2,updated_by:'u1',updated_at:sdk.Timestamp.fromMillis(1000)});b.set(sdk.doc(d,'sourceImportBatches',raw.sha256),{...raw,created_by:'u1',created_at:sdk.Timestamp.fromMillis(1000)});await b.commit();});
  const db=env.authenticatedContext('u1',{firebase:{sign_in_provider:'google.com'},auth_time:Math.floor(Date.now()/1000)}).firestore();
  const ref=(...x)=>sdk.doc(db,...x),get=async(...x)=>(await sdk.getDocFromServer(ref(...x))).data();
  const session=()=>({uid:'u1',same:()=>true}),readSource=async()=>{const p=await get('sourceImportState','current'),r=await get('sourceImportBatches',p.sha256);return {sha256:p.sha256,revision:p.revision,raw:r,data:await AtRealSource103.decode(r)};};
  const reader=createFirstRegistrationPhoneReader({db,sdk,session,checkRole:()=>get('userAccounts','u1'),readSource,observedRoots:['people','sourceImportBatches','sourceImportState','userAccounts'],enabled:true});
  const inventory=await reader.read(),parts=Object.fromEntries(a.PARTS.map(p=>[p.id,{part:p.id,import_schema:'atasst-initial-part-xlsx-v2',...Object.fromEntries(p.keys.map(k=>[k,[]]))}]));
  parts.roster.vehicles=[{person_id:'p1',plate_last4:'0123',color:'흰색',vehicle_type:'SUV',manufacturer:'현대',model:'가상',source_date:''}];
  const membership={schema:'atasst-membership-input-xlsx-v2',evidence:{people:[{person_id:'p1',display_name:person.display_name,is_active:true}],groups:[{group_id:'g1',group_name:person.group_name,active_state:'ACTIVE'}],memberships:[{membership_id:'h1',person_id:'p1',group_id:'g1',valid_from:'2025-01-01',valid_to:null}]}};
  const talk={schema:'atasst-public-talk-input-xlsx-v1',topics:Array.from({length:194},(_,i)=>({number:i+1,title:i<162?'합성 강연 '+(i+1):'(사용하지 않음)',active:i<162})),speakers:[],assignments:[{date:day,topic_number:1,speaker_kind:'LOCAL',speaker_id:'p1',speaker_name:person.display_name,congregation:'합성 회중',status:'SCHEDULED'}]};
  const preview=await previewFirstRegistration({...inventory,parts,talk,membership,referenceDay:day,operationId:'master-initial-1',decideTalk:()=>true,confirmed:true});
  await assert.rejects(prepareMasterFirstRegistration(preview,inventory,{registeredAt:new Date().toISOString()}),/MASTER_FIRST_REVIEW_REQUIRED/);
  const plan=await prepareMasterFirstRegistration(preview,inventory,{registeredAt:new Date().toISOString(),confirmed:true});
  const client=()=>createMasterFirstRegistrationCandidate({db,sdk,session,readInventory:reader.read,enabled:true});
  const c=client();assert.equal(await c.load(),null);
  await assertFails(sdk.setDoc(ref('phonePreparationAuthority','current'),{...plan.authority,approvedAt:sdk.serverTimestamp()}));
  await assertFails(sdk.setDoc(ref('publicTalkCatalogAnchor','current'),{schema:'atasst-public-talk-catalog-anchor-v1',sha256:plan.authority.catalogSha}));
  await assert.rejects(c.approve(plan),/MASTER_FIRST_REVIEW_REQUIRED/);
  const bad=structuredClone(plan);bad.authority.membershipJson+=' ';await assert.rejects(c.approve(bad,{confirmed:true}),/MASTER_FIRST_RECEIPT/);
  if(initialOnly){
   const guest=env.unauthenticatedContext().firestore();
   await assertFails(sdk.getDocFromServer(sdk.doc(guest,'sourceImportState','current')));
   await assertFails(sdk.setDoc(ref('phonePreparationReviewers','u1'),{enabled:true,personId:'p1'}));
   await assertFails(sdk.setDoc(ref('attendanceMeetings','fake'),{meeting_id:'fake'}));
   await assertFails(sdk.setDoc(ref('attendanceProjectedDays',day),{day}));
   await assertFails(sdk.updateDoc(ref('userAccounts','u1'),{role:'ADMIN'}));
  }
  const saved=await c.approve(plan,{confirmed:true});assert.equal(saved.authority.actorUid,saved.authority.reviewerUid);assert.equal(saved.authority.reviewMode,'MASTER_SELF');assert.equal(saved.packet.rootHash,plan.packet.rootHash);
  assert.equal((await readSource()).revision,3);assert.equal((await get('sourceImportBatches',raw.sha256)).payload_json,raw.payload_json);
  await assertFails(sdk.updateDoc(ref('phonePreparationAuthority','current'),{rootHash:'b'.repeat(64)}));
  await assertFails(sdk.deleteDoc(ref('phonePreparationAuthority','current')));
  const recreated=client(),restored=await recreated.load();assert.deepEqual(restored.packet,plan.packet);
  let paused=false;const partial=await recreated.continueRegistration({confirmed:true,limit:1,stillCurrent:()=>!paused,onProgress:p=>{if(p.next>=1)paused=true;}});assert.equal(partial.ready,false);assert.equal(partial.next,1);
  assert.equal((await client().continueRegistration({confirmed:true,limit:8})).ready,true);
  assert.equal((await recreated.load()).progress.ready,true);
  await env.withSecurityRulesDisabled(async c=>{const d=c.firestore(),read=async(...p)=>(await sdk.getDocFromServer(sdk.doc(d,...p))).data();assert.deepEqual(await read('people','p1'),linked);assert.deepEqual(await read('userAccounts','u1'),account);assert.equal((await read('personGroupMemberships','h1')).change_reason,'initial master reviewed inventory');assert.equal((await read('sparkSourceActivity','current')).active_meeting_id,null);assert.equal((await read('sparkMembershipEpoch','current')).version,0);});
  assert.equal((await recreated.approve(plan,{confirmed:true})).progress.ready,true);
  if(initialOnly){
   const later=await a.envelope({...await AtRealSource103.decode(plan.sourceRaw),source_note:'post-registration attempted edit'});
   const batch=sdk.writeBatch(db);batch.set(ref('sourceImportBatches',later.sha256),{...later,created_by:'u1',created_at:sdk.serverTimestamp()});batch.update(ref('sourceImportState','current'),{sha256:later.sha256,revision:4,updated_by:'u1',updated_at:sdk.serverTimestamp()});
   await assertFails(batch.commit());
   await assertFails(sdk.updateDoc(ref('publicTalkState','current'),{revision:2}));
   await assertFails(sdk.setDoc(ref('attendanceMeetings','fake'),{meeting_id:'fake'}));
   // Exercise the existing ordinary reference writer against the *actual*
   // completed initialization, not a pre-seeded reference-only fixture.
   const reference=createMasterReferenceCandidate({db,sdk,session,readSource,today:()=>day,canWrite:()=>true,enabled:true});
   const before=await reference.reader.load();
   const changed=structuredClone(before.sourceState.data);
   changed.vehicles.push({person_id:'p1',plate_last4:'9876',color:'검정',vehicle_type:'SUV',manufacturer:'현대',model:'합성',source_date:''});
   const next=await a.envelope(changed);
   const result=await reference.workflow.saveReference(next,{sha256:before.sourceState.sha256,revision:before.sourceRevision});
   assert.equal(result.revision,4);
   const after=await reference.reader.load();
   assert.equal(after.sourceRevision,4);assert.equal(after.talkRevision,before.talkRevision+1);assert.equal(after.talkSha,before.talkSha);
   assert.equal(after.sourceState.data.vehicles.some(v=>v.plate_last4==='9876'),true);
   assert.equal((await get('publicTalkState','current')).source_sha256,next.sha256);
   assert.equal((await get('publicTalkCommitEvents',String(after.talkRevision))).schema,'atasst-reference-rebind-v1');
   assert.equal((await get('sourceImportBatches',plan.sourceRaw.sha256)).payload_json,plan.sourceRaw.payload_json);
   await assert.rejects(reference.workflow.saveReference(next,{sha256:before.sourceState.sha256,revision:before.sourceRevision}),/STALE_REFERENCE_BASE/);
   await env.withSecurityRulesDisabled(async c=>{const d=c.firestore(),read=async(...p)=>(await sdk.getDocFromServer(sdk.doc(d,...p))).data();assert.deepEqual(await read('people','p1'),linked);assert.deepEqual(await read('userAccounts','u1'),account);assert.equal((await read('personGroupMemberships','h1')).change_reason,'initial master reviewed inventory');});
   // New talk-only change against the same real initialization/rebind chain.
   const newInput={...talk,topics:[],assignments:[{...talk.assignments[0],topic_number:2}]};
   const rejected=await reference.workflow.previewOfficialTalk(newInput,{decide:()=>false});
   assert.equal(rejected.talkChanged,false);
   const reviewed=await reference.workflow.previewOfficialTalk(newInput,{decide:()=>true});
   assert.equal(reviewed.talkChanged,true);
   const savedTalk=await reference.workflow.commitWeekend(reviewed.token,{confirmed:true});
   assert.equal(savedTalk.sourceRevision,4);assert.equal(savedTalk.talkRevision,after.talkRevision+1);
   const talkAfter=await reference.reader.load();
   assert.equal(talkAfter.sourceState.sha256,next.sha256);
   assert.equal(talkAfter.talk.assignments[0].topic_number,2);
   assert.equal(talkAfter.talk.history.length,2);
   assert.equal(talkAfter.talk.history[0].topic_number,1);
   assert.equal((await get('publicTalkVersionBatches',before.talkSha)).payload_json,plan.talkRaw.payload_json);
   assert.equal((await get('publicTalkCommitEvents',String(savedTalk.talkRevision))).schema,'atasst-weekend-commit-v1');
   await assertFails(sdk.updateDoc(ref('publicTalkVersionBatches',before.talkSha),{payload_json:'tampered'}));
   await assertFails(sdk.updateDoc(ref('publicTalkState','current'),{revision:savedTalk.talkRevision+1}));
   await assertFails(sdk.setDoc(ref('publicTalkVersionBatches','a'.repeat(64)),{schema:'atasst-public-talk-v1',sha256:'a'.repeat(64),catalog_sha256:plan.talkRaw.catalog_sha256,payload_json:'tampered',created_by:'u1',created_at:sdk.serverTimestamp()}));
   assert.equal((await recreated.load()).progress.ready,true);
   console.log('REGISTERED_OPERATION_ACTUAL_INITIAL_AND_TALK_REBIND_PRESERVED_HISTORY');
  }
 }finally{await env.cleanup();}
});
