// Actual Rules tests; deliberately NOT part of test:local. Requires isolated emulator.
import {attendanceMembershipAuthorityRulesCandidate} from './attendance-membership-authority-rules-candidate.mjs';
import {createHash} from 'node:crypto';
import * as sdk from 'firebase/firestore';
import {buildHistoricalManifestCandidate} from '../../attendance-historical-manifest-candidate.mjs';
import {createSparkProvisionCandidate} from '../../attendance-spark-provision-candidate.mjs';
import {test,before,after,beforeEach} from 'node:test';
import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertSucceeds,assertFails} from '@firebase/rules-unit-testing';
import {doc,getDoc,getDocs,collection,setDoc,writeBatch,Timestamp,serverTimestamp,updateDoc,deleteDoc} from 'firebase/firestore';
const projectId='demo-atasst-security';let env;
const uid='master',p='target',c='corr1',cp=`personMembershipControls/${p}`,ap=`membershipCorrectionAudits/${c}`;
const sp=id=>`personGroupMemberships/${id}`,pp=id=>`attendanceParticipants/${p}/groupMemberships/${id}`;
const day=s=>Timestamp.fromDate(new Date(s+'T00:00:00+09:00'));
const t=day('2020-01-01');const a={membership_id:'m1',person_id:p,group_id:'g1',valid_from:t,valid_to:day('2021-01-01'),revision:1,last_correction_id:null,created_at:t,created_by_uid:uid,updated_at:t,updated_by_uid:uid,change_reason:'initial'};
const b={...a,membership_id:'m2',group_id:'g2',valid_from:a.valid_to,valid_to:null};
const min=m=>({person_id:m.person_id,group_id:m.group_id,valid_from:m.valid_from,valid_to:m.valid_to});
const snap=m=>({membership_id:m.membership_id,...min(m),revision:m.revision});
const control={person_id:p,membership_revision:4,last_correction_id:null,updated_at:t,updated_by_uid:uid};
const epochPath='sparkMembershipEpoch/current',gatePath='sparkSourceActivity/current',epoch={schema:'spark-membership-epoch-v1',version:0,last_correction_id:null},gate={schema:'spark-source-activity-v1',version:0,active_meeting_id:null,active_revision_id:null};
const rows={[epochPath]:epoch,[gatePath]:gate,[sp('m1')]:a,[sp('m2')]:b,[pp('m1')]:min(a),[pp('m2')]:min(b),[cp]:control,'people/target':{display_name:'Synthetic',is_active:true},'attendanceParticipants/target':{display_name:'Synthetic',is_active:true},'groups/g1':{group_id:'g1',active_state:'ACTIVE'},'groups/g2':{group_id:'g2',active_state:'ACTIVE'},'groups/g3':{group_id:'g3',active_state:'INACTIVE'},'attendanceMeetings/old':{snapshot:'preserve'},'demoAdminGroupPolicies/policy':{attendance_read:'ALLOW'}};
for(const [u,role,status,linked,active] of [['master','MASTER_ADMIN','ACTIVE','master',true],['admin','ADMIN','ACTIVE','admin',true],['denied','ADMIN','ACTIVE','denied',true],['suspended','MASTER_ADMIN','SUSPENDED','suspended',true],['mismatch','MASTER_ADMIN','ACTIVE','wrong',true],['inactive','ADMIN','ACTIVE','inactive',false]]){rows[`userAccounts/${u}`]={role,account_status:status,person_id:'actor-'+u,...(role==='ADMIN'?{demo_policy_group_id:'policy',auth_not_before:100,must_change_password:false}:{})};rows[`people/actor-${u}`]={user_account_uid:linked,is_active:active};if(role==='ADMIN')rows[`demoAdminPersonalPolicies/${u}`]={attendance_read:u==='denied'?'DENY':'UNSET'};}
before(async()=>{if(process.env.ATASST_DRAFT_CONFIRM!=='demo-atasst-draft-010'||!['127.0.0.1:8080','localhost:8080'].includes(process.env.FIRESTORE_EMULATOR_HOST))throw Error('ISOLATED_EMULATOR_REQUIRED');env=await initializeTestEnvironment({projectId,firestore:{host:'127.0.0.1',port:8080,rules:attendanceMembershipAuthorityRulesCandidate()}});});
beforeEach(async()=>{await env.clearFirestore();await env.withSecurityRulesDisabled(async ctx=>{const db=ctx.firestore();const batch=writeBatch(db);for(const [path,data] of Object.entries(rows))batch.set(doc(db,path),data);await batch.commit();});});
after(async()=>{await env?.cleanup();});
const db=(u=uid,provider='google.com')=>env.authenticatedContext(u,{auth_time:200,firebase:{sign_in_provider:provider}}).firestore();
const seed=async(path,data)=>env.withSecurityRulesDisabled(ctx=>setDoc(doc(ctx.firestore(),path),data));
function mutations(kind='A',actor=uid){const st=serverTimestamp(),reason='historical correction';const mk=m=>({...m,revision:m.revision+1,last_correction_id:c,updated_at:st,updated_by_uid:actor,change_reason:reason});const after=kind==='A'?[mk({...a,group_id:'g3'})]:[mk({...a,valid_to:day('2021-02-01')}),mk({...b,valid_from:day('2021-02-01')})];const before=kind==='A'?[a]:[a,b];const out={[epochPath]:{...epoch,version:1,last_correction_id:c},[cp]:{...control,membership_revision:5,last_correction_id:c,updated_at:st,updated_by_uid:actor},[ap]:{correction_id:c,person_id:p,correction_type:kind==='A'?'GROUP_REASSIGNMENT':'PERIOD_BOUNDARY_ADJUSTMENT',target_membership_ids:after.map(m=>m.membership_id),before_snapshot:before.map(snap),after_snapshot:after.map(snap),reason,actor_uid:actor,created_at:st,control_revision_before:4,control_revision_after:5,schema_version:1,result_status:'APPLIED'}};for(const m of after){out[sp(m.membership_id)]=m;out[pp(m.membership_id)]=min(m);}return out;}
const commit=(d,changes)=>{const batch=writeBatch(d);for(const [path,value] of Object.entries(changes))batch.set(doc(d,path),value);return batch.commit();};
async function noPartial(){await env.withSecurityRulesDisabled(async ctx=>{const d=ctx.firestore();assert.equal((await getDoc(doc(d,cp))).data().membership_revision,4);assert.equal((await getDoc(doc(d,sp('m1')))).data().revision,1);assert.equal((await getDoc(doc(d,sp('m2')))).data().revision,1);});}

