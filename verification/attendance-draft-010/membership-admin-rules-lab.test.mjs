// Actual Rules tests; deliberately NOT part of test:local. Requires isolated emulator.
import {combinedRules} from './combined-rules.mjs';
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
const rows={[sp('m1')]:a,[sp('m2')]:b,[pp('m1')]:min(a),[pp('m2')]:min(b),[cp]:control,'people/target':{display_name:'Synthetic',is_active:true},'attendanceParticipants/target':{display_name:'Synthetic',is_active:true},'groups/g1':{group_id:'g1',active_state:'ACTIVE'},'groups/g2':{group_id:'g2',active_state:'ACTIVE'},'groups/g3':{group_id:'g3',active_state:'INACTIVE'},'attendanceMeetings/old':{snapshot:'preserve'},'demoAdminGroupPolicies/policy':{attendance_read:'ALLOW'}};
for(const [u,role,status,linked,active] of [['master','MASTER_ADMIN','ACTIVE','master',true],['admin','ADMIN','ACTIVE','admin',true],['denied','ADMIN','ACTIVE','denied',true],['suspended','MASTER_ADMIN','SUSPENDED','suspended',true],['mismatch','MASTER_ADMIN','ACTIVE','wrong',true],['inactive','ADMIN','ACTIVE','inactive',false]]){rows[`userAccounts/${u}`]={role,account_status:status,person_id:'actor-'+u,...(role==='ADMIN'?{demo_policy_group_id:'policy',auth_not_before:100,must_change_password:false}:{})};rows[`people/actor-${u}`]={user_account_uid:linked,is_active:active};if(role==='ADMIN')rows[`demoAdminPersonalPolicies/${u}`]={attendance_read:u==='denied'?'DENY':'UNSET'};}
before(async()=>{if(process.env.ATASST_DRAFT_CONFIRM!=='demo-atasst-draft-010'||!['127.0.0.1:8080','localhost:8080'].includes(process.env.FIRESTORE_EMULATOR_HOST))throw Error('ISOLATED_EMULATOR_REQUIRED');env=await initializeTestEnvironment({projectId,firestore:{host:'127.0.0.1',port:8080,rules:process.env.ATASST_COMBINED_RULES==='1'?combinedRules():readFileSync(new URL('./firestore.membership-admin-lab.rules',import.meta.url),'utf8')}});});
beforeEach(async()=>{await env.clearFirestore();await env.withSecurityRulesDisabled(async ctx=>{const db=ctx.firestore();const batch=writeBatch(db);for(const [path,data] of Object.entries(rows))batch.set(doc(db,path),data);await batch.commit();});});
after(async()=>{await env?.cleanup();});
const db=(u=uid,provider='google.com')=>env.authenticatedContext(u,{auth_time:200,firebase:{sign_in_provider:provider}}).firestore();
const seed=async(path,data)=>env.withSecurityRulesDisabled(ctx=>setDoc(doc(ctx.firestore(),path),data));
function mutations(kind='A',actor=uid){const st=serverTimestamp(),reason='historical correction';const mk=m=>({...m,revision:m.revision+1,last_correction_id:c,updated_at:st,updated_by_uid:actor,change_reason:reason});const after=kind==='A'?[mk({...a,group_id:'g3'})]:[mk({...a,valid_to:day('2021-02-01')}),mk({...b,valid_from:day('2021-02-01')})];const before=kind==='A'?[a]:[a,b];const out={[cp]:{...control,membership_revision:5,last_correction_id:c,updated_at:st,updated_by_uid:actor},[ap]:{correction_id:c,person_id:p,correction_type:kind==='A'?'GROUP_REASSIGNMENT':'PERIOD_BOUNDARY_ADJUSTMENT',target_membership_ids:after.map(m=>m.membership_id),before_snapshot:before.map(snap),after_snapshot:after.map(snap),reason,actor_uid:actor,created_at:st,control_revision_before:4,control_revision_after:5,schema_version:1,result_status:'APPLIED'}};for(const m of after){out[sp(m.membership_id)]=m;out[pp(m.membership_id)]=min(m);}return out;}
const commit=(d,changes)=>{const batch=writeBatch(d);for(const [path,value] of Object.entries(changes))batch.set(doc(d,path),value);return batch.commit();};
async function noPartial(){await env.withSecurityRulesDisabled(async ctx=>{const d=ctx.firestore();assert.equal((await getDoc(doc(d,cp))).data().membership_revision,4);assert.equal((await getDoc(doc(d,sp('m1')))).data().revision,1);assert.equal((await getDoc(doc(d,sp('m2')))).data().revision,1);});}
for(const kind of ['A','B'])test(`${kind} normal atomic commit (budget gate; failure must be reported)`,async()=>{const d=db();await assertSucceeds(commit(d,mutations(kind)));assert.equal((await getDoc(doc(d,cp))).data().membership_revision,5);assert.equal((await getDoc(doc(d,ap))).exists(),true);assert.equal((await getDoc(doc(d,sp('m1')))).data().revision,2);await env.withSecurityRulesDisabled(async ctx=>assert.equal((await getDoc(doc(ctx.firestore(),'attendanceMeetings/old'))).data().snapshot,'preserve'));});
for(const [label,kind,change] of [['missing audit','A',m=>delete m[ap]],['missing control','A',m=>delete m[cp]],['missing source','A',m=>delete m[sp('m1')]],['missing projection','A',m=>delete m[pp('m1')]],['wrong audit actor','A',m=>m[ap].actor_uid='other'],['forged before snapshot','A',m=>m[ap].before_snapshot[0].group_id='g2'],['wrong revision','A',m=>m[cp].membership_revision=6],['wrong source group','A',m=>m[sp('m1')].group_id='missing'],['wrong projection','A',m=>m[pp('m1')].group_id='g2'],['extra projection field','A',m=>m[pp('m1')].private='x'],['changed person','A',m=>m[sp('m1')].person_id='other'],['B half correction','B',m=>delete m[sp('m2')]],['B missing projection','B',m=>delete m[pp('m2')]],['B different boundary','B',m=>m[sp('m2')].valid_from=day('2021-03-01')],['B wrong group','B',m=>m[sp('m2')].group_id='g3'],['non-midnight','B',m=>m[sp('m1')].valid_to=Timestamp.fromDate(new Date('2021-02-01T00:01:00+09:00'))],['blank reason','A',m=>m[ap].reason=' ']])test(label+' denies all writes',async()=>{const m=mutations(kind);change(m);await assertFails(commit(db(),m));await noPartial();});
test('existing audit reused without audit create denied',async()=>{await seed(ap,{result_status:'APPLIED'});const m=mutations();delete m[ap];await assertFails(commit(db(),m));await noPartial();});
test('audit immutable',async()=>{await seed(ap,{result_status:'APPLIED'});await assertFails(updateDoc(doc(db(),ap),{result_status:'x'}));await assertFails(deleteDoc(doc(db(),ap)));});
for(const [u,provider] of [['admin','password'],['master','password'],['suspended','google.com'],['mismatch','google.com']])test(`${u}/${provider} correction denied`,async()=>{await assertFails(commit(db(u,provider),mutations('A',u)));await noPartial();});
test('admin password provider self preflight and projection read',async()=>{const d=db('admin','password');await assertSucceeds(getDoc(doc(d,'userAccounts/admin')));await assertSucceeds(getDoc(doc(d,'attendanceParticipants/target')));await assertSucceeds(getDoc(doc(d,pp('m1'))));});
test('ADMIN cannot read source/control/audit/person or policy',async()=>{const d=db('admin','password');for(const path of [sp('m1'),cp,ap,'people/target','demoAdminGroupPolicies/policy','demoAdminPersonalPolicies/admin'])await assertFails(getDoc(doc(d,path)));});
test('ADMIN cannot modify own role or policies',async()=>{const d=db('admin','password');await assertFails(updateDoc(doc(d,'userAccounts/admin'),{role:'MASTER_ADMIN'}));await assertFails(setDoc(doc(d,'demoAdminPersonalPolicies/admin'),{attendance_read:'ALLOW'}));});
test('personal deny overrides group allow',()=>assertFails(getDoc(doc(db('denied','password'),pp('m1')))));
test('personal allow within ceiling overrides group deny',async()=>{await seed('demoAdminGroupPolicies/policy',{attendance_read:'DENY'});await seed('demoAdminPersonalPolicies/admin',{attendance_read:'ALLOW'});await assertSucceeds(getDoc(doc(db('admin','password'),pp('m1'))));});
test('missing policy denied',async()=>{await env.withSecurityRulesDisabled(ctx=>deleteDoc(doc(ctx.firestore(),'demoAdminPersonalPolicies/admin')));await assertFails(getDoc(doc(db('admin','password'),pp('m1'))));});
test('wrong ADMIN provider denied',()=>assertFails(getDoc(doc(db('admin','google.com'),pp('m1')))));
test('inactive linked person denied',()=>assertFails(getDoc(doc(db('inactive','password'),pp('m1')))));
test('unauthenticated projection denied',()=>assertFails(getDoc(doc(env.unauthenticatedContext().firestore(),pp('m1')))));
test('unrelated menus denied even to master',async()=>{for(const path of (process.env.ATASST_COMBINED_RULES==='1'?['vehicles/x','publicAppointments/x']:['attendanceMeetings/old','vehicles/x','publicAppointments/x']))await assertFails(getDoc(doc(db(),path)));});
// Real Auth-emulator integration (unlike authenticatedContext above). Synthetic only.
test('actual Auth emulator password login + Firestore self preflight and revocation',async()=>{
 if(!['127.0.0.1:9099','localhost:9099'].includes(process.env.FIREBASE_AUTH_EMULATOR_HOST))throw Error('ISOLATED_AUTH_EMULATOR_REQUIRED');
 const {initializeApp,deleteApp}=await import('firebase/app');
 const {getAuth,connectAuthEmulator,createUserWithEmailAndPassword,signInWithEmailAndPassword,signOut,setPersistence,inMemoryPersistence,deleteUser}=await import('firebase/auth');
 const {getFirestore,connectFirestoreEmulator,getDocFromServer}=await import('firebase/firestore');
 const {randomUUID}=await import('node:crypto');const app=initializeApp({projectId,apiKey:'demo-api-key',authDomain:projectId+'.firebaseapp.com'},'synthetic-admin-'+randomUUID());
 const auth=getAuth(app);connectAuthEmulator(auth,'http://127.0.0.1:9099');const d=getFirestore(app);connectFirestoreEmulator(d,'127.0.0.1',8080);
 const email=`synthetic-${randomUUID()}@example.invalid`,password='fixture-'+randomUUID();
 try{
  await setPersistence(auth,inMemoryPersistence);const created=await createUserWithEmailAndPassword(auth,email,password);const u=created.user.uid;await signOut(auth);
  await seed(`userAccounts/${u}`,{role:'ADMIN',account_status:'ACTIVE',person_id:'actor-live-test',demo_policy_group_id:'policy',auth_not_before:100,must_change_password:false});
  await seed('people/actor-live-test',{user_account_uid:u,is_active:true});await seed(`demoAdminPersonalPolicies/${u}`,{attendance_read:'UNSET'});
  const logged=await signInWithEmailAndPassword(auth,email,password);assert.equal(logged.user.uid,u);assert.equal((await logged.user.getIdTokenResult(true)).signInProvider,'password');
  await assertSucceeds(getDocFromServer(doc(d,'userAccounts',u)));await assertSucceeds(getDocFromServer(doc(d,'attendanceParticipants/target')));
  await seed(`userAccounts/${u}`,{role:'ADMIN',account_status:'SUSPENDED',person_id:'actor-live-test',demo_policy_group_id:'policy',auth_not_before:100,must_change_password:false});await assertFails(getDocFromServer(doc(d,'attendanceParticipants/target')));
  await deleteUser(logged.user);
 }finally{if(auth.currentUser)await signOut(auth).catch(()=>{});await deleteApp(app);}
});

