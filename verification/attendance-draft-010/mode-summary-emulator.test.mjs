import {createCandidateHandler} from '../../server/candidate-handler.mjs';
import {bindingFromSource} from '../../attendance-mode-store.mjs';
import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {initializeApp,deleteApp} from 'firebase-admin/app';
import {getFirestore,Timestamp} from 'firebase-admin/firestore';
import {createCandidateRuntime} from '../../server/candidate-runtime.mjs';
import {closedGroupReport,closedPeriodReport} from '../../server/closed-statistics.mjs';
const projectId='demo-atasst-draft-010',modes=[[1],[2],[3],[1,2],[1,3],[2,3],[1,2,3]];
const people=Array.from({length:150},(_,i)=>({person_id:['a','b'][i]??'person-'+i,display_name:'Synthetic '+i}));
const seats=Array.from({length:300},(_,i)=>({seat_id:['one','two'][i]??'seat-'+i,kind:i%2?'right':'left'}));
const dates=modes.map((_,i)=>'2026-11-'+String(i+1).padStart(2,'0'));
const raw={schema:'atasst-private-source-v1',people,seats,meeting_dates:dates.map(date=>({date,meeting_type:'A'}))};
const payload_json=JSON.stringify(raw),sha=createHash('sha256').update(payload_json).digest('hex');
const meta={updated_by:'master',source_sha256:sha,updated_at:new Date(),operation_id:'first',revision:1};
const counts=[1,2,...Array(10).fill(0)];
let app,db,api,now;
before(async()=>{
 assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8080');
 assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST,'127.0.0.1:9099');
 assert.equal(process.env.ATASST_DRAFT_CONFIRM,projectId);
 app=initializeApp({projectId},'mode-summary');db=getFirestore(app);
 const auth={app,verifyIdToken:async token=>({uid:token,firebase:{sign_in_provider:'google.com'}})};
 api=createCandidateRuntime({db,auth,projectId,expectedProjectId:projectId,mode:'DEMO_ONLY',modeSummaryV2:true,clock:()=>now});
 const seed=db.batch(),set=(path,row)=>seed.create(db.doc(path),row);
 set('userAccounts/master',{role:'MASTER_ADMIN',account_status:'ACTIVE',person_id:'owner'});set('people/owner',{user_account_uid:'master',is_active:true});
 set('sourceImportState/current',{revision:1,sha256:sha});set('sourceImportBatches/'+sha,{schema:raw.schema,payload_json,sha256:sha});
 set('groups/g',{group_id:'g'});for(const p of people)set('personGroupMemberships/'+p.person_id,{membership_id:p.person_id,person_id:p.person_id,group_id:'g',valid_from:Timestamp.fromDate(new Date('2026-01-01T00:00:00+09:00')),valid_to:null});
 await seed.commit();
});
after(async()=>{if(db)await db.terminate();if(app)await deleteApp(app);});

