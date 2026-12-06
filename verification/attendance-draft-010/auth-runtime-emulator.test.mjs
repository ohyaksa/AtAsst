import {serveCandidate} from './local-server.mjs';
/* Real Admin SDK + Auth Emulator; synthetic IdP tokens only, no live Google OAuth. */
import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {initializeApp,deleteApp} from 'firebase-admin/app';
import {getFirestore} from 'firebase-admin/firestore';
import {getAuth} from 'firebase-admin/auth';
import {createCandidateRuntime} from '../../server/candidate-runtime.mjs';
const project='demo-atasst-draft-010',host='http://127.0.0.1:9099',day='2026-12-06',mid='meeting-'+day,rid='rev-1',mp='attendanceMeetings/'+mid,rp=mp+'/attendanceRevisions/'+rid;
let app,db,auth,master,outsider,password,runtime;
const clock=()=>new Date('2026-12-06T01:00:00Z');
const raw={schema:'atasst-private-source-v1',people:[{person_id:'p1',display_name:'Synthetic One'},{person_id:'p2',display_name:'Synthetic Two'}],seats:[{seat_id:'s1',kind:'left'}],meeting_dates:[{date:day,meeting_type:'WEEKEND'}]},payload=JSON.stringify(raw),hash=createHash('sha256').update(payload).digest('hex');
const req=()=>({token:master.idToken,meetingDate:day,meetingType:'WEEKEND',selectedModes:[3],expectedSourceSha:hash,expectedSourceRevision:1});
async function post(method,body){const res=await fetch(host+'/identitytoolkit.googleapis.com/v1/accounts:'+method+'?key=demo-only-key',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});const out=await res.json();if(!res.ok)throw Error(out.error?.message||'EMULATOR_AUTH_FAILED');return out;}
async function google(email){return post('signInWithIdp',{requestUri:'http://localhost',postBody:new URLSearchParams({providerId:'google.com',id_token:JSON.stringify({sub:email,email,email_verified:true,name:'Synthetic User'})}).toString(),returnSecureToken:true});}
before(async()=>{
 if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.FIREBASE_AUTH_EMULATOR_HOST!=='127.0.0.1:9099'||process.env.ATASST_DRAFT_CONFIRM!==project)throw Error('DEMO_ONLY');
 app=initializeApp({projectId:project},'auth-runtime-isolated');db=getFirestore(app);auth=getAuth(app);
 master=await google('master@example.invalid');outsider=await google('outsider@example.invalid');
 password=await post('signUp',{email:'password@example.invalid',password:'test-only-123',returnSecureToken:true});
 const batch=db.batch();for(const [path,value] of [
 ['userAccounts/'+master.localId,{role:'MASTER_ADMIN',account_status:'ACTIVE',person_id:'owner'}],['people/owner',{is_active:true,user_account_uid:master.localId}],
 ['userAccounts/'+password.localId,{role:'MASTER_ADMIN',account_status:'ACTIVE',person_id:'bad-provider'}],['people/bad-provider',{is_active:true,user_account_uid:password.localId}],
 ['sourceImportState/current',{sha256:hash,revision:1}],['sourceImportBatches/'+hash,{schema:raw.schema,sha256:hash,payload_json:payload}],
 ['testMemberships/m1',{person_id:'p1',membership_id:'m1',group_id:'g1',valid_from:'2026-01-01',valid_to:null}],['testMemberships/m2',{person_id:'p2',membership_id:'m2',group_id:'g1',valid_from:'2026-01-01',valid_to:null}],['testGroups/g1',{group_id:'g1'}]])batch.create(db.doc(path),value);await batch.commit();
 const readVerifiedMemberships=async(tx,c)=>({verified:true,meetingDate:c.meetingDate,sourceSha:c.sourceSha,memberships:await tx.getMany(['testMemberships/m1','testMemberships/m2']),groups:[await tx.get('testGroups/g1')]});
 runtime=createCandidateRuntime({db,auth,projectId:project,expectedProjectId:project,mode:'DEMO_ONLY',clock,restrictedMode3:true,readVerifiedMemberships,readNameMatches:async(tx,name)=>(await tx.list('people',150)).filter(x=>typeof x.data.display_name==='string'&&x.data.display_name.normalize('NFC').trim()===name).map(x=>x.id)});
});
after(async()=>{if(db)await db.terminate();if(app)await deleteApp(app);});
test('actual Auth Emulator verified tokens and restricted runtime enforce identity and linked master before writes',{timeout:45000},async()=>{
 const verified=await auth.verifyIdToken(master.idToken,true);assert.equal(verified.uid,master.localId);assert.equal(verified.firebase.sign_in_provider,'google.com');
 await assert.rejects(runtime.provisioner.create({...req(),token:'invalid-token'}));
 await assert.rejects(runtime.provisioner.create({...req(),token:outsider.idToken}),/MASTER_REQUIRED/);
 await assert.rejects(runtime.provisioner.create({...req(),token:password.idToken}),/MASTER_REQUIRED/);
 assert(!(await db.doc(mp).get()).exists);
 await db.doc('userAccounts/'+master.localId).update({account_status:'SUSPENDED'});
 await assert.rejects(runtime.provisioner.create(req()),/MASTER_REQUIRED/);
 await db.doc('userAccounts/'+master.localId).update({account_status:'ACTIVE'});
 await db.doc('people/owner').update({is_active:false});
 await assert.rejects(runtime.provisioner.create(req()),/MASTER_LINK_INVALID/);
 await db.doc('people/owner').update({is_active:true});
 assert.equal((await runtime.provisioner.preview(req())).state,'READY');assert.equal((await runtime.provisioner.create(req())).state,'CREATED');
 const obs=rp+'/modeObservations/mode3',meta={source_sha256:hash,revision:1,operation_id:'synthetic',updated_by:master.localId};
 const batch=db.batch();for(const [path,value] of [[obs,{...meta,counts:[0,0],guest_counts:Array(12).fill(0)}],[obs+'/items/p1',{...meta,person_id:'p1',status:'IN_PERSON',position_id:'s1'}],[obs+'/items/p2',{...meta,person_id:'p2',status:'ZOOM',position_id:null}],[obs+'/seatLocks/s1',{person_id:'p1',position_id:'s1',source_sha256:hash}]])batch.create(db.doc(path),value);await batch.commit();
 const request={token:master.idToken,meetingId:mid,revisionId:rid,expectedVersion:0};const p=await runtime.finalization.preview(request);assert.equal(p.totals.total,2);
 await runtime.finalization.freeze({...request,attemptId:'verified-close',expectedDigest:p.digest});
 assert.equal((await runtime.finalization.inspectAttempt({...request,attemptId:'verified-close',expectedDigest:p.digest})).state,'FROZEN_CONFIRMED');
 await auth.updateUser(master.localId,{disabled:true});await assert.rejects(runtime.finalization.complete({...request,expectedVersion:1,attemptId:'verified-close',expectedDigest:p.digest}));
 assert.equal((await db.doc(rp).get()).data().state,'FINALIZING');
 await auth.updateUser(master.localId,{disabled:false});
 master=await google('master@example.invalid');
 await runtime.finalization.complete({...request,token:master.idToken,expectedVersion:1,attemptId:'verified-close',expectedDigest:p.digest});
 assert.equal((await runtime.finalization.inspectAttempt({...request,token:master.idToken,attemptId:'verified-close',expectedDigest:p.digest})).state,'CLOSED_CONFIRMED');
 assert.equal((await db.doc(rp).get()).data().finalized_summary.all.zoom_count,1);
});