test('two masters racing on the same control revision commit exactly one correction',async()=>{
 const other='master2',otherPerson='actor-master2';
 await seed('userAccounts/'+other,{role:'MASTER_ADMIN',account_status:'ACTIVE',person_id:otherPerson});
 await seed('people/'+otherPerson,{is_active:true,user_account_uid:other});
 const competing=mutations('B',other),secondId='corr2',secondAudit='membershipCorrectionAudits/'+secondId;
 competing[secondAudit]={...competing[ap],correction_id:secondId};delete competing[ap];
 for(const row of Object.values(competing))if(row.last_correction_id===c)row.last_correction_id=secondId;
 const results=await Promise.allSettled([commit(db(),mutations('A')),commit(db(other),competing)]);
 assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
 await env.withSecurityRulesDisabled(async ctx=>{
  const d=ctx.firestore(),control=(await getDoc(doc(d,cp))).data();
  assert.equal(control.membership_revision,5);
  for(const [path,id] of [[ap,c],[secondAudit,secondId]]){
   assert.equal((await getDoc(doc(d,path))).exists(),control.last_correction_id===id);
  }
  for(const id of ['m1','m2']){
   const item=(await getDoc(doc(d,sp(id)))).data();
   assert.deepEqual((await getDoc(doc(d,pp(id)))).data(),min(item));
  }
  assert.equal((await getDoc(doc(d,'attendanceMeetings/old'))).data().snapshot,'preserve');
 });
});