for(const [i,selected] of modes.entries())test('150 people / 300 seats: v2 close, reopen, correct and report modes '+selected.join('+'),async()=>{
 const day=dates[i],meetingId='meeting-'+day,revisionId='rev-1',token='master',mp='attendanceMeetings/'+meetingId,rp=mp+'/attendanceRevisions/'+revisionId;
 now=new Date(day+'T01:00:00Z');
 await api.provisioner.create({token,meetingDate:day,meetingType:'A',selectedModes:selected,expectedSourceSha:sha,expectedSourceRevision:1});
 const seed=db.batch();
 for(const n of selected){
  const path=rp+'/modeObservations/mode'+n;
  seed.create(db.doc(path),{...meta,counts:n===1?[0,people.length,0,1,0,2]:[1,2],...(n===1?{}:{guest_counts:counts})});
  if(n>1)for(const [j,p] of people.entries()){
   const seat=seats[j].seat_id;
   seed.create(db.doc(path+'/items/'+p.person_id),{...meta,person_id:p.person_id,status:'IN_PERSON',position_id:n===3?seat:null});
   if(n===3)seed.create(db.doc(path+'/seatLocks/'+seat),{person_id:p.person_id,position_id:seat,source_sha256:sha});
  }
 }
 await seed.commit();
 if(selected.includes(3)){
  const rotating=selected.length===3?people:people.slice(0,2);
  const moves=rotating.map((person,j)=>({personId:person.person_id,fromSeat:seats[j].seat_id,toSeat:seats[(j+1)%rotating.length].seat_id,revision:1}));
  const x={token,meetingId,revisionId,expectedVersion:0,operationId:'swap',moves};
  await assert.rejects(api.rotateSeats({...x,token:'unlinked'}),/MASTER_REQUIRED/);
  const r=await Promise.all([api.rotateSeats(x),api.rotateSeats(x)]);
  assert.equal(r.filter(x=>x.replayed).length,1);
  for(const result of r)assert.equal(result.saved,rotating.length);
  await assert.rejects(api.rotateSeats({...x,operationId:'stale'}),/STALE_SEAT_MOVE/);
 }
 const request={token,meetingId,revisionId,expectedVersion:0};
 async function close(req,id){
  const plan=await api.finalization.preview(req);
  await api.finalization.freeze({...req,attemptId:id,expectedDigest:plan.digest,acceptDiscrepancies:true});
  return {...req,attemptId:id,expectedDigest:plan.digest,expectedVersion:req.expectedVersion+1};
 }
 const ready=await close(request,'initial');
 if(i===1){
  const ref=db.doc('personGroupMemberships/a'),saved=(await ref.get()).data();
  await ref.delete();await assert.rejects(api.finalization.complete(ready),/MEMBERSHIP_AT_MEETING_UNRESOLVED/);await ref.create(saved);
  const duplicate=db.doc('personGroupMemberships/duplicate');await duplicate.create({...saved,membership_id:'duplicate'});await assert.rejects(api.finalization.complete(ready),/MEMBERSHIP_AT_MEETING_UNRESOLVED/);await duplicate.delete();
 }
 await api.finalization.complete(ready);
 const old=(await db.doc(rp).get()).data(),items=(await db.collection(rp+'/items').get()).docs.map(d=>d.data()),named=Math.max(...selected)>1;
 assert.equal(old.finalized_summary.schema_version,2);assert.equal(items.length,named?people.length:0);assert(items.every(x=>x.participant_type==='PERSON'));
 if(Math.max(...selected)===2)assert(items.every(x=>x.space===null&&x.seat_id===null));
 const mt=async()=>(await db.doc(mp).get()).data();
 const period=(meeting,revision,view)=>closedPeriodReport([{meeting,revision}],{from:day,to:day,view});
 assert.equal(period(await mt(),old,'all').total,people.length+3);
 assert.equal(period(await mt(),old,'regular').total,named?people.length:null);
 if(named){assert.equal(old.finalized_summary.guest.categories.length,6);assert.equal(closedGroupReport(await mt(),old,items,'g').inPerson.length,people.length);}
 const jobId='again-'+i,targetRevisionId='rev-2',tp=mp+'/attendanceRevisions/'+targetRevisionId;
 const historyCheck=i===2,ptr=db.doc('sourceImportState/current');
 const changed=JSON.stringify({...raw,people:[],seats:[]}),changedHash=createHash('sha256').update(changed).digest('hex');
 if(historyCheck){
  now=new Date('2026-12-07T00:00:00Z');
  await db.doc('sourceImportBatches/'+changedHash).create({schema:raw.schema,sha256:changedHash,payload_json:changed});
  await ptr.update({revision:2,sha256:changedHash});
  const batch=db.doc('sourceImportBatches/'+sha),saved=(await batch.get()).data();
  await batch.delete();
  const start=()=>api.reopen.start({token,jobId,meetingId,sourceRevisionId:revisionId,targetRevisionId,expectedVersion:2,reason:'test'});
  await assert.rejects(start(),/SOURCE_PAYLOAD_INVALID/);
  await batch.create({...saved,payload_json:changed});
  await assert.rejects(start(),/SOURCE_PAYLOAD_INVALID/);
  assert.equal((await db.doc(tp).get()).exists,false);
  assert.equal((await db.doc('attendanceReopenJobs/'+jobId).get()).exists,false);
  await batch.set(saved);
 }
 await api.reopen.start({token,jobId,meetingId,sourceRevisionId:revisionId,targetRevisionId,expectedVersion:2,reason:'test'});
 for(let k=0;k<items.length;k++)await api.reopen.copy({token,jobId,expectedIndex:k});
 await api.reopen.activate({token,jobId});
 for(const n of selected){const ref=db.doc(tp+'/modeObservations/mode'+n);await ref.update(n===1?{counts:[0,people.length,0,2,0,2],revision:2,operation_id:'edit'}:{counts:[2,2],guest_counts:[2,2,...Array(10).fill(0)],revision:2,operation_id:'edit'});}
 const corrected=await close({...request,revisionId:targetRevisionId,expectedVersion:1},'corrected');
 if(i===2){
  const history=db.doc('personGroupMemberships/a');
  await db.doc('groups/another').create({group_id:'another'});
  await history.update({group_id:'another'});await assert.rejects(api.finalization.complete(corrected),/HISTORICAL_MEMBERSHIP_CHANGED/);
  await history.update({group_id:'g',valid_to:'2026-11-04'});
  const next=db.doc('personGroupMemberships/a-next');await next.create({membership_id:'a-next',person_id:'a',group_id:'another',valid_from:'2026-11-04',valid_to:null});
  // A transfer on the next KST day cannot change this meeting's immutable membership.
  await api.finalization.complete(corrected);await next.delete();await history.update({valid_to:null});
 }else await api.finalization.complete(corrected);
 const fresh=(await db.doc(tp).get()).data();
 assert.equal(period(await mt(),fresh,'all').total,people.length+4);assert.equal(period(await mt(),fresh,'regular').total,named?people.length:null);
 if(historyCheck){
  assert.equal(fresh.source_sha256,sha);
  assert.equal((await ptr.get()).data().sha256,changedHash);
  await ptr.update({revision:1,sha256:sha});
 }
 assert.deepEqual((await db.doc(rp).get()).data(),old);
 assert.deepEqual((await db.collection(rp+'/items').get()).docs.map(d=>d.data()),items);
});