for(const kind of ['A','B'])test('latest attendance Rules plus membership '+kind+' atomic correction invalidates future manifest',async()=>{
 const d=db();await assertSucceeds(commit(d,mutations(kind)));
 assert.equal((await getDoc(doc(d,epochPath))).data().version,1);assert.equal((await getDoc(doc(d,cp))).data().membership_revision,5);
 await env.withSecurityRulesDisabled(async ctx=>assert.equal((await getDoc(doc(ctx.firestore(),'attendanceMeetings/old'))).data().snapshot,'preserve'));
});
test('missing epoch, standalone epoch, mismatched audit, active or missing attendance gate all deny',async()=>{
 const d=db(),missing=mutations();delete missing[epochPath];await assertFails(commit(d,missing));
 await assertFails(updateDoc(doc(d,epochPath),{version:1,last_correction_id:c}));
 const invalid=mutations();invalid[epochPath].last_correction_id='wrong';await assertFails(commit(d,invalid));
 await seed(gatePath,{...gate,active_meeting_id:'busy',active_revision_id:'rev-1'});await assertFails(commit(d,mutations()));
 await env.withSecurityRulesDisabled(ctx=>deleteDoc(doc(ctx.firestore(),gatePath)));await assertFails(commit(d,mutations()));
 await noPartial();assert.equal((await getDoc(doc(d,epochPath))).data().version,0);
});
test('combined grants enforce provider, cutoff, forced password change and ADMIN ceiling',async()=>{
 const masterRef='userAccounts/master';await seed(masterRef,{...rows[masterRef],auth_not_before:200});
 await assertFails(commit(db(),mutations()));await assertFails(getDoc(doc(db(),epochPath)));await assertFails(getDoc(doc(db(),pp('m1'))));
 const fresh=env.authenticatedContext('master',{auth_time:201,firebase:{sign_in_provider:'google.com'}}).firestore();
 await assertSucceeds(getDoc(doc(fresh,epochPath)));await assertSucceeds(getDoc(doc(fresh,pp('m1'))));
 await seed(masterRef,{...rows[masterRef],auth_not_before:200,must_change_password:true});await assertFails(getDoc(doc(fresh,epochPath)));await assertFails(commit(fresh,mutations()));
 const admin=db('admin','password');await assertSucceeds(getDoc(doc(admin,pp('m1'))));await assertFails(getDoc(doc(admin,epochPath)));await assertFails(getDoc(doc(admin,'attendanceMeetings/old')));await assertFails(commit(admin,mutations('A','admin')));await noPartial();
});
test('protected manifest epoch must match; old anchor remains immutable and historical source retained',async()=>{
 const today=new Date(Date.now()+9*3600000).toISOString().slice(0,10),type='WEEKEND';
 const source={schema:'atasst-private-source-v1',people:[{person_id:p,display_name:'Synthetic',gender:'남자',group_id:'g2',group_name:'Synthetic group'}],vehicles:[],appointments:[],meeting_dates:[{date:today,meeting_type:type}],seats:['left','center','right'].map((kind,i)=>({seat_id:'s'+i,kind,label:'S'+i,source_row:1,source_col:i+1,source_col_span:1}))};
 const payload_json=JSON.stringify(source),sha=createHash('sha256').update(payload_json).digest('hex'),batch={schema:source.schema,sha256:sha,payload_json};
 const h=await buildHistoricalManifestCandidate({batch,meetingDate:today,meetingType:type,inventoryComplete:true,groupDocs:[{id:'g2',data:{group_id:'g2'}}],membershipDocs:[{id:'m2',data:b}]});
 const version={schema:'spark-approved-day-lab-v1',date:today,day_start:day(today),source_revision:1,manifest_sha256:h.manifestSha,manifest:h.manifest},pointer={schema:'spark-day-manifest-pointer-v1',date:today,source_revision:1,source_sha256:sha,manifest_sha256:h.manifestSha,membership_epoch:0},d=db(),path='sparkDayManifestPointers/'+today,vpath='sparkManifestVersions/'+h.manifestSha;
 await seed('sourceImportState/current',{sha256:sha,revision:1});await seed('sourceImportBatches/'+sha,batch);await seed(vpath,version);await seed(path,pointer);
 const args={db:d,sdk,getUid:()=>uid,sessionValid:u=>u===uid,enabled:true,activityGate:true,versionedAnchors:true};
 const request={meetingDate:today,meetingType:type,selectedModes:[1,2,3],expectedSourceSha:sha,expectedSourceRevision:1};
 await assertSucceeds(commit(d,mutations('A')));
 await assert.rejects(createSparkProvisionCandidate({...args,requireMembershipEpoch:true}).provision(request),/MEMBERSHIP_MANIFEST_STALE/);
 // Even older clients bypassing their local epoch check cannot provision.
 await assert.rejects(createSparkProvisionCandidate(args).provision(request));
 await assertFails(updateDoc(doc(d,path),{membership_epoch:1}));await assertFails(deleteDoc(doc(d,vpath)));
 await seed(path,{...pointer,membership_epoch:1});
 // Capture the actual valid client's atomic writes. Reject a missing day
 // companion before running the unchanged positive control.
 let attempted=false;
 const intercept={...sdk,runTransaction:(db,fn,...rest)=>sdk.runTransaction(db,tx=>fn(new Proxy(tx,{get(target,key){
  if(key==='set')return (ref,...args)=>{if(ref.path==='attendanceMeetingDays/'+today){attempted=true;return tx;}return tx.set(ref,...args);};
  const v=Reflect.get(target,key,target);return typeof v==='function'?v.bind(target):v;
 }})),...rest)};
 await assert.rejects(createSparkProvisionCandidate({...args,sdk:intercept,requireMembershipEpoch:true}).provision(request));
 assert.equal(attempted,true,'missing-day test actually intercepted the mandatory write');
 assert.equal((await getDoc(doc(d,'attendanceMeetings/meeting-'+today))).exists(),false);
 assert.equal((await getDoc(doc(d,gatePath))).data().active_meeting_id,null);
 const result=await createSparkProvisionCandidate({...args,requireMembershipEpoch:true}).provision(request);assert.equal(result.state,'CREATED');
 assert.equal((await getDoc(doc(d,vpath))).data().manifest_sha256,h.manifestSha);
 assert.equal((await getDoc(doc(d,'attendanceMeetings/'+result.meetingId+'/attendanceRevisions/'+result.revisionId))).data().approved_manifest_sha256,h.manifestSha);
 assert.equal((await getDoc(doc(d,gatePath))).data().active_meeting_id,result.meetingId);
});