test('actual Auth Emulator disabled account linking and reset preparation cannot bypass pending review',{timeout:45000},async()=>{
 const token=master.idToken;
 await db.doc('people/new-admin').create({is_active:true,display_name:'Synthetic Admin'});
 await db.doc('people/name-duplicate').create({is_active:true,display_name:'Synthetic Admin'});
 const input={token,personId:'new-admin',name:'Synthetic Admin',operationId:'enroll-demo',reason:'synthetic enrollment'};
 await assert.rejects(runtime.enrollment.reserve(input),/DUPLICATE_OR_UNVERIFIED_NAME/);
 await db.doc('people/name-duplicate').delete();
 const reservation=await runtime.enrollment.reserve(input);
 assert.equal(reservation.state,'RESERVED');assert((await runtime.enrollment.reserve(input)).replayed);
 const target=await auth.createUser({email:reservation.alias,password:'test-only-246',disabled:false});
 const link={token,operationId:input.operationId,targetUid:target.uid};
 await assert.rejects(runtime.enrollment.linkDisabled(link),/DISABLED_PASSWORD_ACCOUNT_REQUIRED/);
 assert(!(await db.doc('userAccounts/'+target.uid).get()).exists);
 await auth.updateUser(target.uid,{disabled:true});
 assert.equal((await runtime.enrollment.linkDisabled(link)).state,'LINKED_SUSPENDED');
 assert((await runtime.enrollment.linkDisabled(link)).replayed);
 const a=(await db.doc('userAccounts/'+target.uid).get()).data();
 assert.equal(a.account_status,'SUSPENDED');assert.equal(a.must_change_password,true);
 assert.equal((await db.doc('people/new-admin').get()).data().user_account_uid,target.uid);
 await assert.rejects(runtime.admin.change({token,targetUid:target.uid,expectedStatus:'SUSPENDED',expectedVersion:0,nextStatus:'ACTIVE',operationId:'premature-active',reason:'synthetic'}),/ADMIN_AUTH_REVIEW_PENDING/);
 assert.equal((await auth.getUser(target.uid)).disabled,true);
 // Existing independent ADMIN: preparation changes Firestore only, never password or Auth.
 const existing=await auth.createUser({email:'existing-admin@example.invalid',password:'test-only-357'});
 await db.doc('people/existing-admin').create({is_active:true,user_account_uid:existing.uid});
 await db.doc('userAccounts/'+existing.uid).create({role:'ADMIN',account_status:'ACTIVE',person_id:'existing-admin',admin_status_version:0,auth_not_before:null});
 const reset={token,targetUid:existing.uid,operationId:'reset-demo',expectedVersion:0,reason:'synthetic recovery'};
 assert.equal((await runtime.enrollment.prepareReset(reset)).state,'RESET_PREPARED');assert((await runtime.enrollment.prepareReset(reset)).replayed);
 const after=(await db.doc('userAccounts/'+existing.uid).get()).data();assert.equal(after.account_status,'SUSPENDED');assert.equal(after.must_change_password,true);assert.equal(after.admin_status_version,1);assert.equal(after.auth_not_before,null);
 assert.equal((await auth.getUser(existing.uid)).disabled,false);
 const login=await post('signInWithPassword',{email:'existing-admin@example.invalid',password:'test-only-357',returnSecureToken:true});assert.equal((await auth.verifyIdToken(login.idToken,true)).uid,existing.uid);
 await assert.rejects(runtime.provisioner.create({...req(),token:login.idToken}),/MASTER_REQUIRED/);
 await assert.rejects(runtime.admin.change({token,targetUid:existing.uid,expectedStatus:'SUSPENDED',expectedVersion:1,nextStatus:'ACTIVE',operationId:'reset-bypass',reason:'synthetic'}),/ADMIN_AUTH_REVIEW_PENDING/);
 assert.equal((await db.doc('userAccounts/'+existing.uid).get()).data().account_status,'SUSPENDED');
});