test('candidate master registration, suspension, old-session cutoff and recovery require issued grants',async()=>{
 const uid='new-master',person_id='new-owner',proofTime=1000,nowMs=proofTime*1000;
 const auth={app,verifyIdToken:async u=>({uid:u,auth_time:proofTime,firebase:{sign_in_provider:'google.com'}}),
  getUser:async u=>({uid:u,disabled:false,providerData:[{providerId:'google.com'}],tokensValidAfterTime:new Date(nowMs).toUTCString()})};
 const runtime=createCandidateRuntime({db,auth,projectId,expectedProjectId:projectId,mode:'DEMO_ONLY',managementCandidate:true,clock:()=>new Date(nowMs)});
 await db.doc('people/'+person_id).create({is_active:true});
 const grant=(action,redeemer_uid,version)=>({action,redeemer_uid,target_uid:uid,person_id,expected_version:version,state:'ISSUED',issued_ms:nowMs-1000,expires_ms:nowMs+1000});
 for(const [action,actor,version] of [['REGISTER',uid,0],['SUSPEND','master',1],['RECOVER',uid,2]]){
  await db.doc('operatorMasterGrants/'+action).create(grant(action,actor,version));
  await assert.rejects(runtime.redeemMasterGrant({token:'other',grantId:action}),/MASTER_GRANT_REQUIRED/);
  const r=await runtime.redeemMasterGrant({token:actor,grantId:action});
  assert.equal(r.version,version+1);assert.equal(r.account_status,action==='SUSPEND'?'SUSPENDED':'ACTIVE');
  await assert.rejects(runtime.redeemMasterGrant({token:actor,grantId:action}),/STALE_MASTER_GRANT/);
 }
});