if(process.env.ATASST_COMBINED_RULES==='1')test('combined membership and attendance scopes enforce distinct role permissions',async()=>{
 const admin=db('admin','password'),master=db();
 await assertSucceeds(getDoc(doc(master,'attendanceMeetings/old')));
 await assertFails(getDoc(doc(admin,'attendanceMeetings/old')));
 await assertFails(getDoc(doc(admin,'sourceImportState/current')));
 await assertSucceeds(getDoc(doc(admin,pp('m1'))));
 await assertFails(updateDoc(doc(master,'attendanceMeetings/old'),{snapshot:'change'}));
});

if(process.env.ATASST_COMBINED_RULES==='1')test('both combined grant scopes enforce a recovery cutoff and forced password change',async()=>{
 const ref='userAccounts/master';
 await seed(ref,{...rows[ref],auth_not_before:2000000000});
 const fresh=env.authenticatedContext('master',{auth_time:2000000001,firebase:{sign_in_provider:'google.com'}}).firestore();
 const equal=env.authenticatedContext('master',{auth_time:2000000000,firebase:{sign_in_provider:'google.com'}}).firestore();
 const stale=env.authenticatedContext('master',{auth_time:1999999999,firebase:{sign_in_provider:'google.com'}}).firestore();
 for(const path of ['attendanceMeetings/old',pp('m1')]){
  await assertSucceeds(getDoc(doc(fresh,path)));
  await assertFails(getDoc(doc(stale,path)));await assertFails(getDoc(doc(equal,path)));
 }
 await seed(ref,{...rows[ref],must_change_password:true});
 await assertFails(getDoc(doc(fresh,'attendanceMeetings/old')));await assertFails(getDoc(doc(fresh,pp('m1'))));
});

if(process.env.ATASST_COMBINED_RULES==='1')test('an ADMIN missing recovery metadata cannot acquire projection access',async()=>{
 const ref='userAccounts/admin',account={...rows[ref]};delete account.auth_not_before;
 await seed(ref,account);await assertFails(getDoc(doc(db('admin','password'),pp('m1'))));
 account.auth_not_before=100;delete account.must_change_password;
 await seed(ref,account);await assertFails(getDoc(doc(db('admin','password'),pp('m1'))));
});