test('live Auth Emulator password change, session revocation and fresh re-login complete the linked ADMIN reset',async()=>{
 const isolated=createCandidateRuntime({db,auth,projectId:project,expectedProjectId:project,mode:'DEMO_ONLY',managementCandidate:true});
 const token=master.idToken,personId='full-admin',name='Synthetic Full Admin',operationId='full-enroll';
 await db.doc('people/'+personId).create({is_active:true,display_name:name});
 const reserved=await isolated.enrollment.reserve({token,personId,name,operationId,reason:'emulator'});
 const user=await auth.createUser({email:reserved.alias,password:'enroll-demo-only',disabled:true});
 await isolated.enrollment.linkDisabled({token,operationId,targetUid:user.uid});
 const job='full-recovery',req={token,operationId:job};
 await isolated.enrollment.prepareReset({...req,targetUid:user.uid,expectedVersion:0,reason:'emulator recovery'});
 await auth.updateUser(user.uid,{password:'temporary-demo-only'});
 await isolated.recoveryReview.recordTemporaryCredential(req);
 await auth.updateUser(user.uid,{disabled:false});
 const login=password=>post('signInWithPassword',{email:reserved.alias,password,returnSecureToken:true});
 const temporary=await login('temporary-demo-only');
 await post('update',{idToken:temporary.idToken,password:'changed-demo-only',returnSecureToken:true});
 await new Promise(resolve=>setTimeout(resolve,1200));
 await auth.revokeRefreshTokens(user.uid);
 await assert.rejects(isolated.recoveryReview.complete({...req,passwordLoginToken:temporary.idToken}));
 await new Promise(resolve=>setTimeout(resolve,1100));
 const fresh=await login('changed-demo-only');
 assert.equal((await isolated.recoveryReview.complete({...req,passwordLoginToken:fresh.idToken})).state,'COMPLETED');
 assert.equal((await db.doc('userAccounts/'+user.uid).get()).data().account_status,'ACTIVE');
 assert.equal((await db.doc('adminPersonReservations/'+personId).get()).data().state,'COMPLETED');
});

test('loopback server uses a real Emulator token for a scoped request and rejects anonymous or unlinked users',async()=>{
 const server=await serveCandidate({db,auth,projectId:project,expectedProjectId:project,mode:'DEMO_ONLY',managementCandidate:true});
 try{
  const url='http://127.0.0.1:'+server.address().port+'/source/versions';
  const read=token=>fetch(url,{method:'POST',headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},body:'{}'});
  assert.equal((await read(null)).status,401);assert.equal((await read(outsider.idToken)).status,403);
  const response=await read(master.idToken);assert.equal(response.status,200);
  assert((await response.json()).some(row=>row.current&&row.sha256===hash));
 }finally{await new Promise(resolve=>server.close(resolve));}
});