test('role-scoped appointments, policy revision, immutable backup restore and active meeting protection',async()=>{
 const token='master',now=new Date('2026-12-06T01:00:00Z');
 const auth={app,verifyIdToken:async uid=>({uid,auth_time:1000,firebase:{sign_in_provider:uid==='mgr'?'password':'google.com'}})};
 const runtime=createCandidateRuntime({db,auth,projectId,expectedProjectId:projectId,mode:'DEMO_ONLY',clock:()=>now,managementCandidate:true}),service=runtime.sourceManagement;
 const input={schema:raw.schema,people:[{...people[0],gender:'남자',group_id:'g',group_name:'synthetic'}],
  seats:['left','center','right'].map((kind,i)=>({kind,seat_id:kind,label:kind,source_row:1,source_col:i+1,source_col_span:1})),appointments:[],vehicles:[],meeting_dates:[{date:dates[0],meeting_type:'A'}]};
 const payload=JSON.stringify(input),start=createHash('sha256').update(payload).digest('hex');
 await db.doc('sourceImportBatches/'+start).create({schema:input.schema,sha256:start,payload_json:payload});
 await db.doc('sourceImportState/current').update({revision:2,sha256:start});
 await db.doc('userAccounts/mgr').create({role:'ADMIN',account_status:'ACTIVE',person_id:'mgr-owner',auth_not_before:100,must_change_password:false});
 await db.doc('people/mgr-owner').create({is_active:true,user_account_uid:'mgr'});
 const req={token:'mgr',expectedRevision:2,expectedSha:start,reason:'synthetic',operationId:'new-appointment',
  appointment:{date:dates[0],meeting_type:'A',person_id:'a',source_row:1,source_column:1,assignment_text:'synthetic assignment'}};
 await assert.rejects(service.saveAppointment(req),/APPOINTMENT_PERMISSION_REQUIRED/);
 await service.setAppointmentPermission({token,targetUid:'mgr',allow:true,expectedVersion:0});
 const saved=await service.saveAppointment(req);assert.equal(saved.revision,3);assert((await service.saveAppointment(req)).replayed);
 await assert.rejects(service.versions({token:'mgr'}),/MASTER_REQUIRED/);
 const list=await service.versions({token});assert(list.some(x=>x.sha256===saved.sha256&&x.current));
 const undo={token,expectedRevision:3,expectedSha:saved.sha256,sha256:start,operationId:'restore-source',reason:'rehearsal'};
 await assert.rejects(service.restore({...undo,expectedRevision:2}),/STALE_SOURCE_POINTER/);
 const fix=db.doc('attendanceMeetings/block-restore');await fix.create({meeting_id:'block-restore',active_revision_id:'open'});
 await assert.rejects(service.restore(undo),/ATTENDANCE_IN_PROGRESS/);await fix.delete();
 assert.equal((await service.restore(undo)).revision,4);assert((await service.restore(undo)).replayed);
 assert.equal((await db.doc('sourceImportBatches/'+start).get()).data().payload_json,payload);
 assert((await db.doc('sourceImportBatches/'+saved.sha256).get()).exists);
 await service.setAppointmentPermission({token,targetUid:'mgr',allow:false,expectedVersion:1});
 await assert.rejects(service.saveAppointment({...req,expectedRevision:4,operationId:'again'}),/APPOINTMENT_PERMISSION_REQUIRED/);
 for(const [i,from,to] of [[0,'ACTIVE','SUSPENDED'],[1,'SUSPENDED','ACTIVE']])await runtime.admin.change({
  token,targetUid:'mgr',expectedVersion:i,expectedStatus:from,nextStatus:to,operationId:'status-'+i,reason:'synthetic test'});
 await assert.rejects(service.saveAppointment(req),/FRESH_AUTH_REQUIRED/);
});

test('recovery activation requires fresh password evidence and independent token revocation',async()=>{
 const t=Date.parse('2026-12-05T00:00:00Z'),uid='recovery-target',personId='rec-owner',job='recover-test';
 const evidence={uid,disabled:true,provider:'password',passwordUpdatedAtMs:t+1000};
 const auth={app,verifyIdToken:async u=>({uid:u,auth_time:t/1000+6,iat:t/1000+7,firebase:{sign_in_provider:u==='master'?'google.com':'password'}})};
 const runtime=createCandidateRuntime({db,auth,projectId,expectedProjectId:projectId,mode:'DEMO_ONLY',clock:()=>new Date(t+10000),readAuthState:async()=>({...evidence}),managementCandidate:true});
 await db.doc('userAccounts/'+uid).create({role:'ADMIN',account_status:'SUSPENDED',must_change_password:true,person_id:personId,admin_status_version:1});
 await db.doc('people/'+personId).create({is_active:true,user_account_uid:uid});
 await db.doc('adminResetReservations/'+uid).create({operation_id:job});
 await db.doc('adminEnrollmentJobs/'+job).create({kind:'RESET',state:'RESET_PREPARED',target_uid:uid,person_id:personId,from_version:0,created_at:new Date(t).toISOString()});
 const r={token:'master',operationId:job,passwordLoginToken:uid};
 await runtime.recoveryReview.recordTemporaryCredential(r);evidence.disabled=false;evidence.passwordUpdatedAtMs=t+4000;
 await assert.rejects(runtime.recoveryReview.complete(r),/REVOKED_SESSIONS_REQUIRED/);
 evidence.revokedBeforeSeconds=t/1000+5;
 assert.equal((await runtime.recoveryReview.complete(r)).state,'COMPLETED');
 const account=(await db.doc('userAccounts/'+uid).get()).data();
 assert.equal(account.auth_not_before,t/1000+5);assert.equal(account.must_change_password,false);assert.equal(account.account_status,'ACTIVE');
 assert(!(await db.doc('adminResetReservations/'+uid).get()).exists);
});

test('local HTTP candidate reads a verified CLOSED attempt, rejects stale sessions and requires a bearer identity',async()=>{
 const auth={app,verifyIdToken:async (token,checkRevoked)=>{assert(checkRevoked);return {uid:token,auth_time:100,firebase:{sign_in_provider:'google.com'}};}};
 const handler=createCandidateHandler({db,auth,projectId,expectedProjectId:projectId,mode:'DEMO_ONLY',modeSummaryV2:true});
 const meetingId='meeting-'+dates[0],revisionId='rev-1';
 const row=(await db.doc('attendanceMeetings/'+meetingId+'/attendanceRevisions/'+revisionId).get()).data();
 const body={meetingId,revisionId,attemptId:'initial',expectedVersion:0,expectedDigest:row.finalization_digest};
 const call=(token,bodyValue=body,host='localhost')=>handler(new Request('http://'+host+'/attendance/inspect',{
  method:'POST',headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},body:JSON.stringify(bodyValue)}));
 assert.equal((await call(null)).status,401);assert.equal((await call('master',body,'example.invalid')).status,403);
 assert.equal((await call('master',{...body,token:'other'})).status,400);
 assert.equal((await (await call('master')).json()).state,'CLOSED_CONFIRMED');
 const account=db.doc('userAccounts/master');await account.update({auth_not_before:100});
 try{assert.equal((await (await call('master')).json()).error,'FRESH_AUTH_REQUIRED');}finally{await account.update({auth_not_before:100});}
});
test('invalid seat path is rejected at source binding before constructing a database reference',()=>{
 assert.throws(()=>bindingFromSource({...raw,seats:[{seat_id:'a/b',kind:'left'}]},sha),/SOURCE_ID_INVALID/);
});

test('mode 1 requires an explicit zero and can close and reopen with an empty roster and no seats',async()=>{
 const day='2026-11-16',meetingId='meeting-'+day,token='master',mp='attendanceMeetings/'+meetingId;
 const rawZero={schema:raw.schema,people:[],seats:[],meeting_dates:[{date:day,meeting_type:'A'}]};
 const payload_json=JSON.stringify(rawZero),sha256=createHash('sha256').update(payload_json).digest('hex');
 await db.doc('sourceImportBatches/'+sha256).create({schema:raw.schema,sha256,payload_json});
 const ptr=db.doc('sourceImportState/current'),revision=(await ptr.get()).data().revision+1;
 await ptr.update({sha256,revision});now=new Date(day+'T01:00:00Z');
 const auth={app,verifyIdToken:async uid=>({uid,auth_time:110,firebase:{sign_in_provider:'google.com'}})};
 const local=createCandidateRuntime({db,auth,projectId,expectedProjectId:projectId,mode:'DEMO_ONLY',modeSummaryV2:true,clock:()=>now});
 const common={token,meetingDate:day,meetingType:'A',expectedSourceSha:sha256,expectedSourceRevision:revision};
 await assert.rejects(local.provisioner.create({...common,selectedModes:[2]}),/SOURCE_BINDING_INVALID/);
 await local.provisioner.create({...common,selectedModes:[1]});
 const req={token,meetingId,revisionId:'rev-1',expectedVersion:0},rp=mp+'/attendanceRevisions/rev-1';
 const missing=await local.finalization.preview(req);assert(missing.blockers.includes('MODE1_NOT_SAVED'));
 await assert.rejects(local.finalization.freeze({...req,attemptId:'zero',expectedDigest:missing.digest}),/INCOMPLETE_FINALIZATION_INPUT/);
 await db.doc(rp+'/modeObservations/mode1').create({...meta,source_sha256:sha256,counts:Array(6).fill(0)});
 const zero=await local.finalization.preview(req),args={...req,attemptId:'zero',expectedDigest:zero.digest};
 await local.finalization.freeze(args);await local.finalization.complete({...args,expectedVersion:1});
 const s=(await db.doc(rp).get()).data().finalized_summary;
 assert.deepEqual([s.all.in_person_count,s.all.zoom_count,s.regular,s.guest],[0,0,null,null]);
 const jobId='empty-reopen';await local.reopen.start({token,meetingId,sourceRevisionId:'rev-1',targetRevisionId:'rev-2',jobId,expectedVersion:2,reason:'confirm zero'});
 await local.reopen.activate({token,jobId});assert.equal((await db.collection(rp+'/items').get()).size,0);
});
