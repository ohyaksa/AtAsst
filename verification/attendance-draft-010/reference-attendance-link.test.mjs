import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {initializeApp,deleteApp} from 'firebase-admin/app';
import * as types from 'firebase-admin/firestore';
import {getAuth} from 'firebase-admin/auth';
import {createHash} from 'node:crypto';
import {initializeTestEnvironment,assertFails} from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import '../../source-intake-105.js';
import {attendanceMembershipAuthorityRulesCandidate} from './attendance-membership-authority-rules-candidate.mjs';
import {createReferenceExcelLab} from '../../server/reference-excel-lab.mjs';
import {createDirectReferenceReaderCandidate} from '../../atasst-reference-direct-reader-candidate.mjs';
import {createAppointmentEditRequestCandidate} from '../../atasst-appointment-edit-request-candidate.mjs';
import {createIndependentExcelCandidate} from '../../atasst-independent-excel-candidate.mjs';
import {createIndependentAppointmentReaderCandidate} from '../../atasst-independent-appointment-reader-candidate.mjs';
import {createTypedAppointmentCandidate} from '../../atasst-typed-appointment-candidate.mjs';
import {reconstructTypedAppointmentDay,reconstructTypedAppointmentAtPin} from '../../atasst-typed-appointment-replay-candidate.mjs';
import {createTypedAppointmentMonthLab} from '../../server/typed-appointment-month-lab.mjs';
import {prepareTypedAppointmentDayLab} from '../../server/typed-appointment-day-lab.mjs';
import {assertCurrentReferenceLinkLab} from '../../server/reference-attendance-link-lab.mjs';
import {stageAttendanceSourceProjectionLab} from '../../server/attendance-source-projection-lab.mjs';
import {projectAttendanceSourceCandidate} from '../../attendance-source-projection-candidate.mjs';
import {createProjectedHorizonLab} from '../../server/projected-horizon-lab.mjs';
import {provisionProjectedMeetingLab,publishProjectedDayLab} from '../../server/projected-meeting-provision-lab.mjs';
import {createSparkSeatCycleLab} from '../../server/spark-seat-cycle-lab.mjs';
import {createCandidateHandler} from '../../server/candidate-handler.mjs';
import {exportOperationalArchiveLab,verifyOperationalArchiveLab,recoverOperationalArchiveLab} from '../../server/operational-archive-candidate.mjs';
import {projectSparkClosed} from '../../attendance-spark-statistics-candidate.mjs';
import {publishManifestLab} from '../../server/manifest-publisher-lab.mjs';
import {createAttendanceLifecycleWorkflow} from '../../attendance-lifecycle-workflow-candidate.mjs';
import {createObservationStore,bindingFromSource} from '../../attendance-mode-store.mjs';
const project='demo-atasst-draft-010';
let app,db,env;
before(async()=>{
 if(process.env.ATASST_DRAFT_CONFIRM!==project||process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.FIREBASE_AUTH_EMULATOR_HOST!=='127.0.0.1:9099')throw Error('DEMO_ONLY');
 app=initializeApp({projectId:project},'reference-attendance-link');db=types.getFirestore(app);
 env=await initializeTestEnvironment({projectId:project,firestore:{host:'127.0.0.1',port:8080,rules:process.env.ATASST_PHONE_PREP==="1"?(await import("./phone-preparation-rules.mjs")).phonePreparationRules():attendanceMembershipAuthorityRulesCandidate()}});
});
after(async()=>{await env?.cleanup();await db?.terminate();if(app)await deleteApp(app);});
async function seed(label,multiple=false,futureDays=0,appointmentCollision=false,rosterSize=0,twoDayAppointments=false,phoneBootstrap=false,sameDayRoles=false){
 await env.clearFirestore();
 const email='link-'+label+'@example.invalid',res=await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=demo-only',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({requestUri:'http://localhost',postBody:new URLSearchParams({providerId:'google.com',id_token:JSON.stringify({sub:email,email,email_verified:true})}).toString(),returnSecureToken:true})});
 assert(res.ok);const {localId:uid,idToken:token}=await res.json();
 const day=new Date(Date.now()+9*3600000).toISOString().slice(0,10),period=day.slice(0,7),type='WEEKEND',p='p1',g='g1';
 const source={schema:'atasst-private-source-v1',people:[{person_id:p,display_name:'Synthetic member',gender:'남자',group_id:g,group_name:'Synthetic group'}],vehicles:[],meeting_dates:[{date:day,meeting_type:type}],appointments:[{date:day,meeting_type:type,person_id:p,assignment_text:'사회',source_row:1,source_column:1}],seats:['left','center','right'].map((kind,i)=>({seat_id:'s'+i,kind,label:'S'+i,source_row:1,source_col:i+1,source_col_span:1})),source_files:[]};
 for(let i=1;i<=futureDays;i++){const d=new Date(Date.parse(day)+i*7*86400000).toISOString().slice(0,10);source.meeting_dates.push({date:d,meeting_type:phoneBootstrap?'WEEKDAY':type});}
 if(multiple)source.people.push({person_id:'p2',display_name:'Synthetic second',gender:'여자',group_id:g,group_name:'Synthetic group'});
 if(multiple===3)source.people.push({person_id:'p3',display_name:'Synthetic third',gender:'남자',group_id:g,group_name:'Synthetic group'});
 if(rosterSize){
  assert(Number.isSafeInteger(rosterSize)&&rosterSize>=3&&rosterSize<=150&&multiple===3);
  for(let i=4;i<=rosterSize;i++)source.people.push({person_id:'p'+i,display_name:'Synthetic '+i,gender:i%2?'남자':'여자',group_id:g,group_name:'Synthetic group'});
  source.seats=Array.from({length:300},(_,i)=>({seat_id:'s'+i,kind:['left','center','right'][i%3],label:'S'+i,source_row:1+Math.floor(i/30),source_col:1+i%30,source_col_span:1}));
 }
 if(sameDayRoles)source.appointments.push({...source.appointments[0],assignment_text:'기도',source_column:2});
 if(twoDayAppointments){assert(futureDays>=1);for(const d of source.meeting_dates.slice(1,twoDayAppointments===3?undefined:2))source.appointments.push({...source.appointments[0],date:d.date});}
 if(appointmentCollision){source.appointments.push({...source.appointments[0],person_id:'p3',source_row:2});source.appointments.push({...source.appointments[0],person_id:'p2',assignment_text:'공개 강연 제1번',source_row:3});}
 const payload_json=JSON.stringify(source),sha256=createHash('sha256').update(payload_json).digest('hex'),raw={schema:source.schema,sha256,payload_json};
 const pointer={sha256,revision:1},t=types.Timestamp.fromMillis(Date.parse('2020-01-01T00:00:00+09:00')),membership={person_id:p,group_id:g,valid_from:t,valid_to:null};
 const writes=[],put=(path,data)=>writes.push([path,data]);
 put('sourceImportState/current',pointer);put('sourceImportBatches/'+sha256,raw);
 put('sparkSourceActivity/current',{schema:'spark-source-activity-v1',version:0,active_meeting_id:null,active_revision_id:null});put('sparkMembershipEpoch/current',{schema:'spark-membership-epoch-v1',version:0,last_correction_id:null});
 put('userAccounts/'+uid,{role:'MASTER_ADMIN',account_status:'ACTIVE',person_id:p});
 put('people/'+p,{person_id:p,display_name:source.people[0].display_name,is_active:true,user_account_uid:uid});
 put('groups/'+g,{group_id:g});put('personMembershipControls/'+p,{person_id:p,membership_revision:0});
 put('personGroupMemberships/h1',{...membership,membership_id:'h1',revision:1});
 put('attendanceParticipants/'+p,{display_name:source.people[0].display_name,is_active:true});put('attendanceParticipants/'+p+'/groupMemberships/h1',membership);
 if(multiple){const row={...membership,person_id:'p2'};put('people/p2',{person_id:'p2',display_name:'Synthetic second',is_active:true});put('personMembershipControls/p2',{person_id:'p2',membership_revision:0});put('personGroupMemberships/h2',{...row,membership_id:'h2',revision:1});put('attendanceParticipants/p2',{display_name:'Synthetic second',is_active:true});put('attendanceParticipants/p2/groupMemberships/h2',row);}
 if(multiple===3){const row={...membership,person_id:'p3'};put('people/p3',{person_id:'p3',display_name:'Synthetic third',is_active:true});put('personMembershipControls/p3',{person_id:'p3',membership_revision:0});put('personGroupMemberships/h3',{...row,membership_id:'h3',revision:1});put('attendanceParticipants/p3',{display_name:'Synthetic third',is_active:true});put('attendanceParticipants/p3/groupMemberships/h3',row);}
 if(rosterSize)for(const person of source.people.slice(3)){
  const k=person.person_id,h='h'+k.slice(1),row={...membership,person_id:k};
  put('people/'+k,{person_id:k,display_name:person.display_name,is_active:true});put('personMembershipControls/'+k,{person_id:k,membership_revision:0});put('personGroupMemberships/'+h,{...row,membership_id:h,revision:1});put('attendanceParticipants/'+k,{display_name:person.display_name,is_active:true});put('attendanceParticipants/'+k+'/groupMemberships/'+h,row);
 }
 for(let i=0;i<writes.length;i+=350){const b=db.batch();for(const [path,data] of writes.slice(i,i+350))if(!phoneBootstrap||path.startsWith("sourceImport")||path.startsWith("userAccounts/")||path==="people/p1")b.create(db.doc(path),data);await b.commit();}
 const api=createReferenceExcelLab({db,auth:getAuth(app)});
 const topics=Array.from({length:194},(_,i)=>({number:i+1,title:i<162?'Synthetic title '+i:'사용하지 않음',active:i<162}));
 const initReference=()=>api.initialize({token,confirmed:true,candidate:{part:'other',public_talk_topics:topics,derived_talk_dates:topics.map(t=>({number:t.number,dates:[]}))}});
 if(!phoneBootstrap)await initReference();
 const inspect=()=>db.runTransaction(tx=>assertCurrentReferenceLinkLab({db,tx,pointer,raw}),{readOnly:true});
 assert.equal((await inspect()).state,phoneBootstrap?'LEGACY_ONLY':'MATCHED');
 const req={db,types,projectId:project,meetingDate:day,meetingType:type,expectedSourceSha:sha256,expectedSourceRevision:1,confirmed:true,requireMembershipEpoch:true};
 if(!phoneBootstrap)await publishManifestLab(req);
 const d=env.authenticatedContext(uid,{auth_time:Math.floor(Date.now()/1000),firebase:{sign_in_provider:'google.com'}}).firestore();
 let n=0;const flow=createAttendanceLifecycleWorkflow({db:d,sdk,enabled:true,session:()=>({uid,same:()=>true}),canMutate:()=>true,operationId:()=> 'link-'+(++n)});
 const provision=()=>flow.provision({meetingDate:day,meetingType:type,selectedModes:[1],expectedSourceSha:sha256,expectedSourceRevision:1},{confirmed:true});
 const update=async()=>{const month=await api.month({token,period});await api.updateAppointment({token,period,index:0,revision:month.revision,personId:p,assignment:'변경된 합성 임명',operationId:'reference-update',confirmed:true});assert.notEqual((await api.load({token})).sourceState.sha256,sha256);};
 return {flow,provision,update,inspect,initReference,req,d,uid,day,raw,source,pointer,api,token};
}
test('Work staged change blocks stale trusted manifest and stale protected client provisioning',async()=>{
 const x=await seed('diverged');
 await x.update();await assert.rejects(x.inspect(),/REFERENCE_ATTENDANCE_SOURCE_DIVERGED/);
 await assert.rejects(publishManifestLab(x.req),/REFERENCE_ATTENDANCE_SOURCE_DIVERGED/);
 await assertFails(sdk.updateDoc(sdk.doc(x.d,'excelReferenceLab','current'),{sourceSha:x.raw.sha256}));
 await assert.rejects(x.provision());
 assert.equal((await db.doc('attendanceMeetingDays/'+x.day).get()).exists,false);
 assert.deepEqual((await db.doc('sourceImportState/current').get()).data(),x.pointer);
});
test('matched Work source permits closure; staged reference change cannot rewrite existing official pin or reopened data',async()=>{
 const x=await seed('historical');let s=await x.provision();
 const pinned=await x.flow.pinnedInput(s),store=createObservationStore({db:x.d,sdk,getUid:()=>x.uid,sessionValid:u=>u===x.uid}),ctx=await store.connect(s.meetingId,s.revisionId,bindingFromSource(pinned.source,pinned.sourceSha,s.selectedModes));
 await store.save(ctx,1,{counts:[1,0,0,0,0,0],expectedRevision:0,operationId:'save-first'});
 s=await x.flow.lock(s,{confirmed:true});const v=await x.flow.review(s);
 let proof;do{proof=await x.flow.advanceProof(s,{steps:4});}while(!proof.observationProofComplete);
 const closed=await x.flow.close(s,{token:v.token,confirmed:true});assert.equal(closed.totals.total,1);
 const path='attendanceMeetings/'+s.meetingId+'/attendanceRevisions/'+s.revisionId,before=(await db.doc(path).get()).data();
 await x.update();
 assert.equal((await x.flow.readOfficial(x.day)).totals.total,1);
 assert.deepEqual((await db.doc('sourceImportBatches/'+x.raw.sha256).get()).data(),x.raw);
 s=await x.flow.inspect(x.day);s=await x.flow.beginReopen(s,{confirmed:true});
 let copy;do{copy=await x.flow.advanceCopy(s,{steps:4});}while(!copy.copyComplete);
 s=await x.flow.activateCopy(s,{confirmed:true});
 assert.equal((await x.flow.pinnedInput(s)).sourceSha,x.raw.sha256);
 assert.deepEqual((await x.flow.pinnedInput(s)).source,x.source);
 s=await x.flow.abandon(s,{confirmed:true});assert.equal(s.state,'CLOSED');
 assert.deepEqual((await db.doc(path).get()).data(),before);
 assert.equal((await x.flow.readOfficial(x.day)).totals.total,1);
});

test('oversized cumulative reference creates a bounded day-only projection without truncating same-day rows',async()=>{
 const days=Array.from({length:30},(_,i)=>({date:'2027-01-'+String(i+1).padStart(2,'0'),meeting_type:'WEEKEND'}));
 const source={schema:'atasst-private-source-v1',people:[{person_id:'p',display_name:'Synthetic',gender:'남자',group_id:'g',group_name:'Synthetic'}],seats:['left','center','right'].map((kind,i)=>({seat_id:'s'+i,kind,label:kind,source_row:1,source_col:i+1,source_col_span:1})),vehicles:[{person_id:'p',plate_last4:'0000'}],meeting_dates:days,appointments:Array.from({length:450},(_,i)=>({date:days[i%30].date,meeting_type:'WEEKEND',person_id:'p',source_row:i+1,assignment_text:'Synthetic '.repeat(120),extension:{index:i}})),source_files:[],custom_root:{keepInFull:true}};
 const envelope=s=>{const payload_json=JSON.stringify(s);return {schema:s.schema,payload_json,sha256:createHash('sha256').update(payload_json).digest('hex')}};
 const full=envelope(source);assert(Buffer.byteLength(full.payload_json)>262143);
 const plan=await projectAttendanceSourceCandidate({fullRaw:full,meetingDate:days[0].date,meetingType:'WEEKEND'});
 const output=JSON.parse(plan.raw.payload_json);
 assert(plan.bytes<262143);assert.equal(plan.fullSourceSha,full.sha256);assert.equal(plan.activationAllowed,false);
 assert.deepEqual(output.people,source.people);assert.deepEqual(output.seats,source.seats);assert.deepEqual(output.appointments,source.appointments.filter(a=>a.date===days[0].date));assert.deepEqual(output.vehicles,[]);
 assert.equal(JSON.parse(full.payload_json).appointments.length,450);
 await assert.rejects(projectAttendanceSourceCandidate({fullRaw:envelope({...source,appointments:source.appointments.map(a=>({...a,date:days[0].date}))}),meetingDate:days[0].date,meetingType:'WEEKEND'}),/CAPACITY_EXCEEDED/);
});
test('actual staged Work snapshot projection verifies partition, source version and protected activity; never promotes legacy pointer',async()=>{
 const x=await seed('projection');await x.update();
 const latest=(await x.api.load({token:x.token})).sourceState;
 const req={db,projectId:project,expectedSourceSha:latest.sha256,expectedSourceRevision:latest.revision,meetingDate:x.day,meetingType:'WEEKEND',confirmed:true};
 await assert.rejects(stageAttendanceSourceProjectionLab({...req,expectedSourceSha:x.raw.sha256}),/REFERENCE_STALE/);
 const result=await stageAttendanceSourceProjectionLab(req);assert.deepEqual(await stageAttendanceSourceProjectionLab(req),result);
 const record=(await db.doc('attendanceSourceProjectionLab/'+result.receiptId).get()).data();
 assert.equal(record.provenance.legacySourceSha,x.raw.sha256);assert.equal(record.provenance.fullSourceSha,latest.sha256);
 assert.deepEqual(JSON.parse(record.raw.payload_json).appointments,latest.data.appointments);
 assert.deepEqual((await db.doc('sourceImportState/current').get()).data(),x.pointer);
 assert.deepEqual((await db.doc('sourceImportBatches/'+x.raw.sha256).get()).data(),x.raw);
 assert.equal((await db.doc('attendanceMeetingDays/'+x.day).get()).exists,false);
 await assertFails(sdk.getDoc(sdk.doc(x.d,'attendanceSourceProjectionLab',result.receiptId)));
 const gate=db.doc('sparkSourceActivity/current');await gate.update({active_meeting_id:'busy',active_revision_id:'rev-1'});
 try{await assert.rejects(stageAttendanceSourceProjectionLab(req),/ATTENDANCE_ACTIVE/);}finally{await gate.update({active_meeting_id:null,active_revision_id:null});}
 const head=(await db.doc('excelReferenceLab/current').get()).data(),original=db.doc('excelReferenceLab/current/originals/'+head.original),old=(await original.get()).data();
 await original.update({body:'{}'});try{await assert.rejects(stageAttendanceSourceProjectionLab(req),/OBJECT_INVALID/);}finally{await original.set(old);}
});

test('trusted projected-day provisioning, protected mode observations, closure and historical reopen keep full source unchanged',async()=>{
 const x=await seed('projected-provision');await x.update();
 const latest=(await x.api.load({token:x.token})).sourceState,req={db,types,projectId:project,expectedSourceSha:latest.sha256,expectedSourceRevision:latest.revision,meetingDate:x.day,meetingType:'WEEKEND',confirmed:true};
 const staged=await stageAttendanceSourceProjectionLab(req);
 const args={...req,auth:getAuth(app),token:x.token,receiptId:staged.receiptId,selectedModes:[1],enabled:true};
 await assertFails(sdk.setDoc(sdk.doc(x.d,'attendanceProjectedDays',x.day),{receiptId:staged.receiptId}));
 await assertFails(sdk.setDoc(sdk.doc(x.d,'attendanceProjectedBatches',staged.projectionSha),{sha256:staged.projectionSha}));
 await assert.rejects(provisionProjectedMeetingLab({...args,enabled:false}),/LAB_ONLY/);
 await assert.rejects(provisionProjectedMeetingLab({...args,receiptId:'0'.repeat(64)}),/STAGED_PLAN_STALE/);
 const created=await provisionProjectedMeetingLab(args);
 assert.equal(created.sourceSha,staged.projectionSha);
 let s=await x.flow.inspect(x.day),p=await x.flow.pinnedInput(s);
 assert.equal(s.state,'OPEN');assert.deepEqual(p.source.appointments,latest.data.appointments);
 const store=createObservationStore({db:x.d,sdk,getUid:()=>x.uid,sessionValid:u=>u===x.uid});
 const ctx=await store.connect(s.meetingId,s.revisionId,bindingFromSource(p.source,p.sourceSha,s.selectedModes));
 await store.save(ctx,1,{counts:[0,1,0,0,0,0],expectedRevision:0,operationId:'projected-first'});
 s=await x.flow.lock(s,{confirmed:true});let v=await x.flow.review(s),proof;
 do{proof=await x.flow.advanceProof(s,{steps:4});}while(!proof.observationProofComplete);
 assert.equal((await x.flow.close(s,{token:v.token,confirmed:true})).totals.total,1);
 const original=(await db.doc('attendanceMeetings/'+s.meetingId+'/attendanceRevisions/rev-1').get()).data();
 s=await x.flow.inspect(x.day);s=await x.flow.beginReopen(s,{confirmed:true});let copy;
 do{copy=await x.flow.advanceCopy(s,{steps:4});}while(!copy.copyComplete);
 s=await x.flow.activateCopy(s,{confirmed:true});p=await x.flow.pinnedInput(s);
 assert.equal(p.sourceSha,created.sourceSha);
 const c2=await store.connect(s.meetingId,s.revisionId,bindingFromSource(p.source,p.sourceSha,s.selectedModes));
 await store.save(c2,1,{counts:[0,2,0,0,0,0],expectedRevision:1,operationId:'projected-second'});
 s=await x.flow.lock(s,{confirmed:true});v=await x.flow.review(s);
 do{proof=await x.flow.advanceProof(s,{steps:4});}while(!proof.observationProofComplete);
 assert.equal((await x.flow.close(s,{token:v.token,confirmed:true})).totals.total,2);
 assert.deepEqual((await db.doc('attendanceMeetings/'+s.meetingId+'/attendanceRevisions/rev-1').get()).data(),original);
 assert.deepEqual((await db.doc('sourceImportState/current').get()).data(),x.pointer);
 assert.deepEqual((await db.doc('sourceImportBatches/'+x.raw.sha256).get()).data(),x.raw);
 assert.equal((await x.api.load({token:x.token})).sourceState.sha256,latest.sha256);
 // Full integrated Firestore archive, separate blank recovery target. Auth credentials excluded.
 const destination='demo-atasst-integrated-recovery',targetApp=initializeApp({projectId:destination},'integrated-recovery'),target=types.getFirestore(targetApp);
 let targetEnv;
 try{
  const opts={db,types,projectId:project,quiescent:true},archive=await exportOperationalArchiveLab(opts),body=verifyOperationalArchiveLab(archive,opts);
  const paths=new Set(body.documents.map(d=>d.path));
  for(const path of ['excelReferenceLab/current','sourceImportState/current','sourceImportBatches/'+x.raw.sha256,'attendanceSourceProjectionLab/'+created.receiptId,'attendanceProjectedBatches/'+created.sourceSha,'attendanceProjectedDays/'+x.day,'sparkManifestVersions/'+created.manifestSha,'attendanceMeetings/'+s.meetingId+'/attendanceRevisions/rev-1','attendanceMeetings/'+s.meetingId+'/attendanceRevisions/rev-2'])assert(paths.has(path),path);
  const restored=await recoverOperationalArchiveLab(archive,{db:target,types,projectId:destination,quiescent:true,confirmed:true});
  assert.equal(restored.verified,true);assert.equal(restored.documentCount,body.documents.length);assert.equal(restored.authCredentialsIncluded,false);
  const path='attendanceMeetings/'+s.meetingId,old=(await target.doc(path+'/attendanceRevisions/rev-1').get()).data(),meet=(await target.doc(path).get()).data(),rev=(await target.doc(path+'/attendanceRevisions/rev-2').get()).data();
  assert.deepEqual(old,original);assert.equal(meet.latest_finalized_revision_id,'rev-2');assert.equal(rev.state,'CLOSED');
  targetEnv=await initializeTestEnvironment({projectId:destination,firestore:{host:'127.0.0.1',port:8080,rules:attendanceMembershipAuthorityRulesCandidate()}});
  const d=targetEnv.authenticatedContext(x.uid,{auth_time:Math.floor(Date.now()/1000),firebase:{sign_in_provider:'google.com'}}).firestore();
  const f=createAttendanceLifecycleWorkflow({db:d,sdk,enabled:true,session:()=>({uid:x.uid,same:()=>true}),canMutate:()=>false});
  const official=await f.readOfficial(x.day);assert.equal(official.totals.total,2);assert.equal(official.revisionId,'rev-2');assert.equal(projectSparkClosed(meet,rev,official).revision.finalized_summary.schema_version,2);
  await assertFails(sdk.updateDoc(sdk.doc(d,path+'/attendanceRevisions/rev-1'),{state:'OPEN'}));
  assert.deepEqual((await db.doc(path+'/attendanceRevisions/rev-1').get()).data(),original);
 }finally{await targetEnv?.cleanup();await target.terminate();await deleteApp(targetApp);}
});

test('trusted Spark seat cycle is atomic, checks stale CAS, rejects legacy endpoints, and reopens with preserved locks',async()=>{
 const x=await seed('seat-cycle',true),auth=getAuth(app),api=createSparkSeatCycleLab({db,types,auth,projectId:project,enabled:true});
 const handler=createCandidateHandler({db,types,auth,projectId:project,expectedProjectId:project,mode:'DEMO_ONLY',modeSummaryV2:true,managementCandidate:true,lifecycleLab:true});
 const call=(path,body,token=x.token)=>handler(new Request('http://127.0.0.1'+path,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+token},body:JSON.stringify(body)}));
 assert.equal((await call('/attendance/rotate',{})).status,404);assert.equal((await call('/source/restore',{})).status,404);
 let s=await x.flow.provision({meetingDate:x.day,meetingType:'WEEKEND',selectedModes:[3],expectedSourceSha:x.raw.sha256,expectedSourceRevision:1},{confirmed:true});
 const pinned=await x.flow.pinnedInput(s),binding=bindingFromSource(pinned.source,pinned.sourceSha,s.selectedModes);
 const store=createObservationStore({db:x.d,sdk,getUid:()=>x.uid,sessionValid:u=>u===x.uid,rotateSeats:async req=>{const res=await call('/spark/seat-cycle',req);const out=await res.json();if(!res.ok)throw Error(out.error);return out;}});
 let c=await store.connect(s.meetingId,s.revisionId,binding);
 await store.save(c,3,{counts:[0,0],guestCounts:Array(12).fill(0),expectedRevision:0,operationId:'guest-zero'});
 await store.save(c,3,{personId:'p1',value:'s0',expectedRevision:0,operationId:'person-one'});
 await store.save(c,3,{personId:'p2',value:'s1',expectedRevision:0,operationId:'person-two'});
 const moves=[{personId:'p1',fromSeat:'s0',toSeat:'s1',revision:1},{personId:'p2',fromSeat:'s1',toSeat:'s0',revision:1}],req={token:x.token,meetingId:s.meetingId,revisionId:s.revisionId,expectedVersion:s.version,operationId:'cycle-one',moves};
 await assert.rejects(api({...req,moves:[moves[0],{...moves[1],revision:99}]}),/STALE_SEAT_MOVE/);
 await assert.rejects(api({...req,moves:[moves[0],{...moves[1],toSeat:'s2'}]}),/CLOSED_PERMUTATION_REQUIRED/);
 assert.equal((await store.load(c,3)).values.get('p1'),'s0');
 assert.equal(await store.saveSeatCycle(c,moves,req.operationId),2);
 assert.deepEqual(await api(req),{saved:2,replayed:true});
 const swapped=await store.load(c,3);assert.equal(swapped.values.get('p1'),'s1');assert.equal(swapped.values.get('p2'),'s0');
 await assert.rejects(api({...req,operationId:'cycle-stale'}),/STALE_SEAT_MOVE/);
 s=await x.flow.lock(s,{confirmed:true});await assert.rejects(api(req),/REVISION_NOT_OPEN/);
 const v=await x.flow.review(s);let proof;do{proof=await x.flow.advanceProof(s,{steps:4});}while(!proof.observationProofComplete);
 const closed=await x.flow.close(s,{token:v.token,confirmed:true});assert.equal(closed.totals.total,2);assert.equal(closed.rows.find(p=>p.person_id==='p1').seat_id,'s1');
 s=await x.flow.inspect(x.day);s=await x.flow.beginReopen(s,{confirmed:true});let copy;do{copy=await x.flow.advanceCopy(s,{steps:4});}while(!copy.copyComplete);
 s=await x.flow.activateCopy(s,{confirmed:true});const p2=await x.flow.pinnedInput(s);c=await store.connect(s.meetingId,s.revisionId,bindingFromSource(p2.source,p2.sourceSha,s.selectedModes));
 assert.equal((await store.load(c,3)).values.get('p1'),'s1');assert.equal(await store.saveSeatCycle(c,moves.map(z=>({...z,fromSeat:z.toSeat,toSeat:z.fromSeat,revision:2})),'cycle-second'),2);
 assert.equal((await store.load(c,3)).values.get('p1'),'s0');assert.equal((await x.flow.readOfficial(x.day)).rows.find(p=>p.person_id==='p1').seat_id,'s1');
});

test('two-seat client exchange works without a trusted server, denies incomplete and unauthorized writes',async()=>{
 const x=await seed('direct-seat-swap',true),f=x.flow;
 let s=await f.provision({meetingDate:x.day,meetingType:'WEEKEND',selectedModes:[3],expectedSourceSha:x.raw.sha256,expectedSourceRevision:1},{confirmed:true});
 const p=await f.pinnedInput(s),binding=bindingFromSource(p.source,p.sourceSha,s.selectedModes);
 const store=createObservationStore({db:x.d,sdk,getUid:()=>x.uid,sessionValid:u=>u===x.uid,directSeatSwap:true}),c=await store.connect(s.meetingId,s.revisionId,binding);
 await store.save(c,3,{counts:[0,0],guestCounts:Array(12).fill(0),expectedRevision:0,operationId:'guest-zero'});
 await store.save(c,3,{personId:'p1',value:'s0',expectedRevision:0,operationId:'person-one'});
 await store.save(c,3,{personId:'p2',value:'s1',expectedRevision:0,operationId:'person-two'});
 const path='attendanceMeetings/'+s.meetingId+'/attendanceRevisions/'+s.revisionId+'/modeObservations/mode3',doc=(kind,k)=>sdk.doc(x.d,path,kind,k),stamp=sdk.serverTimestamp();
 await assertFails(sdk.updateDoc(doc('seatLocks','s0'),{person_id:'p2',updated_by:x.uid,updated_at:stamp}));
 const incomplete=sdk.writeBatch(x.d);incomplete.update(doc('items','p1'),{position_id:'s1',revision:2,operation_id:'incomplete',updated_by:x.uid,updated_at:stamp});incomplete.update(doc('seatLocks','s1'),{person_id:'p1',updated_by:x.uid,updated_at:stamp});await assertFails(incomplete.commit());
 const moves=[{personId:'p1',fromSeat:'s0',toSeat:'s1',revision:1},{personId:'p2',fromSeat:'s1',toSeat:'s0',revision:1}];
 await assert.rejects(store.saveSeatCycle(c,[moves[0],{...moves[1],revision:5}],'stale'),/STALE_SEAT_MOVE/);
 assert.equal(await store.saveSeatCycle(c,moves,'direct-swap'),2);
 const loaded=await store.load(c,3);assert.equal(loaded.values.get('p1'),'s1');assert.equal(loaded.values.get('p2'),'s0');
 const admin=env.authenticatedContext('unauthorized',{auth_time:Math.floor(Date.now()/1000),firebase:{sign_in_provider:'google.com'}}).firestore();
 await assertFails(sdk.updateDoc(sdk.doc(admin,path,'seatLocks','s1'),{person_id:'p2',updated_by:'unauthorized',updated_at:sdk.serverTimestamp()}));
 const revert=moves.map(z=>({...z,fromSeat:z.toSeat,toSeat:z.fromSeat,revision:2}));
 s=await f.lock(s,{confirmed:true});await assert.rejects(store.saveSeatCycle(c,revert,'locked'));
 const v=await f.review(s);let proof;do{proof=await f.advanceProof(s,{steps:4});}while(!proof.observationProofComplete);
 const official=await f.close(s,{token:v.token,confirmed:true});assert.equal(official.totals.total,2);assert.equal(official.rows.find(x=>x.person_id==='p1').seat_id,'s1');
 s=await f.inspect(x.day);s=await f.beginReopen(s,{confirmed:true});let copy;do{copy=await f.advanceCopy(s,{steps:4});}while(!copy.copyComplete);
 s=await f.activateCopy(s,{confirmed:true});const pp=await f.pinnedInput(s),cc=await store.connect(s.meetingId,s.revisionId,bindingFromSource(pp.source,pp.sourceSha,s.selectedModes));
 assert.equal(await store.saveSeatCycle(cc,revert,'direct-history'),2);assert.equal((await f.readOfficial(x.day)).rows.find(x=>x.person_id==='p1').seat_id,'s1');
});

test('prepublish approved source; direct smartphone provisioning rejects stale Work head and preserves legacy source',async()=>{
 const x=await seed('prepared-client'),auth=getAuth(app),publish=async()=>{
  const latest=(await x.api.load({token:x.token})).sourceState;
  const q={db,types,projectId:project,expectedSourceSha:latest.sha256,expectedSourceRevision:latest.revision,meetingDate:x.day,meetingType:'WEEKEND',confirmed:true};
  const staged=await stageAttendanceSourceProjectionLab(q);
  return publishProjectedDayLab({...q,auth,token:x.token,receiptId:staged.receiptId,enabled:true});
 };
 const old=await publish();assert.equal(old.preparedOnly,true);assert.equal((await db.doc('attendanceMeetingDays/'+x.day).get()).exists,false);
 const f=x.flow,input=a=>({projectedApproval:true,meetingDate:x.day,meetingType:a.meetingType,selectedModes:[1],expectedReceiptId:a.receiptId,expectedFullSourceSha:a.fullSourceSha,expectedFullSourceRevision:a.fullSourceRevision});
 let approved=await f.inspectProjectedApproval(x.day);assert.equal(approved.receiptId,old.receiptId);
 await assert.rejects(x.provision());await f.inspect(x.day);
 const oldBinding=(await db.doc('attendanceProjectedDays/'+x.day).get()).data(),manifest=(await db.doc('sparkManifestVersions/'+oldBinding.manifestSha).get()).data().manifest;
 await x.update();
 await assert.rejects(f.inspectProjectedApproval(x.day),/PROJECTED_WORK_SOURCE_STALE/);
 await assert.rejects(f.provision(input(approved),{confirmed:true}),/PROJECTED_WORK_SOURCE_STALE/);await f.inspect(x.day);
 // Do not rely on the client-side check: a forged direct atomic bundle is
 // still rejected by the mandatory prepared revision authority rule.
 {
 const m=oldBinding.meetingId,r=oldBinding.revisionId,day=x.day,p=oldBinding,b=sdk.writeBatch(x.d);
 b.set(sdk.doc(x.d,'attendanceMeetings',m),{meeting_id:m,meeting_date:day,meeting_type:p.meetingType,active_revision_id:r,pending_revision_id:null,latest_finalized_revision_id:null});
 b.set(sdk.doc(x.d,'attendanceMeetings',m,'attendanceRevisions',r),{meeting_id:m,revision_id:r,revision_no:1,state:'OPEN',version:0,item_document_count:0,source_sha256:p.projectionSha,roster_ids:manifest.roster_ids,seat_ids:manifest.seat_ids,selected_modes:[1],lock_contract:'spark-lock-v1',approved_manifest_sha256:p.manifestSha,approved_manifest_day:day,projected_source_receipt_id:p.receiptId,projected_legacy_source_sha256:p.legacySourceSha,projected_legacy_source_revision:p.legacySourceRevision});
 b.set(sdk.doc(x.d,'attendanceMeetingDays',day),{date:day,meeting_type:p.meetingType,source_sha256:p.projectionSha,meeting_id:m,revision_id:r});
 b.update(sdk.doc(x.d,'sparkSourceActivity','current'),{active_meeting_id:m,active_revision_id:r,version:1});
 await assertFails(b.commit());
 }
 assert.equal((await db.doc('attendanceMeetingDays/'+x.day).get()).exists,false);
 const next=await publish();assert.notEqual(next.receiptId,old.receiptId);
 approved=await f.inspectProjectedApproval(x.day);assert.equal(approved.receiptId,next.receiptId);
 await assert.rejects(f.provision(input(old),{confirmed:true}),/APPROVAL_CHANGED/);await f.inspect(x.day);
 await assertFails(sdk.updateDoc(sdk.doc(x.d,'attendanceProjectedDays',x.day),{receiptId:old.receiptId}));
 let s=await f.provision(input(approved),{confirmed:true});
 const p=await f.pinnedInput(s);assert.equal(p.sourceSha,next.projectionSha);
 const store=createObservationStore({db:x.d,sdk,getUid:()=>x.uid,sessionValid:u=>u===x.uid}),c=await store.connect(s.meetingId,s.revisionId,bindingFromSource(p.source,p.sourceSha,s.selectedModes));
 await store.save(c,1,{counts:[1,0,0,0,0,0],expectedRevision:0,operationId:'phone-first'});
 s=await f.lock(s,{confirmed:true});const v=await f.review(s);let proof;do{proof=await f.advanceProof(s,{steps:4});}while(!proof.observationProofComplete);
 assert.equal((await f.close(s,{token:v.token,confirmed:true})).totals.total,1);
 assert.deepEqual((await db.doc('sourceImportState/current').get()).data(),x.pointer);
 assert.equal((await db.doc('attendanceSourceProjectionLab/'+old.receiptId).get()).exists,true);
 await assert.rejects(publish(),/PROJECTION_EXISTING_MEETING/);
});

test('direct three-seat permutation is atomic on legacy and projected source, rejects partial writes and preserves CLOSED',async()=>{
 for(const projected of [false,true]){
  const x=await seed('three-cycle-'+projected,3),f=x.flow;
  let s;
  if(projected){
   await x.update();const latest=(await x.api.load({token:x.token})).sourceState,q={db,types,projectId:project,expectedSourceSha:latest.sha256,expectedSourceRevision:latest.revision,meetingDate:x.day,meetingType:'WEEKEND',confirmed:true};
   const staged=await stageAttendanceSourceProjectionLab(q);
   const prepared=await publishProjectedDayLab({...q,auth:getAuth(app),token:x.token,receiptId:staged.receiptId,enabled:true});
   s=await f.provision({projectedApproval:true,meetingDate:x.day,meetingType:'WEEKEND',selectedModes:[3],expectedReceiptId:prepared.receiptId,expectedFullSourceSha:prepared.fullSourceSha,expectedFullSourceRevision:prepared.fullSourceRevision},{confirmed:true});
  }else s=await f.provision({meetingDate:x.day,meetingType:'WEEKEND',selectedModes:[3],expectedSourceSha:x.raw.sha256,expectedSourceRevision:1},{confirmed:true});
  console.log('THREE_CYCLE_SOURCE',projected?'PROJECTED':'LEGACY','PROVISIONED');
  const pinned=await f.pinnedInput(s),store=createObservationStore({db:x.d,sdk,getUid:()=>x.uid,sessionValid:u=>u===x.uid,directSeatSwap:true}),c=await store.connect(s.meetingId,s.revisionId,bindingFromSource(pinned.source,pinned.sourceSha,s.selectedModes));
  await store.save(c,3,{counts:[0,0],guestCounts:Array(12).fill(0),expectedRevision:0,operationId:'guest-zero'});
  console.log('THREE_CYCLE_GUEST_SAVED',projected);
  const moves=Array.from({length:3},(_,i)=>({personId:'p'+(i+1),fromSeat:'s'+i,toSeat:'s'+((i+1)%3),revision:1}));
  for(const x of moves)await store.save(c,3,{personId:x.personId,value:x.fromSeat,expectedRevision:0,operationId:'seed-'+x.personId});
  console.log('THREE_CYCLE_SEATS_SAVED',projected);
  const path='attendanceMeetings/'+s.meetingId+'/attendanceRevisions/'+s.revisionId+'/modeObservations/mode3',ref=(kind,k)=>sdk.doc(x.d,path,kind,k);
  const partial=sdk.writeBatch(x.d);
  for(const m of moves.slice(0,2)){
   partial.update(ref('items',m.personId),{position_id:m.toSeat,revision:2,operation_id:'partial',updated_by:x.uid,updated_at:sdk.serverTimestamp()});
   partial.update(ref('seatLocks',m.toSeat),{person_id:m.personId,updated_by:x.uid,updated_at:sdk.serverTimestamp()});
  }
  await assertFails(partial.commit());
  await assert.rejects(store.saveSeatCycle(c,[...moves.slice(0,2),{...moves[2],revision:99}],'stale'),/STALE_SEAT_MOVE/);
  assert.equal(await store.saveSeatCycle(c,moves,'three-cycle'),3);
  console.log('THREE_CYCLE_ATOMIC_SWAP_SAVED',projected);
  const loaded=await store.load(c,3);for(const m of moves)assert.equal(loaded.values.get(m.personId),m.toSeat);
  s=await f.lock(s,{confirmed:true});const v=await f.review(s);let proof;do{proof=await f.advanceProof(s,{steps:4});}while(!proof.observationProofComplete);
  const official=await f.close(s,{token:v.token,confirmed:true});assert.equal(official.totals.total,3);
  for(const m of moves)assert.equal(official.rows.find(x=>x.person_id===m.personId).seat_id,m.toSeat);
 }
});

test('direct protected monthly and complete reference reads without server endpoint; denies unauthorized, write, corrupt and stale sessions',async()=>{
 const x=await seed('direct-reference',3),period=x.day.slice(0,7);
 let same=true;const reader=createDirectReferenceReaderCandidate({db:x.d,sdk,session:()=>({uid:x.uid,same:()=>same}),enabled:true});
 const before=await x.api.month({token:x.token,period});
 assert.deepEqual(await reader.month(period),before);
 await x.update();const after=await x.api.month({token:x.token,period});
 assert.deepEqual(await reader.month(period),after);assert.notEqual(before.revision,after.revision);
 const full=await reader.load(),trusted=await x.api.load({token:x.token});
 assert.deepEqual(full.sourceState,trusted.sourceState);assert.deepEqual(full.talk,trusted.talk);
 const anon=env.unauthenticatedContext().firestore(),denied=createDirectReferenceReaderCandidate({db:anon,sdk,session:()=>({uid:'fake',same:()=>true}),enabled:true});
 await assert.rejects(denied.month(period));
 const headRef=db.doc('excelReferenceLab/current'),head=(await headRef.get()).data(),manifestRef=headRef.collection('manifests').doc(head.manifest),old=(await manifestRef.get()).data();
 await assertFails(sdk.updateDoc(sdk.doc(x.d,'excelReferenceLab','current'),{sourceRevision:999}));
 await assertFails(sdk.updateDoc(sdk.doc(x.d,'excelReferenceLab','current','manifests',head.manifest),{body:'{}'}));
 await manifestRef.update({body:'{}'});try{await assert.rejects(reader.month(period),/OBJECT_HASH/);}finally{await manifestRef.set(old);}
 same=false;await assert.rejects(reader.load(),/NOT_AUTHORIZED/);
 assert.deepEqual((await db.doc('sourceImportState/current').get()).data(),x.pointer);
});

test('bounded trusted horizon prepares only actual dates, resumes by cursor and stops when source changes',async()=>{
 const x=await seed('horizon',false,3),api=createProjectedHorizonLab({db,types,auth:getAuth(app),projectId:project,enabled:true}),latest=(await x.api.load({token:x.token})).sourceState;
 const from=x.day,to=x.source.meeting_dates.at(-1).date,request={token:x.token,from,to,expectedSourceSha:latest.sha256,expectedSourceRevision:latest.revision};
 const p=await api.preview(request);assert.equal(p.plan.days.length,4);assert.deepEqual(p.plan.days.map(d=>d.day),x.source.meeting_dates.map(d=>d.date));
 assert.equal((await db.collection('attendanceProjectedDays').get()).size,0);
 const args={token:x.token,plan:p.plan,expectedDigest:p.digest,confirmed:true};
 await assert.rejects(api.prepare({...args,count:9}),/HORIZON_CONFIRMATION/);
 const first=await api.prepare({...args,count:2});assert.equal(first.nextIndex,2);assert.equal(first.completed.length,2);
 const again=await api.prepare({...args,count:2});assert.deepEqual(again,first);
 assert.equal((await db.collection('attendanceMeetingDays').get()).size,0);
 const old=await db.doc('attendanceProjectedDays/'+from).get();await x.update();
 await assert.rejects(api.prepare({...args,startIndex:2,count:2}),/HORIZON_SOURCE_STALE/);
 const newer=(await x.api.load({token:x.token})).sourceState,next=await api.preview({...request,expectedSourceSha:newer.sha256,expectedSourceRevision:newer.revision});
 const second=await api.prepare({token:x.token,plan:next.plan,expectedDigest:next.digest,startIndex:0,count:4,confirmed:true});
 assert.equal(second.nextIndex,4);assert.equal((await db.collection('attendanceProjectedDays').get()).size,4);
 assert.equal((await db.collection('attendanceMeetingDays').get()).size,0);
 assert.equal((await db.doc('attendanceSourceProjectionLab/'+old.data().receiptId).get()).exists,true);
 assert.deepEqual((await db.doc('sourceImportState/current').get()).data(),x.pointer);
});

test('direct smartphone appointment request is staged only, exact-row trusted apply is atomic and immutable',async()=>{
 const x=await seed('appointment-request',true),period=x.day.slice(0,7),current=(await x.api.load({token:x.token})).sourceState;
 const session=()=>({uid:x.uid,same:()=>true}),api=createAppointmentEditRequestCandidate({db:x.d,sdk,session,enabled:true});
 const input={period,index:0,sourceSha:current.sha256,sourceRevision:current.revision,before:current.data.appointments[0],personId:'p2',assignment:'합성 변경',reason:'시험 변경',operationId:'edit-request-one',confirmed:true};
 const req=await api.submit(input);assert.deepEqual(req,{operationId:input.operationId,state:'STAGED_ONLY',applied:false});
 assert.equal((await x.api.load({token:x.token})).sourceState.sha256,current.sha256);
 const path='appointmentEditRequestsLab/'+input.operationId;
 await assertFails(sdk.updateDoc(sdk.doc(x.d,path),{assignment:'forged'}));await assertFails(sdk.deleteDoc(sdk.doc(x.d,path)));
 await assert.rejects(api.submit(input),/ALREADY_EXISTS/);
 const apply={token:x.token,period,index:0,revision:current.revision,personId:input.personId,assignment:input.assignment,operationId:input.operationId,requestId:input.operationId,confirmed:true};
 await assert.rejects(x.api.updateAppointment({...apply,assignment:'tampered'}),/EDIT_REQUEST_MISMATCH/);
 const wrong={...input,before:{...input.before,assignment_text:'wrong'},operationId:'edit-wrong'};
 await api.submit(wrong);await assert.rejects(x.api.updateAppointment({...apply,operationId:wrong.operationId,requestId:wrong.operationId}),/ROW_CHANGED/);
 const result=await x.api.updateAppointment(apply);assert.deepEqual(await x.api.updateAppointment(apply),result);
 const latest=(await x.api.load({token:x.token})).sourceState;
 assert.equal(latest.data.appointments[0].person_id,'p2');assert.equal(latest.data.appointments[0].assignment_text,input.assignment);
 assert.deepEqual({...latest.data.appointments[0],person_id:input.before.person_id,assignment_text:input.before.assignment_text},input.before);
 await assert.rejects(api.submit({...input,operationId:'stale'}),/SOURCE_STALE/);
 assert.deepEqual((await db.doc('sourceImportState/current').get()).data(),x.pointer);
});

test('all reference mutation paths share the real activity fence; pinned attendance is preserved',async()=>{
 const x=await seed('reference-gate'),f=x.flow,old=await x.api.load({token:x.token}),period=x.day.slice(0,7),gate=db.doc('sparkSourceActivity/current');
 const raw=structuredClone(old.sourceState.raw),source=structuredClone(old.source);
 source.appointments[0].assignment_text='gate test';raw.payload_json=JSON.stringify(source);raw.sha256=createHash('sha256').update(raw.payload_json).digest('hex');
 const plan={schema:'atasst-reference-rebind-plan-v1',operationId:'gated-commit',expected:{source_sha256:old.sourceState.sha256,source_revision:old.sourceState.revision,talk_sha256:old.talkSha,talk_revision:old.talkRevision,activity_version:old.activity.version},raw,talkState:old.talk};
 let s=await x.provision();assert.equal((await x.api.activity({token:x.token})).active_meeting_id,s.meetingId);
 const edit={token:x.token,period,index:0,revision:old.sourceState.revision,personId:'p1',assignment:'gate test',operationId:'gated-edit',confirmed:true};
 await assert.rejects(x.api.updateAppointment(edit),/REFERENCE_ATTENDANCE_ACTIVE/);
 await assert.rejects(x.api.commit({token:x.token,plan,confirmed:true}),/REFERENCE_ATTENDANCE_ACTIVE/);
 await assert.rejects(x.api.initialize({token:x.token,confirmed:true}),/REFERENCE_ATTENDANCE_ACTIVE/);
 await assert.rejects(x.api.restore({token:x.token,confirmed:true}),/REFERENCE_ATTENDANCE_ACTIVE/);
 assert.equal((await x.api.load({token:x.token})).sourceState.sha256,old.sourceState.sha256);
 const pinned=await f.pinnedInput(s),store=createObservationStore({db:x.d,sdk,getUid:()=>x.uid,sessionValid:u=>u===x.uid}),ctx=await store.connect(s.meetingId,s.revisionId,bindingFromSource(pinned.source,pinned.sourceSha,s.selectedModes));
 await store.save(ctx,1,{counts:[1,0,0,0,0,0],expectedRevision:0,operationId:'gate-count'});
 s=await f.lock(s,{confirmed:true});await assert.rejects(x.api.updateAppointment(edit),/REFERENCE_ATTENDANCE_ACTIVE/);
 const v=await f.review(s);let proof;do{proof=await f.advanceProof(s,{steps:4});}while(!proof.observationProofComplete);
 await f.close(s,{token:v.token,confirmed:true});const closed=(await db.doc('attendanceMeetings/'+s.meetingId+'/attendanceRevisions/rev-1').get()).data();
 await assert.rejects(x.api.commit({token:x.token,plan,confirmed:true}),/STALE_REFERENCE_BASE/);
 const activity=await x.api.activity({token:x.token});assert.equal(activity.active_meeting_id,null);assert(activity.version>old.activity.version);
 const actual=await x.api.commit({token:x.token,plan:{...plan,expected:{...plan.expected,activity_version:activity.version}},confirmed:true});
 assert.equal(actual.sourceSha,raw.sha256);
 assert.deepEqual((await db.doc('attendanceMeetings/'+s.meetingId+'/attendanceRevisions/rev-1').get()).data(),closed);
 const saved=(await gate.get()).data();await gate.delete();try{await assert.rejects(x.api.load({token:x.token}),/REFERENCE_ACTIVITY_MISSING/);}finally{await gate.create(saved);}
});

test('typed direct ordinary appointment reassignment enforces duplicates, immutable row fields and event pairing',async()=>{
 const x=await seed('typed-appointments',3,0,true),latest=(await x.api.load({token:x.token})).sourceState;
 const args={db,auth:getAuth(app),projectId:project,token:x.token,day:x.day,expectedSourceSha:latest.sha256,expectedSourceRevision:latest.revision,confirmed:true,enabled:true};
 const prepared=await prepareTypedAppointmentDayLab(args);assert.equal(prepared.record.revision,0);assert.deepEqual(prepared.record.editableIds,['r0','r1']);
 await assert.rejects(prepareTypedAppointmentDayLab(args),/TYPED_TARGET_EXISTS/);
 const reader=createTypedAppointmentCandidate({db:x.d,sdk,session:()=>({uid:x.uid,same:()=>true}),enabled:true});
 const q={day:x.day,sourceSha:latest.sha256,rowId:'r0',expectedRevision:0,expectedPersonId:'p1',personId:'p2',operationId:'typed-first',confirmed:true};
 await assert.rejects(reader.reassign({...q,personId:'p3',operationId:'duplicate'}),/TYPED_DUPLICATE/);
 await assert.rejects(reader.reassign({...q,rowId:'r2',expectedPersonId:'p2',personId:'p1',operationId:'legacy'}),/TYPED_ROW_INVALID/);
 const ref=sdk.doc(x.d,'typedAppointmentDaysLab',prepared.key);
 await assertFails(sdk.updateDoc(ref,{'rows.r0.assignment_text':'forged'}));
 await assertFails(sdk.setDoc(sdk.doc(x.d,'typedAppointmentDaysLab',prepared.key,'events','standalone'),{operationId:'standalone'}));
 const result=await reader.reassign(q);assert.deepEqual(result,{revision:1,operationId:q.operationId,state:'TYPED_CANDIDATE_SAVED',authoritative:false});
 const now=await reader.inspect(q);assert.equal(now.rows.r0.person_id,'p2');
 assert.deepEqual({...now.rows.r0,person_id:'p1'},prepared.record.rows.r0);assert.deepEqual(now.rows.r1,prepared.record.rows.r1);assert.deepEqual(now.rows.r2,prepared.record.rows.r2);
 await assertFails(sdk.updateDoc(sdk.doc(x.d,'typedAppointmentDaysLab',prepared.key,'events',q.operationId),{afterPersonId:'p3'}));
 await assert.rejects(reader.reassign(q),/STALE_OR_REPLAY/);
 const unauthorized=env.unauthenticatedContext().firestore();await assertFails(sdk.getDoc(sdk.doc(unauthorized,'typedAppointmentDaysLab',prepared.key)));
 const f=x.flow;await x.provision();
 await assert.rejects(reader.reassign({...q,expectedRevision:1,expectedPersonId:'p2',personId:'p1',operationId:'active'}),/TYPED_ATTENDANCE_ACTIVE/);
 assert.equal((await x.api.load({token:x.token})).sourceState.sha256,latest.sha256);
 assert.deepEqual((await db.doc('sourceImportState/current').get()).data(),x.pointer);
});

test('typed appointment immutable event chain reconstructs the precise candidate and detects corruption',async()=>{
 const x=await seed('typed-replay',3,1,true),latest=(await x.api.load({token:x.token})).sourceState,session=()=>({uid:x.uid,same:()=>true});
 const prepared=await prepareTypedAppointmentDayLab({db,auth:getAuth(app),projectId:project,token:x.token,day:x.day,expectedSourceSha:latest.sha256,expectedSourceRevision:latest.revision,confirmed:true,enabled:true});
 const typedReader=createTypedAppointmentCandidate({db:x.d,sdk,session,enabled:true}),reader=createDirectReferenceReaderCandidate({db:x.d,sdk,session,enabled:true}),req={day:x.day,sourceSha:latest.sha256,rowId:'r0',confirmed:true};
 await typedReader.reassign({...req,expectedRevision:0,expectedPersonId:'p1',personId:'p2',operationId:'replay-first'});
 await typedReader.reassign({...req,rowId:'r1',expectedRevision:1,expectedPersonId:'p3',personId:'p1',operationId:'replay-second'});
 const options={reader,typedReader,day:x.day,sourceSha:latest.sha256,expectedRevision:2},replayed=await reconstructTypedAppointmentDay(options);
 assert.deepEqual(replayed.events,['replay-first','replay-second']);assert.equal(replayed.authoritative,false);
 assert.equal(replayed.candidate.appointments[0].person_id,'p2');assert.equal(replayed.candidate.appointments[1].person_id,'p1');assert.deepEqual(replayed.candidate.appointments[2],latest.data.appointments[2]);
 assert.deepEqual({...replayed.candidate,appointments:latest.data.appointments},latest.data);
 await assert.rejects(reconstructTypedAppointmentDay({...options,maxEvents:1}),/REPLAY_LIMIT/);
 const event=db.doc('typedAppointmentDaysLab/'+prepared.key+'/events/replay-second'),before=(await event.get()).data();
 await event.update({previousOperationId:'replay-second'});try{await assert.rejects(reconstructTypedAppointmentDay(options),/REPLAY_CHAIN/);}finally{await event.set(before);}
 await assert.rejects(x.update(),/TYPED_PENDING_MATERIALIZATION/);
 const applied=await x.api.materializeTyped({token:x.token,operationId:'materialize-replay',expectedSourceSha:latest.sha256,expectedSourceRevision:latest.revision,expectedActivityVersion:0,expectedDays:[{day:x.day,revision:2,lastOperationId:'replay-second'}],confirmed:true});
 assert.equal(applied.state,'MATERIALIZED_LAB_ONLY');assert.deepEqual((await x.api.load({token:x.token})).source,replayed.candidate);
 const pin={day:x.day,sourceSha:latest.sha256,sourceRevision:latest.revision,talkRevision:1,revision:1,lastOperationId:'replay-first'};
 const historical=await reconstructTypedAppointmentAtPin({reader,typedReader,pin});
 assert.deepEqual(historical.events,['replay-first']);assert.equal(historical.candidate.appointments[0].person_id,'p2');assert.equal(historical.candidate.appointments[1].person_id,'p3');assert.equal(historical.authoritative,false);
 const original=await reconstructTypedAppointmentAtPin({reader,typedReader,pin:{...pin,revision:0,lastOperationId:null}});assert.deepEqual(original.candidate,latest.data);
 await assert.rejects(reconstructTypedAppointmentAtPin({reader,typedReader,pin:{...pin,lastOperationId:'replay-second'}}),/HISTORY_PIN_MISMATCH/);
 await assert.rejects(reader.loadPinned({...pin,sourceRevision:99}),/PIN_MISMATCH/);
 await assertFails(sdk.updateDoc(sdk.doc(x.d,'excelReferenceLab','current','versions','1'),{sourceRevision:99}));
 await assert.rejects(reconstructTypedAppointmentDay(options),/TYPED_SOURCE_STALE|TYPED_REPLAY_STALE/);
 assert.deepEqual((await db.doc('sourceImportState/current').get()).data(),x.pointer);
});

for(const n of [100])test('projected source: '+n+' persons, all modes, full capture and protected official closure',{timeout:110000},async()=>{
 const t0=performance.now(),x=await seed('projected-scale-'+n,3,0,false,n),f=x.flow;
 await x.update();const latest=(await x.api.load({token:x.token})).sourceState;
 const q={db,types,projectId:project,expectedSourceSha:latest.sha256,expectedSourceRevision:latest.revision,meetingDate:x.day,meetingType:'WEEKEND',confirmed:true};
 const staged=await stageAttendanceSourceProjectionLab(q),prepared=await publishProjectedDayLab({...q,auth:getAuth(app),token:x.token,receiptId:staged.receiptId,enabled:true});
 let s=await f.provision({projectedApproval:true,meetingDate:x.day,meetingType:'WEEKEND',selectedModes:[1,2,3],expectedReceiptId:prepared.receiptId,expectedFullSourceSha:prepared.fullSourceSha,expectedFullSourceRevision:prepared.fullSourceRevision},{confirmed:true});
 const pinned=await f.pinnedInput(s),binding=bindingFromSource(pinned.source,pinned.sourceSha,s.selectedModes),metrics={transactions:0,attempts:0,gets:0,writes:0,serverGets:0,queryDocuments:0};
 const instrumented={...sdk,getDocFromServer:async ref=>{metrics.serverGets++;return sdk.getDocFromServer(ref)},getDocsFromServer:async ref=>{const v=await sdk.getDocsFromServer(ref);metrics.queryDocuments+=v.size;return v},runTransaction:(db,fn)=>{metrics.transactions++;return sdk.runTransaction(db,tx=>{metrics.attempts++;return fn({get:r=>{metrics.gets++;return tx.get(r)},set:(...a)=>{metrics.writes++;return tx.set(...a)},update:(...a)=>{metrics.writes++;return tx.update(...a)},delete:(...a)=>{metrics.writes++;return tx.delete(...a)}})})}};
 const store=createObservationStore({db:x.d,sdk:instrumented,getUid:()=>x.uid,sessionValid:u=>u===x.uid,directSeatSwap:true}),c=await store.connect(s.meetingId,s.revisionId,binding);
 const counts=[0,0,0,0,0,0];for(let i=0;i<n;i++)counts[1+i%3]++;
 await store.save(c,1,{counts,expectedRevision:0,operationId:'scale-numbers'});
 for(const mode of [2,3])await store.save(c,mode,{counts:[0,0],guestCounts:Array(12).fill(0),expectedRevision:0,operationId:'scale-guest-'+mode});
 const t1=performance.now();
 for(let i=0;i<n;i+=10)await store.saveMode2Chunk(c,Array.from({length:Math.min(10,n-i)},(_,j)=>({personId:'p'+(i+j+1),value:'IN_PERSON',expectedRevision:0,operationId:'scale-m2-'+(i+j+1)})));
 for(let i=0;i<n;i++)await store.save(c,3,{personId:'p'+(i+1),value:'s'+i,expectedRevision:0,operationId:'scale-m3-'+(i+1)});
 const t2=performance.now();assert.equal((await store.load(c,2)).values.size,n);assert.equal((await store.load(c,3)).values.size,n);
 s=await f.lock(s,{confirmed:true});const v=await f.review(s);assert.equal(v.evidence.totals.total,n);
 let proof;do{proof=await f.advanceProof(s,{steps:12});}while(!proof.observationProofComplete);
 const official=await f.close(s,{token:v.token,confirmed:true});assert.equal(official.official,true);assert.equal(official.totals.total,n);assert.equal(official.rows.length,n);
 assert.equal(new Set(official.rows.map(r=>r.seat_id)).size,n);
 assert.deepEqual((await db.doc('sourceImportState/current').get()).data(),x.pointer);
 console.log('PROJECTED_SCALE '+JSON.stringify({persons:n,positions:300,preparationMs:Math.round(t1-t0),captureMs:Math.round(t2-t1),closeMs:Math.round(performance.now()-t2),captureClientMetrics:metrics,officialTotal:official.totals.total}));
});

test('typed edit materialization is exact, atomic, idempotent and prevents source writers from hiding pending changes',async()=>{
 const x=await seed('typed-materialize',3,1,true),old=await x.api.load({token:x.token}),latest=old.sourceState,session=()=>({uid:x.uid,same:()=>true});
 const prepared=await prepareTypedAppointmentDayLab({db,auth:getAuth(app),projectId:project,token:x.token,day:x.day,expectedSourceSha:latest.sha256,expectedSourceRevision:latest.revision,confirmed:true,enabled:true});
 const reader=createTypedAppointmentCandidate({db:x.d,sdk,session,enabled:true}),q={day:x.day,sourceSha:latest.sha256,rowId:'r0',confirmed:true};
 await reader.reassign({...q,expectedRevision:0,expectedPersonId:'p1',personId:'p2',operationId:'pending-one'});
 const request={token:x.token,operationId:'materialize-one',expectedSourceSha:latest.sha256,expectedSourceRevision:latest.revision,expectedActivityVersion:0,expectedDays:[{day:x.day,revision:1,lastOperationId:'pending-one'}],confirmed:true};
 await assert.rejects(x.update(),/TYPED_PENDING_MATERIALIZATION/);
 await assert.rejects(x.api.materializeTyped({...request,expectedDays:[{...request.expectedDays[0],revision:2}]}),/PLAN_CHANGED/);
 await assertFails(sdk.updateDoc(sdk.doc(x.d,'typedAppointmentDaysLab',prepared.key),{appliedRevision:1}));
 const event=db.doc('typedAppointmentDaysLab/'+prepared.key+'/events/pending-one'),before=(await event.get()).data();
 await event.update({afterPersonId:'p3'});try{await assert.rejects(x.api.materializeTyped(request),/TYPED_REPLAY/);}finally{await event.set(before);}
 assert.equal((await x.api.load({token:x.token})).sourceState.sha256,latest.sha256);
 const result=await x.api.materializeTyped(request);assert.deepEqual(await x.api.materializeTyped(request),result);
 const actual=await x.api.load({token:x.token}),expected=structuredClone(old.source);expected.appointments[0].person_id='p2';
 assert.deepEqual(actual.source,expected);assert.deepEqual(actual.talk,old.talk);
 assert.equal((await db.doc('typedAppointmentDaysLab/'+prepared.key).get()).data().appliedRevision,1);
 assert.deepEqual((await event.get()).data(),before);
 assert.equal((await db.doc('excelReferenceLab/current/versions/'+old.talkRevision).get()).exists,true);
 assert.deepEqual((await db.doc('sourceImportState/current').get()).data(),x.pointer);
});

test('independent appointment version pinned atomically on prepared projected meeting, retained after later edit and historical reopen',async()=>{
 const x=await seed('independent-pin',3),f=x.flow,latest=(await x.api.load({token:x.token})).sourceState;
 const q={db,types,auth:getAuth(app),projectId:project,token:x.token,day:x.day,expectedSourceSha:latest.sha256,expectedSourceRevision:latest.revision,confirmed:true,enabled:true};
 await prepareTypedAppointmentDayLab(q);
 const session=()=>({uid:x.uid,same:()=>true}),typedReader=createTypedAppointmentCandidate({db:x.d,sdk,session,enabled:true}),reader=createDirectReferenceReaderCandidate({db:x.d,sdk,session,enabled:true});
 const req={...q,meetingDate:x.day,meetingType:'WEEKEND'},staged=await stageAttendanceSourceProjectionLab(req),prepared=await publishProjectedDayLab({...req,receiptId:staged.receiptId});
 const edit={day:x.day,sourceSha:latest.sha256,rowId:'r0',expectedRevision:0,expectedPersonId:'p1',personId:'p2',operationId:'independent-first',confirmed:true};
 const independent=createIndependentAppointmentReaderCandidate({reader,typedReader,db:x.d,sdk,session,enabled:true});
 const month0=await independent.month(x.day.slice(0,7));assert.equal(month0.appointments[0].person_id,'p1');assert.equal(month0.independentDays[x.day].revision,0);
 const old=await f.inspectProjectedApproval(x.day);assert.equal(old.appointmentPin.revision,0);
 await independent.reassignAppointment(edit);
 const month1=await independent.month(x.day.slice(0,7));assert.equal(month1.appointments[0].person_id,'p2');assert.equal(month1.independentDays[x.day].revision,1);assert.equal(month1.binding.sourceSha,month0.binding.sourceSha);
 const input=a=>({projectedApproval:true,meetingDate:x.day,meetingType:'WEEKEND',selectedModes:[1],expectedReceiptId:a.receiptId,expectedFullSourceSha:a.fullSourceSha,expectedFullSourceRevision:a.fullSourceRevision,expectedAppointmentPin:a.appointmentPin});
 await assert.rejects(f.provision(input(old),{confirmed:true}),/APPOINTMENT_PIN_CHANGED/);await f.inspect(x.day);
 const approval=await f.inspectProjectedApproval(x.day);assert.equal(approval.receiptId,prepared.receiptId);assert.equal(approval.appointmentPin.revision,1);
 const pinDoc=sdk.doc(x.d,'attendanceAppointmentPinsLab',x.day);await assertFails(sdk.setDoc(pinDoc,approval.appointmentPin));
 const p0=(await db.doc('attendanceProjectedDays/'+x.day).get()).data(),manifest=(await db.doc('sparkManifestVersions/'+p0.manifestSha).get()).data().manifest;
 for(const forged of [null,{...approval.appointmentPin,revision:0,lastOperationId:null},{...approval.appointmentPin,talkRevision:99}]){
  const m=p0.meetingId,r=p0.revisionId,day=x.day,b=sdk.writeBatch(x.d);
  b.set(sdk.doc(x.d,'attendanceMeetings',m),{meeting_id:m,meeting_date:day,meeting_type:p0.meetingType,active_revision_id:r,pending_revision_id:null,latest_finalized_revision_id:null});
  b.set(sdk.doc(x.d,'attendanceMeetings',m,'attendanceRevisions',r),{meeting_id:m,revision_id:r,revision_no:1,state:'OPEN',version:0,item_document_count:0,source_sha256:p0.projectionSha,roster_ids:manifest.roster_ids,seat_ids:manifest.seat_ids,selected_modes:[1],lock_contract:'spark-lock-v1',approved_manifest_sha256:p0.manifestSha,approved_manifest_day:day,projected_source_receipt_id:p0.receiptId,projected_legacy_source_sha256:p0.legacySourceSha,projected_legacy_source_revision:p0.legacySourceRevision});
  b.set(sdk.doc(x.d,'attendanceMeetingDays',day),{date:day,meeting_type:p0.meetingType,source_sha256:p0.projectionSha,meeting_id:m,revision_id:r});
  b.update(sdk.doc(x.d,'sparkSourceActivity','current'),{active_meeting_id:m,active_revision_id:r,version:1});
  if(forged)b.set(pinDoc,forged);
  await assertFails(b.commit());
 }
 assert.equal((await db.doc('attendanceMeetingDays/'+x.day).get()).exists,false);
 let s=await f.provision(input(approval),{confirmed:true});
 const pin=(await sdk.getDocFromServer(pinDoc)).data();assert.deepEqual(pin,approval.appointmentPin);
 await assertFails(sdk.updateDoc(pinDoc,{revision:0}));await assertFails(sdk.deleteDoc(pinDoc));
 const p=await f.pinnedInput(s),store=createObservationStore({db:x.d,sdk,getUid:()=>x.uid,sessionValid:u=>u===x.uid}),ctx=await store.connect(s.meetingId,s.revisionId,bindingFromSource(p.source,p.sourceSha,s.selectedModes));
 await store.save(ctx,1,{counts:[1,0,0,0,0,0],expectedRevision:0,operationId:'independent-count'});
 s=await f.lock(s,{confirmed:true});const review=await f.review(s);let proof;do{proof=await f.advanceProof(s,{steps:4});}while(!proof.observationProofComplete);
 await f.close(s,{token:review.token,confirmed:true});
 await typedReader.reassign({...edit,expectedRevision:1,expectedPersonId:'p2',personId:'p3',operationId:'independent-later'});
 const historical=await independent.historical(x.day);assert.equal(historical.appointments[0].person_id,'p2');assert.deepEqual(historical.pin,pin);
 assert.equal((await independent.month(x.day.slice(0,7))).appointments[0].person_id,'p3');
 assert.equal((await typedReader.inspect(edit)).rows.r0.person_id,'p3');
 assert.equal((await x.api.load({token:x.token})).sourceState.sha256,latest.sha256);
 s=await f.inspect(x.day);s=await f.beginReopen(s,{confirmed:true});assert.equal(s.state,'COPY_IN_PROGRESS');assert.deepEqual((await sdk.getDocFromServer(pinDoc)).data(),pin);
 assert.equal((await f.readOfficial(x.day)).totals.total,1);
 s=await f.abandon(s,{confirmed:true});assert.equal(s.state,'CLOSED');
 // Separate empty recovery target. Auth credentials are intentionally excluded.
 const destination='demo-atasst-independent-recovery',targetApp=initializeApp({projectId:destination},'independent-recovery'),target=types.getFirestore(targetApp);
 let targetEnv;
 try{
  const opts={db,types,projectId:project,quiescent:true},archive=await exportOperationalArchiveLab(opts),body=verifyOperationalArchiveLab(archive,opts);
  const paths=new Set(body.documents.map(d=>d.path)),typedPath='typedAppointmentDaysLab/'+latest.sha256+'_'+x.day;
  for(const p of ['attendanceAppointmentPinsLab/'+x.day,typedPath,typedPath+'/events/independent-first',typedPath+'/events/independent-later','excelReferenceLab/current/versions/1'])assert(paths.has(p),p);
  const restored=await recoverOperationalArchiveLab(archive,{db:target,types,projectId:destination,quiescent:true,confirmed:true});assert(restored.verified);assert.equal(restored.authCredentialsIncluded,false);
  targetEnv=await initializeTestEnvironment({projectId:destination,firestore:{host:'127.0.0.1',port:8080,rules:attendanceMembershipAuthorityRulesCandidate()}});
  const d=targetEnv.authenticatedContext(x.uid,{auth_time:Math.floor(Date.now()/1000),firebase:{sign_in_provider:'google.com'}}).firestore();
  const rr=createDirectReferenceReaderCandidate({db:d,sdk,session,enabled:true}),tt=createTypedAppointmentCandidate({db:d,sdk,session,enabled:true}),ii=createIndependentAppointmentReaderCandidate({reader:rr,typedReader:tt,db:d,sdk,session,enabled:true});
  const restoredHistory=await ii.historical(x.day);assert.deepEqual(restoredHistory.pin,pin);assert.equal(restoredHistory.appointments[0].person_id,'p2');
  assert.equal((await ii.month(x.day.slice(0,7))).appointments[0].person_id,'p3');
  const ff=createAttendanceLifecycleWorkflow({db:d,sdk,enabled:true,session,canMutate:()=>false});assert.equal((await ff.readOfficial(x.day)).totals.total,1);
  await assertFails(sdk.updateDoc(sdk.doc(d,'attendanceAppointmentPinsLab',x.day),{revision:2}));
 }finally{await targetEnv?.cleanup();await target.terminate();await deleteApp(targetApp);}
});

test('typed monthly initial preparation resumes, preserves edited day and records explicit empty days',async()=>{
 const x=await seed('typed-month',3,2),latest=(await x.api.load({token:x.token})).sourceState,period=x.day.slice(0,7);
 const api=createTypedAppointmentMonthLab({db,auth:getAuth(app),projectId:project,enabled:true}),req={token:x.token,period,expectedSourceSha:latest.sha256,expectedSourceRevision:latest.revision};
 const p=await api.preview(req),args={token:x.token,plan:p.plan,expectedDigest:p.digest,confirmed:true};
 assert.deepEqual(p.plan.days.map(d=>d.day),x.source.meeting_dates.filter(d=>d.date.startsWith(period+'-')).map(d=>d.date));
 const first=await api.prepare({...args,count:1});assert.equal(first.nextIndex,1);assert.equal(first.completed[0].revision,0);
 const typed=createTypedAppointmentCandidate({db:x.d,sdk,session:()=>({uid:x.uid,same:()=>true}),enabled:true});
 await typed.reassign({day:x.day,sourceSha:latest.sha256,rowId:'r0',expectedRevision:0,expectedPersonId:'p1',personId:'p2',operationId:'month-edit',confirmed:true});
 const replay=await api.prepare({...args,count:8});assert.equal(replay.nextIndex,p.plan.days.length);assert.equal(replay.completed[0].alreadyPrepared,true);assert.equal(replay.completed[0].revision,1);
 assert.equal((await typed.inspect({day:x.day,sourceSha:latest.sha256})).rows.r0.person_id,'p2');
 for(const day of replay.completed.slice(1)){const d=await typed.inspect({day:day.day,sourceSha:latest.sha256});assert.deepEqual(d.rows,{});assert.deepEqual(d.claims,{});}
 await db.doc('sparkMembershipEpoch/current').update({version:1,last_correction_id:'synthetic-fence-change'});
 await assert.rejects(api.prepare({...args,count:1}),/PLAN_STALE/);
 assert.deepEqual((await db.doc('sourceImportState/current').get()).data(),x.pointer);
});

test('independent Excel exact month preview and apply, unchanged export basis and no destructive or multi-row replacement',async()=>{
 const x=await seed('independent-excel',3),latest=(await x.api.load({token:x.token})).sourceState,session=()=>({uid:x.uid,same:()=>true});
 await prepareTypedAppointmentDayLab({db,auth:getAuth(app),projectId:project,token:x.token,day:x.day,expectedSourceSha:latest.sha256,expectedSourceRevision:latest.revision,confirmed:true,enabled:true});
 const reader=createDirectReferenceReaderCandidate({db:x.d,sdk,session,enabled:true}),typedReader=createTypedAppointmentCandidate({db:x.d,sdk,session,enabled:true}),independent=createIndependentAppointmentReaderCandidate({reader,typedReader,db:x.d,sdk,session,enabled:true}),excel=createIndependentExcelCandidate({reader:independent,session,enabled:true});
 const period=x.day.slice(0,7),scope='program_weekend',base=await independent.month(period),out=await excel.exportMonth(period,scope);
 const names=new Map(base.people.map(p=>[p.person_id,p.display_name+' ['+p.person_id+']']));
 const candidate={part:scope,import_schema:'atasst-excel-design-v2',independentBinding:{month:period,digest:out.digest},program_rows:globalThis.AtSourceIntake105.partData(base,scope).appointments.map(a=>({date:a.date,name:names.get(a.person_id),assignment_text:a.assignment_text})),public_talk_rows:base.talks.filter(a=>a.status!=='CANCELLED').map(a=>({date:a.date,congregation:a.congregation,speaker_name:a.speaker_name,topic_number:a.topic_number}))};
 assert(out.blob.size>0);assert.equal((await excel.preview(period,scope,candidate)).state,'UNCHANGED');
 await assert.rejects(excel.preview(period,scope,{...candidate,program_rows:[]}),/SINGLE_REASSIGN_ONLY/);
 const empty=await excel.previewStructural(period,scope,{...candidate,program_rows:[]});assert.equal(empty.state,'STRUCTURAL_REVIEW_ONLY');assert.equal(empty.emptyReplacement,true);assert.equal(empty.removed.length,1);assert.equal(empty.saveAllowed,false);assert.equal(empty.writes,0);
 const add=await excel.previewStructural(period,scope,{...candidate,program_rows:[...candidate.program_rows,{date:x.day,name:names.get('p1'),assignment_text:'기도'}]});assert.equal(add.added.length,1);assert.equal(add.added[0].multipleCount,2);assert.deepEqual(add.affectedDates,[x.day]);assert.equal(add.removed.length,0);await assert.rejects(excel.apply(add.token,{confirmed:true}),/PREVIEW_REQUIRED/);assert.equal((await independent.month(period)).appointments.length,1);
 const next=structuredClone(candidate);next.program_rows[0].name=names.get('p2');
 const preview=await excel.preview(period,scope,next);assert.equal(preview.state,'PREVIEW');assert.equal((await independent.month(period)).appointments[0].person_id,'p1');
 assert.equal((await excel.apply(preview.token,{confirmed:true})).state,'REASSIGNED_LAB_ONLY');
 assert.equal((await independent.month(period)).appointments[0].person_id,'p2');
 await assert.rejects(excel.preview(period,scope,next),/STALE_OR_NOT_MONTH_EXPORT/);
 assert.equal((await x.api.load({token:x.token})).sourceState.sha256,latest.sha256);
});

test('independent rebind preserves edited days and immutable old history on non-appointment source change',async()=>{
 const x=await seed('independent-rebind',3,1),old=await x.api.load({token:x.token}),latest=old.sourceState,session=()=>({uid:x.uid,same:()=>true});
 for(const day of x.source.meeting_dates)await prepareTypedAppointmentDayLab({db,auth:getAuth(app),projectId:project,token:x.token,day:day.date,expectedSourceSha:latest.sha256,expectedSourceRevision:latest.revision,confirmed:true,enabled:true});
 const reader=createDirectReferenceReaderCandidate({db:x.d,sdk,session,enabled:true}),typedReader=createTypedAppointmentCandidate({db:x.d,sdk,session,enabled:true}),independent=createIndependentAppointmentReaderCandidate({reader,typedReader,db:x.d,sdk,session,enabled:true});
 const edit={day:x.day,sourceSha:latest.sha256,rowId:'r0',expectedRevision:0,expectedPersonId:'p1',personId:'p2',operationId:'rebind-first',confirmed:true};
 await typedReader.reassign(edit);
 const rawFor=source=>{const payload_json=JSON.stringify(source);return {schema:source.schema,sha256:createHash('sha256').update(payload_json).digest('hex'),payload_json};};
 const candidate=structuredClone(old.source);candidate.seats[0].label='Synthetic changed seat';
 const request={token:x.token,raw:rawFor(candidate),expectedSourceSha:latest.sha256,expectedSourceRevision:latest.revision};
 const p=await x.api.previewIndependentRebind(request);assert.equal(p.plan.days.length,2);assert.equal(p.plan.days[0].revision,1);
 const originalPin={day:x.day,sourceSha:latest.sha256,sourceRevision:latest.revision,talkRevision:old.talkRevision,revision:1,lastOperationId:'rebind-first'};
 await typedReader.reassign({...edit,expectedRevision:1,expectedPersonId:'p2',personId:'p3',operationId:'rebind-later'});
 await assert.rejects(x.api.applyIndependentRebind({...request,operationId:'stale-rebind',expectedDigest:p.digest,confirmed:true}),/INDEPENDENT_REBIND_PLAN_CHANGED/);
 assert.equal((await x.api.load({token:x.token})).sourceState.sha256,latest.sha256);
 const forbidden=structuredClone(candidate);forbidden.appointments[0].person_id='p2';
 await assert.rejects(x.api.previewIndependentRebind({...request,raw:rawFor(forbidden)}),/INDEPENDENT_REBIND_SCOPE/);
 const oldDay=await typedReader.readHistoricalDay(edit),fresh=await x.api.previewIndependentRebind(request),args={...request,operationId:'apply-rebind',expectedDigest:fresh.digest,confirmed:true};
 const result=await x.api.applyIndependentRebind(args);assert.equal(result.state,'INDEPENDENT_REBOUND_LAB_ONLY');assert.deepEqual(await x.api.applyIndependentRebind(args),result);
 const after=await x.api.load({token:x.token});assert.equal(after.sourceState.sha256,result.sourceSha);assert.equal(after.source.appointments[0].person_id,'p3');assert.equal(after.source.seats[0].label,'Synthetic changed seat');assert.deepEqual(after.talk,old.talk);
 const current=await independent.month(x.day.slice(0,7));assert.equal(current.appointments[0].person_id,'p3');assert.equal(current.independentDays[x.day].revision,0);
 assert.deepEqual(await typedReader.readHistoricalDay(edit),oldDay);
 const historical=await reconstructTypedAppointmentAtPin({reader,typedReader,pin:originalPin});assert.equal(historical.candidate.appointments[0].person_id,'p2');
 await typedReader.reassign({...edit,sourceSha:result.sourceSha,expectedRevision:0,expectedPersonId:'p3',personId:'p1',operationId:'rebind-new-base'});
 assert.equal((await independent.month(x.day.slice(0,7))).appointments[0].person_id,'p1');
 assert.deepEqual(await typedReader.readHistoricalDay(edit),oldDay);
 assert.deepEqual((await db.doc('sourceImportState/current').get()).data(),x.pointer);
});

test('two distinct-day ordinary reassignments commit atomically; stale second day leaves first untouched',async()=>{
 const x=await seed('typed-batch',3,1,false,0,true),latest=(await x.api.load({token:x.token})).sourceState,session=()=>({uid:x.uid,same:()=>true}),days=x.source.meeting_dates.map(d=>d.date);
 for(const day of days)await prepareTypedAppointmentDayLab({db,auth:getAuth(app),projectId:project,token:x.token,day,expectedSourceSha:latest.sha256,expectedSourceRevision:latest.revision,confirmed:true,enabled:true});
 const typed=createTypedAppointmentCandidate({db:x.d,sdk,session,enabled:true});
 const edits=days.map((day,i)=>({day,sourceSha:latest.sha256,rowId:'r0',expectedRevision:0,expectedPersonId:'p1',personId:'p2',operationId:'batch-'+i}));
 await assert.rejects(typed.reassignBatch({edits:[edits[0],{...edits[1],expectedRevision:1}],confirmed:true}),/TYPED_STALE_OR_REPLAY/);
 for(const e of edits){assert.equal((await typed.inspect(e)).revision,0);assert.equal((await db.doc('typedAppointmentDaysLab/'+e.sourceSha+'_'+e.day+'/events/'+e.operationId).get()).exists,false);}
 await assert.rejects(typed.reassignBatch({edits:[edits[0],{...edits[1],day:edits[0].day}],confirmed:true}),/TYPED_BATCH_SCOPE/);
 const result=await typed.reassignBatch({edits,confirmed:true});assert.equal(result.results.length,2);
 for(const e of edits){assert.equal((await typed.inspect(e)).rows.r0.person_id,'p2');assert.equal((await typed.readEvent(e)).revision,1);}
 assert.equal((await x.api.load({token:x.token})).sourceState.sha256,latest.sha256);
 const reader=createDirectReferenceReaderCandidate({db:x.d,sdk,session,enabled:true}),independent=createIndependentAppointmentReaderCandidate({reader,typedReader:typed,db:x.d,sdk,session,enabled:true}),excel=createIndependentExcelCandidate({reader:independent,session,enabled:true});
 const period=days[0].slice(0,7);if(days[1].startsWith(period+'-')){
  const scope='program_weekend',base=await independent.month(period),out=await excel.exportMonth(period,scope),name=base.people.find(p=>p.person_id==='p3').display_name+' [p3]';
  const candidate={part:scope,import_schema:'atasst-excel-design-v2',independentBinding:{month:period,digest:out.digest},program_rows:base.appointments.map(a=>({date:a.date,name,assignment_text:a.assignment_text})),public_talk_rows:[]};
  const preview=await excel.preview(period,scope,candidate);assert.equal(preview.changes.length,2);assert.equal((await excel.apply(preview.token,{confirmed:true})).count,2);
  assert((await independent.month(period)).appointments.every(a=>a.person_id==='p3'));
 }
});

test('additive roster and future schedule rebind validates canonical membership projection and preserves prior typed history',async()=>{
 const x=await seed('rebind-additive',3),old=await x.api.load({token:x.token}),latest=old.sourceState,session=()=>({uid:x.uid,same:()=>true}),day=x.day;
 await prepareTypedAppointmentDayLab({db,auth:getAuth(app),projectId:project,token:x.token,day,expectedSourceSha:latest.sha256,expectedSourceRevision:latest.revision,confirmed:true,enabled:true});
 const typed=createTypedAppointmentCandidate({db:x.d,sdk,session,enabled:true}),reader=createDirectReferenceReaderCandidate({db:x.d,sdk,session,enabled:true}),independent=createIndependentAppointmentReaderCandidate({reader,typedReader:typed,db:x.d,sdk,session,enabled:true});
 const edit={day,sourceSha:latest.sha256,rowId:'r0',expectedRevision:0,expectedPersonId:'p1',personId:'p2',operationId:'before-add',confirmed:true};
 await typed.reassign(edit);const previous=await typed.readHistoricalDay(edit);
 const candidate=structuredClone(old.source),p={person_id:'p4',display_name:'Synthetic fourth',gender:'여자',group_id:'g1',group_name:'Synthetic group'},nextDay=new Date(Date.parse(day)+7*86400000).toISOString().slice(0,10);
 candidate.people.push(p);candidate.meeting_dates.push({date:nextDay,meeting_type:'WEEKEND'});
 const rawFor=data=>{const payload_json=JSON.stringify(data);return {schema:data.schema,payload_json,sha256:createHash('sha256').update(payload_json).digest('hex')};};
 const args={token:x.token,raw:rawFor(candidate),expectedSourceSha:latest.sha256,expectedSourceRevision:latest.revision,scope:'ADDITIVE_ROSTER_SCHEDULE'};
 await assert.rejects(x.api.previewIndependentRebind(args),/INDEPENDENT_REBIND_ROSTER/);
 const m={person_id:p.person_id,group_id:p.group_id,valid_from:types.Timestamp.fromMillis(Date.parse(day+'T00:00:00+09:00')),valid_to:null};
 const b=db.batch();b.create(db.doc('people/p4'),{person_id:'p4',display_name:p.display_name,is_active:true});b.create(db.doc('personMembershipControls/p4'),{person_id:'p4',membership_revision:0});b.create(db.doc('personGroupMemberships/h4'),{...m,membership_id:'h4',revision:1});b.create(db.doc('attendanceParticipants/p4'),{display_name:p.display_name,is_active:true});b.update(db.doc('sparkMembershipEpoch/current'),{version:1,last_correction_id:'synthetic-add'});await b.commit();
 await assert.rejects(x.api.previewIndependentRebind(args),/MANIFEST_PROJECTION_INVENTORY_MISMATCH/);
 await db.doc('attendanceParticipants/p4/groupMemberships/h4').create(m);
 const bad=structuredClone(candidate);bad.people[0].group_name='Unapproved existing change';
 await assert.rejects(x.api.previewIndependentRebind({...args,raw:rawFor(bad)}),/ADDITIVE_ONLY/);
 const preview=await x.api.previewIndependentRebind(args);assert.equal(preview.plan.addedPeople,1);assert.deepEqual(preview.plan.addedDates,[nextDay]);
 const result=await x.api.applyIndependentRebind({...args,operationId:'apply-additive',expectedDigest:preview.digest,confirmed:true});
 assert.equal(result.state,'INDEPENDENT_REBOUND_LAB_ONLY');assert.deepEqual(await typed.readHistoricalDay(edit),previous);
 const current=await typed.inspect({day,sourceSha:result.sourceSha});assert.equal(current.membershipEpoch,1);assert.equal(current.rows.r0.person_id,'p2');assert(current.rosterIds.includes('p4'));
 const added=await typed.inspect({day:nextDay,sourceSha:result.sourceSha});assert.deepEqual(added.rows,{});assert.equal(added.revision,0);
 const history=await reconstructTypedAppointmentAtPin({reader,typedReader:typed,pin:{day,sourceSha:latest.sha256,sourceRevision:latest.revision,talkRevision:old.talkRevision,revision:1,lastOperationId:'before-add'}});assert.equal(history.candidate.appointments[0].person_id,'p2');assert.equal(history.candidate.people.length,3);
 await typed.reassign({...edit,sourceSha:result.sourceSha,expectedRevision:0,expectedPersonId:'p2',personId:'p4',operationId:'after-add'});
 assert.equal((await independent.month(day.slice(0,7))).appointments[0].person_id,'p4');
 assert.deepEqual((await db.doc('sourceImportState/current').get()).data(),x.pointer);
});

test('same-hash membership epoch refresh preserves all typed event revisions and rejects legacy source replacement',async()=>{
 const x=await seed('independent-epoch',3),old=await x.api.load({token:x.token}),latest=old.sourceState,session=()=>({uid:x.uid,same:()=>true}),day=x.day;
 await prepareTypedAppointmentDayLab({db,auth:getAuth(app),projectId:project,token:x.token,day,expectedSourceSha:latest.sha256,expectedSourceRevision:latest.revision,confirmed:true,enabled:true});
 await assert.rejects(x.update(),/INDEPENDENT_REBIND_REQUIRED/);
 const typed=createTypedAppointmentCandidate({db:x.d,sdk,session,enabled:true}),reader=createDirectReferenceReaderCandidate({db:x.d,sdk,session,enabled:true});
 const edit={day,sourceSha:latest.sha256,rowId:'r0',expectedRevision:0,expectedPersonId:'p1',personId:'p2',operationId:'epoch-first',confirmed:true};
 await typed.reassign(edit);const before=await typed.readHistoricalDay(edit),event=await typed.readEvent(edit);
 const pin={day,sourceSha:latest.sha256,sourceRevision:latest.revision,talkRevision:old.talkRevision,revision:1,lastOperationId:'epoch-first'};
 const epoch=db.doc('sparkMembershipEpoch/current'),history=db.doc('personGroupMemberships/h1'),projection=db.doc('attendanceParticipants/p1/groupMemberships/h1');
 const from=types.Timestamp.fromMillis(Date.parse('2021-01-01T00:00:00+09:00'));
 const b=db.batch();b.update(history,{valid_from:from,revision:2});b.update(epoch,{version:1,last_correction_id:'epoch-one'});await b.commit();
 const req={token:x.token,expectedSourceSha:latest.sha256,expectedSourceRevision:latest.revision};
 await assert.rejects(typed.inspect(edit),/TYPED_SOURCE_STALE/);
 await assert.rejects(x.api.previewIndependentEpoch(req),/MANIFEST_PROJECTION_ROW_MISMATCH/);
 await projection.update({valid_from:from});
 const p=await x.api.previewIndependentEpoch(req);assert.equal(p.plan.membershipEpoch,1);
 await epoch.update({version:2,last_correction_id:'epoch-two'});
 await assert.rejects(x.api.applyIndependentEpoch({...req,operationId:'stale-epoch',expectedDigest:p.digest,confirmed:true}),/INDEPENDENT_EPOCH_PLAN_CHANGED/);
 const p2=await x.api.previewIndependentEpoch(req),args={...req,operationId:'refresh-epoch',expectedDigest:p2.digest,confirmed:true};
 const result=await x.api.applyIndependentEpoch(args);assert.deepEqual(await x.api.applyIndependentEpoch(args),result);
 assert.deepEqual(await typed.inspect(edit),{...before,membershipEpoch:2});assert.deepEqual(await typed.readEvent(edit),event);
 assert.equal((await reader.load()).sourceState.sha256,latest.sha256);
 assert.equal((await reconstructTypedAppointmentAtPin({reader,typedReader:typed,pin})).candidate.appointments[0].person_id,'p2');
 await typed.reassign({...edit,expectedRevision:1,expectedPersonId:'p2',personId:'p3',operationId:'epoch-second'});
 assert.equal((await typed.inspect(edit)).revision,2);assert.equal((await reconstructTypedAppointmentAtPin({reader,typedReader:typed,pin})).candidate.appointments[0].person_id,'p2');
 assert.deepEqual((await db.doc('sourceImportState/current').get()).data(),x.pointer);
});

test('verified group-only rebind requires canonical group name and current membership, preserves old group and appointment history',async()=>{
 const x=await seed('group-rebind',3),old=await x.api.load({token:x.token}),latest=old.sourceState,session=()=>({uid:x.uid,same:()=>true}),day=x.day;
 await prepareTypedAppointmentDayLab({db,auth:getAuth(app),projectId:project,token:x.token,day,expectedSourceSha:latest.sha256,expectedSourceRevision:latest.revision,confirmed:true,enabled:true});
 const typed=createTypedAppointmentCandidate({db:x.d,sdk,session,enabled:true}),reader=createDirectReferenceReaderCandidate({db:x.d,sdk,session,enabled:true});
 const edit={day,sourceSha:latest.sha256,rowId:'r0',expectedRevision:0,expectedPersonId:'p1',personId:'p2',operationId:'group-first',confirmed:true};
 await typed.reassign(edit);const previous=await typed.readHistoricalDay(edit);
 const p=structuredClone(old.source);p.people[1].group_id='g2';p.people[1].group_name='Synthetic second group';
 const rawFor=data=>{const payload_json=JSON.stringify(data);return {schema:data.schema,sha256:createHash('sha256').update(payload_json).digest('hex'),payload_json};};
 const req={token:x.token,raw:rawFor(p),expectedSourceSha:latest.sha256,expectedSourceRevision:latest.revision,scope:'GROUP_CORRECTION'};
 await assert.rejects(x.api.previewIndependentRebind(req),/GROUP_NAME_UNVERIFIED/);
 await db.doc('groups/g2').create({group_id:'g2',group_name:'Synthetic second group'});
 await assert.rejects(x.api.previewIndependentRebind(req),/MEMBERSHIP_AT_DAY/);
 const start=types.Timestamp.fromMillis(Date.parse(day+'T00:00:00+09:00')),m={person_id:'p2',group_id:'g2',valid_from:start,valid_to:null};
 const b=db.batch();b.update(db.doc('personGroupMemberships/h2'),{valid_to:start,revision:2});b.update(db.doc('attendanceParticipants/p2/groupMemberships/h2'),{valid_to:start});b.create(db.doc('personGroupMemberships/h2new'),{...m,membership_id:'h2new',revision:1});b.create(db.doc('attendanceParticipants/p2/groupMemberships/h2new'),m);b.update(db.doc('personMembershipControls/p2'),{membership_revision:1});b.update(db.doc('sparkMembershipEpoch/current'),{version:1,last_correction_id:'group-corrected'});await b.commit();
 const bad=structuredClone(p);bad.people[1].display_name='Unapproved name';
 await assert.rejects(x.api.previewIndependentRebind({...req,raw:rawFor(bad)}),/GROUP_ONLY/);
 const preview=await x.api.previewIndependentRebind(req),result=await x.api.applyIndependentRebind({...req,operationId:'group-rebind',expectedDigest:preview.digest,confirmed:true});
 assert.equal(result.state,'INDEPENDENT_REBOUND_LAB_ONLY');const current=await reader.load();assert.equal(current.source.people[1].group_id,'g2');assert.equal(current.source.appointments[0].person_id,'p2');
 assert.deepEqual(await typed.readHistoricalDay(edit),previous);
 const past=await reconstructTypedAppointmentAtPin({reader,typedReader:typed,pin:{day,sourceSha:latest.sha256,sourceRevision:latest.revision,talkRevision:old.talkRevision,revision:1,lastOperationId:'group-first'}});
 assert.equal(past.candidate.people[1].group_id,'g1');assert.equal(past.candidate.appointments[0].person_id,'p2');
 assert.equal((await typed.inspect({day,sourceSha:result.sourceSha})).membershipEpoch,1);
 assert.deepEqual((await db.doc('sourceImportState/current').get()).data(),x.pointer);
});

test('option A integrated horizon prepares typed and attendance days, preserves edited day and forbids missing typed approval or downgrade',async()=>{
 const x=await seed('independent-horizon',3,1),latest=(await x.api.load({token:x.token})).sourceState,session=()=>({uid:x.uid,same:()=>true}),days=x.source.meeting_dates.map(d=>d.date);
 const api=createProjectedHorizonLab({db,types,auth:getAuth(app),projectId:project,enabled:true}),q={token:x.token,from:days[0],to:days[1],expectedSourceSha:latest.sha256,expectedSourceRevision:latest.revision,includeIndependentAppointments:true};
 const p=await api.preview(q),args={token:x.token,plan:p.plan,expectedDigest:p.digest,confirmed:true};
 const first=await api.prepare({...args,count:1});assert.equal(first.completed[0].independentRequired,true);
 const typed=createTypedAppointmentCandidate({db:x.d,sdk,session,enabled:true}),edit={day:x.day,sourceSha:latest.sha256,rowId:'r0',expectedRevision:0,expectedPersonId:'p1',personId:'p2',operationId:'horizon-edit',confirmed:true};
 await typed.reassign(edit);
 const resumed=await api.prepare({...args,count:2});assert.equal(resumed.completed.length,2);assert.equal(resumed.completed[0].appointmentRevision,1);assert.deepEqual((await typed.inspect({day:days[1],sourceSha:latest.sha256})).rows,{});
 const f=x.flow,approval=await f.inspectProjectedApproval(x.day);assert.equal(approval.appointmentPin.revision,1);
 const req={db,types,auth:getAuth(app),projectId:project,token:x.token,expectedSourceSha:latest.sha256,expectedSourceRevision:latest.revision,meetingDate:x.day,meetingType:'WEEKEND',confirmed:true,enabled:true,receiptId:approval.receiptId};
 await assert.rejects(publishProjectedDayLab(req),/PROJECTED_INDEPENDENT_DOWNGRADE/);
 const path=db.doc('typedAppointmentDaysLab/'+latest.sha256+'_'+x.day),before=(await path.get()).data();await path.delete();
 try{
  await assert.rejects(f.inspectProjectedApproval(x.day),/PROJECTED_INDEPENDENT_DAY_REQUIRED/);
  await assert.rejects(publishProjectedDayLab({...req,independentAppointmentsRequired:true}),/PROJECTED_INDEPENDENT_DAY_REQUIRED/);
  const p0=(await db.doc('attendanceProjectedDays/'+x.day).get()).data(),manifest=(await db.doc('sparkManifestVersions/'+p0.manifestSha).get()).data().manifest,m=p0.meetingId,r=p0.revisionId,day=x.day,b=sdk.writeBatch(x.d);
  b.set(sdk.doc(x.d,'attendanceMeetings',m),{meeting_id:m,meeting_date:day,meeting_type:p0.meetingType,active_revision_id:r,pending_revision_id:null,latest_finalized_revision_id:null});
  b.set(sdk.doc(x.d,'attendanceMeetings',m,'attendanceRevisions',r),{meeting_id:m,revision_id:r,revision_no:1,state:'OPEN',version:0,item_document_count:0,source_sha256:p0.projectionSha,roster_ids:manifest.roster_ids,seat_ids:manifest.seat_ids,selected_modes:[1],lock_contract:'spark-lock-v1',approved_manifest_sha256:p0.manifestSha,approved_manifest_day:day,projected_source_receipt_id:p0.receiptId,projected_legacy_source_sha256:p0.legacySourceSha,projected_legacy_source_revision:p0.legacySourceRevision});
  b.set(sdk.doc(x.d,'attendanceMeetingDays',day),{date:day,meeting_type:p0.meetingType,source_sha256:p0.projectionSha,meeting_id:m,revision_id:r});
  b.update(sdk.doc(x.d,'sparkSourceActivity','current'),{active_meeting_id:m,active_revision_id:r,version:1});await assertFails(b.commit());
 }finally{await path.create(before);}
 await f.inspect(x.day);const fresh=await f.inspectProjectedApproval(x.day);
 let s=await f.provision({projectedApproval:true,meetingDate:x.day,meetingType:'WEEKEND',selectedModes:[1,2,3],expectedReceiptId:fresh.receiptId,expectedFullSourceSha:fresh.fullSourceSha,expectedFullSourceRevision:fresh.fullSourceRevision,expectedAppointmentPin:fresh.appointmentPin},{confirmed:true});assert.equal(s.state,'OPEN');assert.equal((await db.doc('attendanceAppointmentPinsLab/'+x.day).get()).data().revision,1);
 // Exact projected initial authority, three selected modes. Lock before any
 // observations must still be authorized without relying on legacy SHA match.
 const path2=db.doc('attendanceProjectedDays/'+x.day),p2=(await path2.get()).data();
 await path2.update({receiptId:'0'.repeat(64)});
 try{await assert.rejects(f.lock(s,{confirmed:true}));}finally{await path2.set(p2);}
 s=await f.inspect(x.day);s=await f.lock(s,{confirmed:true});assert.equal(s.state,'LOCKED_REVIEW');
 s=await f.abortReview(s,{confirmed:true});assert.equal(s.state,'OPEN');
 assert.equal((await db.doc('attendanceAppointmentPinsLab/'+x.day).get()).data().revision,1);
});

if(process.env.ATASST_PHONE_PREP==='1')test('phone preparation: reviewed bootstrap, future day, input, close, reopen and reclose',async()=>{
 const {createInitialMembershipApplyLab}=await import('../../server/initial-membership-apply-lab.mjs');
 const {createPhonePreparationCandidate}=await import('../../attendance-phone-preparation-candidate.mjs');
 const x=await seed('phone',3,1,false,100,false,true),job='phone-first';
 const client=d=>createPhonePreparationCandidate({db:d,sdk,enabled:true});
 const phone=client(x.d),peer=client(env.authenticatedContext(x.uid,{auth_time:Math.floor(Date.now()/1000),firebase:{sign_in_provider:'google.com'}}).firestore());
 const evidence={people:x.source.people.map(p=>({person_id:p.person_id,display_name:p.display_name,is_active:true})),
  groups:[{group_id:'g1',group_name:'Synthetic group',active_state:'ACTIVE'}],
  memberships:x.source.people.map(p=>({membership_id:'h'+p.person_id.slice(1),person_id:p.person_id,group_id:'g1',valid_from:'2020-01-01',valid_to:null,evidence_sha256:'a'.repeat(64)}))};
 evidence.digest=createHash('sha256').update(JSON.stringify(evidence)).digest('hex');
 const author=createInitialMembershipApplyLab({db,types,enabled:true});
 await author.stage({...x.req,actorUid:x.uid,referenceDay:x.day,confirmedInventory:true,evidence},{operationId:job,confirmed:true});
 const packet=await author.approvePhonePlan({operationId:job,confirmed:true});
 await assert.rejects(author.applyNext({operationId:job,expectedIndex:0,confirmed:true}),/BOOTSTRAP_PHONE_AUTHORITY_ACTIVE/);
 await assert.rejects(author.finalize({operationId:job,confirmed:true}),/BOOTSTRAP_PHONE_AUTHORITY_ACTIVE/);
 assert.equal((await db.collection('phonePreparationPlans/'+job+'/steps').get()).size,0);
 const {preparePhonePacket}=await import('../../attendance-phone-inventory-candidate.mjs');
 const oldPeople=(await db.collection('people').get()).docs.map(d=>d.data());
 const oldAccounts=(await db.collection('userAccounts').get()).docs.map(d=>({uid:d.id,data:d.data()}));
 const portable=await preparePhonePacket({job,raw:x.raw,sourceRevision:1,actorUid:x.uid,registeredAt:new Date(packet.steps.find(s=>s.kind==='personMembershipControls').row.updated_at).toISOString(),referenceDay:x.day,meetingType:'WEEKEND',evidence,existingPeople:oldPeople,existingAccounts:oldAccounts});
 assert.deepEqual(portable,packet);
 const authority=sdk.doc(x.d,'phonePreparationAuthority/current');
 await assertFails(sdk.updateDoc(authority,{rootHash:'1'.repeat(64)}));
 const damaged=structuredClone(portable);damaged.steps[0].key='changed';
 await assert.rejects(phone.stagePlan(damaged),/PHONE_STEP_MISMATCH/);
 assert.equal(portable.steps.length,500);
 const {typedPhoneStep}=await import('../../attendance-phone-plan-format.mjs');
 const forged=typedPhoneStep(packet.steps[0],sdk.Timestamp);forged.key='unapproved';
 await assertFails(sdk.setDoc(sdk.doc(x.d,'phonePreparationPlans',job,'steps','0'),forged));
 await phone.stagePlan(packet);
 const other=client(env.authenticatedContext('other',{role:'MASTER_ADMIN',firebase:{sign_in_provider:'google.com'}}).firestore());
 await assert.rejects(other.preview());const account=await db.doc('userAccounts/'+x.uid).get();
 const run={job,limit:3,confirmed:true};
 await phone.resume(run);
 const current=sdk.doc(x.d,'phonePreparationState/bootstrap');
 await assertFails(sdk.updateDoc(current,{ready:true}));
 assert.equal((await db.doc('sparkMembershipEpoch/current').get()).exists,false);
 await Promise.all([phone.resume(run),peer.resume(run)]);
 await sdk.disableNetwork(x.d);try{await assert.rejects(phone.preview());}finally{await sdk.enableNetwork(x.d);}
 while(!(await peer.resume({...run,limit:8})).ready){}
 assert.deepEqual((await db.doc('userAccounts/'+x.uid).get()).data(),account.data());
 assert.deepEqual((await db.doc('people/p1').get()).data(),oldPeople[0]);
 assert.equal((await db.collection('people').get()).size,100);await x.initReference();
 // Synthetic designation after bootstrap; not a production enrollment path.
 const reviewerUid='future-reviewer',reviewerPerson=db.doc('people/p2');
 await reviewerPerson.update({user_account_uid:reviewerUid});
 await db.doc('userAccounts/'+reviewerUid).create({role:'MASTER_ADMIN',account_status:'ACTIVE',person_id:'p2'});
 await db.doc('phonePreparationReviewers/'+reviewerUid).create({enabled:true,personId:'p2'});
 const rd=env.authenticatedContext(reviewerUid,{auth_time:Math.floor(Date.now()/1000),firebase:{sign_in_provider:'google.com'}}).firestore(),reviewer=client(rd);
 const h=createProjectedHorizonLab({db,types,auth:getAuth(app),projectId:project,enabled:true}),future=x.source.meeting_dates[1].date;
 const standalone=await reviewer.buildDayCandidate({day:future,uid:reviewerUid});assert.equal(standalone.publicationAllowed,false);assert.equal(standalone.typed.revision,0);
 assert.equal((await db.doc('phonePreparationDays/'+future).get()).exists,false);assert.equal((await db.doc('typedAppointmentDaysLab/'+x.raw.sha256+'_'+future).get()).exists,false);
 const {createOnDemandPhonePublisherLab}=await import('../../server/phone-publisher-once-lab.mjs');
 const publisher=createOnDemandPhonePublisherLab({db,types,auth:getAuth(app),projectId:project,enabled:true});
 const request={token:x.token,from:x.day,to:future,expectedSourceSha:x.raw.sha256,expectedSourceRevision:1};
 const review=await publisher.preview(request);assert.equal(review.plan.days.length,2);
 assert.equal((await db.doc('phonePreparationDays/'+future).get()).exists,false);
 await assert.rejects(publisher.publish({token:x.token,review,expectedDigest:'0'.repeat(64),confirmed:true}),/PHONE_PUBLISH_CONFIRMATION/);
 await assert.rejects(publisher.publish({token:x.token,review,expectedDigest:review.digest,confirmed:false}),/PHONE_PUBLISH_CONFIRMATION/);
 await assert.rejects(publishManifestLab(x.req),/PHONE_PUBLISHER_BOUNDARY/);
 const first=await publisher.publish({token:x.token,review,expectedDigest:review.digest,confirmed:true,count:1});
 assert.equal(first.state,'PARTIAL');assert.equal(first.nextIndex,1);
 assert.equal((await db.doc('phonePreparationDays/'+future).get()).exists,false);
 const last=await publisher.publish({token:x.token,review,expectedDigest:review.digest,confirmed:true,startIndex:1,count:1});
 assert.equal(last.state,'COMPLETE');assert.equal(last.nextIndex,2);
 const replay=await publisher.publish({token:x.token,review,expectedDigest:review.digest,confirmed:true,startIndex:1,count:1});assert.equal(replay.state,'COMPLETE');
 const bypass={...x.req,auth:getAuth(app),token:x.token,enabled:true,receiptId:standalone.receiptId,independentAppointmentsRequired:true};
 await assert.rejects(publishProjectedDayLab(bypass),/PHONE_PUBLISHER_BOUNDARY/);
 assert.equal(standalone.receiptId,(await db.doc('phonePreparationDays/'+future).get()).data().binding.receiptId);
 assert.equal(standalone.manifestSha,(await db.doc('phonePreparationDays/'+future).get()).data().binding.manifestSha);
 assert.equal(standalone.projectionSha,(await db.doc('phonePreparationDays/'+future).get()).data().binding.projectionSha);
 assert.equal((await db.doc('attendanceProjectedDays/'+x.day).get()).exists,false);
 const a=(await sdk.getDocFromServer(sdk.doc(x.d,'phonePreparationDays',future))).data();
 const dest=sdk.doc(x.d,'attendanceProjectedDays',future);
 await assert.rejects(phone.prepareDay(future)); // trusted proposal is not an independent approval
 const proposed=await reviewer.inspectDayReview(future),todayProposal=await reviewer.inspectDayReview(x.day);
 const checked=await reviewer.verifyDayProposal({day:future,uid:reviewerUid});assert.equal(checked.verified,true);assert.equal(checked.projectionSha,proposed.envelope.binding.projectionSha);
 await assert.rejects(phone.verifyDayProposal({day:future,uid:x.uid}));
 const damagedBatch=db.doc('attendanceProjectedBatches/'+checked.projectionSha),originalBatch=(await damagedBatch.get()).data();
 await damagedBatch.update({payload_json:'{}'});try{await assert.rejects(reviewer.verifyDayProposal({day:future,uid:reviewerUid}),/PHONE_PROJECTION_MISMATCH/);}finally{await damagedBatch.set(originalBatch);}
 const reviewArgs={review:proposed,actorUid:x.uid,reviewerUid,confirmed:true};
 const reviewPath=sdk.doc(rd,'phonePreparationDayReviews',future,'versions',proposed.key);
 const reviewData={envelope:proposed.envelope,actorUid:x.uid,reviewerUid,approvedAt:sdk.serverTimestamp()};
 await assertFails(sdk.setDoc(sdk.doc(x.d,'phonePreparationDayReviews',future,'versions',proposed.key),{...reviewData,reviewerUid:x.uid}));
 await assertFails(sdk.setDoc(reviewPath,{...reviewData,envelope:{...proposed.envelope,appointmentRevision:999}}));
 await assertFails(sdk.setDoc(reviewPath,{...reviewData,actorUid:reviewerUid}));
 const range=await reviewer.inspectReviewRange({from:x.day,to:future,uid:reviewerUid});
 assert.deepEqual(range.results.map(x=>[x.day,x.state]),[[x.day,'NEEDS_REVIEW'],[future,'NEEDS_REVIEW']]);
 assert.equal(range.actorUid,x.uid);
 const badReview={...todayProposal,envelope:{...todayProposal.envelope,appointmentRevision:999}};
 await assert.rejects(reviewer.approveDays({reviews:[proposed,proposed],actorUid:x.uid,reviewerUid,confirmed:true}),/PHONE_DAY_SELECTION/);
 const approved=await reviewer.approveDays({reviews:[proposed,badReview],actorUid:x.uid,reviewerUid,confirmed:true});
 assert.equal(approved.state,'STOPPED_UNCONFIRMED');assert.deepEqual(approved.completed.map(x=>x.day),[future]);
 const finished=await reviewer.approveDays({reviews:[todayProposal],actorUid:x.uid,reviewerUid,confirmed:true});assert.equal(finished.state,'COMPLETE');
 await assertFails(sdk.deleteDoc(reviewPath));await assertFails(sdk.updateDoc(reviewPath,{actorUid:reviewerUid}));
 await assert.rejects(reviewer.prepareDay(future));
 await assertFails(sdk.setDoc(dest,{...a.binding,projectionSha:'f'.repeat(64)}));
 const t=db.doc('typedAppointmentDaysLab/'+x.raw.sha256+'_'+future),old=(await t.get()).data();
 await t.delete();await assert.rejects(phone.prepareDay(future));await t.create(old);
 await t.update({revision:old.revision+1});await assert.rejects(phone.prepareDay(future));await t.set(old);
 const sourceHead=db.doc('sourceImportState/current');await sourceHead.update({revision:2});await assert.rejects(phone.prepareDay(future));await sourceHead.update({revision:1});
 const missing='2099-01-01';
 await assert.rejects(phone.prepareDays({days:[future,future],confirmed:true}),/PHONE_DAY_SELECTION/);
 const partial=await phone.prepareDays({days:[future,missing,x.day],confirmed:true});
 assert.equal(partial.state,'STOPPED_UNCONFIRMED');assert.deepEqual(partial.completed.map(x=>x.day),[future]);assert.deepEqual(partial.remaining,[missing,x.day]);
 assert.equal((await db.doc('attendanceProjectedDays/'+x.day).get()).exists,false);
 const done=await peer.prepareDays({days:[future,x.day],confirmed:true});
 assert.equal(done.state,'COMPLETE');assert.equal(done.completed.length,2);
 const linked=await reviewer.inspectReviewRange({from:x.day,to:future,uid:reviewerUid});assert.deepEqual(linked.results.map(x=>x.state),['LINKED','LINKED']);
 const f=x.flow;await f.inspect(x.day);
 // A valid ordinary appointment reassignment after linking must not silently
 // change the reviewed appointment version at OPEN.
 const typedClient=createTypedAppointmentCandidate({db:x.d,sdk,session:()=>({uid:x.uid,same:()=>true}),enabled:true});
 await typedClient.reassign({day:x.day,sourceSha:x.raw.sha256,rowId:'r0',expectedRevision:0,expectedPersonId:'p1',personId:'p2',operationId:'phone-before-open',confirmed:true});
 const changedPin=await f.inspectProjectedApproval(x.day);
 assert.equal(changedPin.appointmentPin.revision,1);
 await assert.rejects(f.provision({projectedApproval:true,meetingDate:x.day,meetingType:'WEEKEND',selectedModes:[1],expectedReceiptId:changedPin.receiptId,expectedFullSourceSha:changedPin.fullSourceSha,expectedFullSourceRevision:changedPin.fullSourceRevision,expectedAppointmentPin:changedPin.appointmentPin},{confirmed:true}));
 assert.equal((await db.doc('attendanceMeetingDays/'+x.day).get()).exists,false);
 const updatedReview=await publisher.preview(request);
 assert.equal((await publisher.publish({token:x.token,review:updatedReview,expectedDigest:updatedReview.digest,confirmed:true,count:1})).state,'PARTIAL');
 const updated=await reviewer.inspectDayReview(x.day);assert.equal(updated.envelope.appointmentRevision,1);
 await reviewer.approveDay({...reviewArgs,review:updated});await phone.prepareDay(x.day);
 assert.equal(f.current().uncertain,true);assert.equal((await f.inspect(x.day)).state,'MISSING');assert.equal(f.current().uncertain,false);
 const pin=await f.inspectProjectedApproval(x.day);
 let s=await f.provision({projectedApproval:true,meetingDate:x.day,meetingType:'WEEKEND',selectedModes:[1],expectedReceiptId:pin.receiptId,expectedFullSourceSha:pin.fullSourceSha,expectedFullSourceRevision:pin.fullSourceRevision,expectedAppointmentPin:pin.appointmentPin},{confirmed:true});
 async function inputAndClose(count,revision){
  const p=await f.pinnedInput(s),store=createObservationStore({db:x.d,sdk,getUid:()=>x.uid,sessionValid:u=>u===x.uid});
  const c=await store.connect(s.meetingId,s.revisionId,bindingFromSource(p.source,p.sourceSha,s.selectedModes));
  await store.save(c,1,{counts:[0,count,0,0,0,0],expectedRevision:revision,operationId:'phone-save-'+count});
  s=await f.lock(s,{confirmed:true});const v=await f.review(s);let proof;
  do{proof=await f.advanceProof(s,{steps:4});}while(!proof.observationProofComplete);
  assert.equal((await f.close(s,{token:v.token,confirmed:true})).totals.total,count);
 }
 await inputAndClose(1,0);const original=db.doc('attendanceMeetings/'+s.meetingId+'/attendanceRevisions/rev-1'),closed=(await original.get()).data();
 await assert.rejects(phone.prepareDay(x.day));s=await f.inspect(x.day);s=await f.beginReopen(s,{confirmed:true});let copy;
 do{copy=await f.advanceCopy(s,{steps:4});}while(!copy.copyComplete);
 s=await f.activateCopy(s,{confirmed:true});await inputAndClose(2,1);
 const refresh=await h.preview({token:x.token,from:x.day,to:future,expectedSourceSha:x.raw.sha256,expectedSourceRevision:1,includeIndependentAppointments:true,pendingOnly:true});
 assert.deepEqual(refresh.plan.days.map(d=>d.day),[future]);
 const afterClose=await reviewer.inspectReviewRange({from:x.day,to:future,uid:reviewerUid});assert.deepEqual(afterClose.results.map(x=>x.state),['PRESERVE_EXISTING','LINKED']);
 assert.deepEqual((await original.get()).data(),closed);
});

// Independent reviewer approval is exercised through the browser SDK, not an
// Admin SDK approval writer. Only designation and account fixtures are seeded.
if(process.env.ATASST_PHONE_PREP==='1')test('phone preparation: separate designated reviewer issues immutable initial approval',async()=>{
 const x=await seed('phone-review',3,1,false,0,false,true),reviewerUid='reviewer-phone',job='reviewed-bootstrap';
 const person={person_id:'p2',display_name:x.source.people[1].display_name,is_active:true,user_account_uid:reviewerUid};
 await db.doc('people/p2').create(person);
 await db.doc('userAccounts/'+reviewerUid).create({role:'MASTER_ADMIN',account_status:'ACTIVE',person_id:'p2'});
 const authClaims={auth_time:Math.floor(Date.now()/1000),firebase:{sign_in_provider:'google.com'}};
 const rd=env.authenticatedContext(reviewerUid,authClaims).firestore();
 const {preparePhonePacket}=await import('../../attendance-phone-inventory-candidate.mjs');
 const {createPhonePreparationCandidate}=await import('../../attendance-phone-preparation-candidate.mjs');
 const evidence={people:x.source.people.map(p=>({person_id:p.person_id,display_name:p.display_name,is_active:true})),
  groups:[{group_id:'g1',group_name:'Synthetic group',active_state:'ACTIVE'}],
  memberships:x.source.people.map(p=>({membership_id:'h'+p.person_id.slice(1),person_id:p.person_id,group_id:'g1',valid_from:'2020-01-01',valid_to:null,evidence_sha256:'a'.repeat(64)}))};
 evidence.digest=createHash('sha256').update(JSON.stringify(evidence)).digest('hex');
 const inventory={job,raw:x.raw,sourceRevision:1,actorUid:x.uid,registeredAt:new Date().toISOString(),referenceDay:x.day,meetingType:'WEEKEND',evidence,
  existingPeople:(await db.collection('people').get()).docs.map(d=>d.data()),existingAccounts:(await db.collection('userAccounts').get()).docs.map(d=>({uid:d.id,data:d.data()}))};
 const packet=await preparePhonePacket(inventory);
 const {attachMembershipEvidence}=await import('../../attendance-phone-inventory-candidate.mjs'),{evidence:discarded,...basis}=inventory,workbook={schema:'atasst-membership-evidence-xlsx-v1',evidence:{people:evidence.people,groups:evidence.groups,memberships:evidence.memberships}};const attached=await attachMembershipEvidence({...basis,schema:'phone-private-inventory-v1'},workbook);assert.deepEqual(await preparePhonePacket(attached),packet);await assert.rejects(attachMembershipEvidence({...attached,evidence:{...attached.evidence,memberships:[]}},workbook),/PHONE_EVIDENCE_CONFLICT/);await assert.rejects(attachMembershipEvidence({...basis,schema:'phone-private-inventory-v1'},{...workbook,evidence:{...workbook.evidence,memberships:[]}}),/BOOTSTRAP_INVENTORY_LIMIT/);
 const reviewer=createPhonePreparationCandidate({db:rd,sdk,enabled:true}),actor=createPhonePreparationCandidate({db:x.d,sdk,enabled:true});
 const req={inventory,reviewerUid,confirmed:true};
 const approval={job,actorUid:x.uid,count:packet.steps.length,rootHash:packet.rootHash,sourceSha:packet.sourceSha,sourceRevision:1,reviewerUid,approvedAt:sdk.serverTimestamp()};
 const reviewerDest=sdk.doc(rd,'phonePreparationAuthority/current');
 await assertFails(sdk.setDoc(sdk.doc(rd,'phonePreparationReviewers',reviewerUid),{enabled:true,personId:'p2'}));
 assert.equal(await reviewer.reviewerStatus(reviewerUid),false);
 await assert.rejects(reviewer.approveInitial(req));
 await db.doc('phonePreparationReviewers/'+reviewerUid).create({enabled:true,personId:'p2'});
 await db.doc('phonePreparationReviewers/'+x.uid).create({enabled:true,personId:'p1'});
 assert.equal(await reviewer.reviewerStatus(reviewerUid),true);
 await assertFails(sdk.getDocFromServer(sdk.doc(x.d,'phonePreparationReviewers',reviewerUid)));
 await assert.rejects(reviewer.approveInitial({...req,stillCurrent:()=>false}),/PHONE_SESSION_CHANGED/);
 await assertFails(sdk.setDoc(sdk.doc(x.d,'phonePreparationAuthority/current'),{...approval,reviewerUid:x.uid}));
 await assertFails(sdk.setDoc(reviewerDest,{...approval,sourceRevision:2}));
 await assertFails(sdk.setDoc(reviewerDest,{...approval,actorUid:reviewerUid}));
 await assertFails(sdk.setDoc(reviewerDest,{...approval,reviewerUid:x.uid}));
 await db.doc('membershipBootstrapLab/current').create({state:'STAGED'});
 await assert.rejects(reviewer.approveInitial(req));await db.doc('membershipBootstrapLab/current').delete();
 const result=await reviewer.approveInitial(req);assert.equal(result.rootHash,packet.rootHash);
 assert.equal((await db.doc('phonePreparationAuthority/current').get()).data().reviewerUid,reviewerUid);
 await assertFails(sdk.updateDoc(reviewerDest,{rootHash:'1'.repeat(64)}));
 await assertFails(sdk.deleteDoc(reviewerDest));
 await assert.rejects(reviewer.stagePlan(packet));
 await actor.stagePlan(packet);
 while(!(await actor.resume({job,confirmed:true,limit:8})).ready){}
 assert.equal((await db.doc('phonePreparationState/bootstrap').get()).data().ready,true);
 assert.equal((await db.collection('people').get()).size,3);
 assert.deepEqual((await db.doc('people/p2').get()).data(),person);
});

test('monthly Excel bounded sequential chunks preserve confirmed prefix and stop on changed remaining day',async()=>{
 const x=await seed('monthly-chunks',3,5,false,0,3),latest=(await x.api.load({token:x.token})).sourceState,session=()=>({uid:x.uid,same:()=>true});
 const periods=[...new Set(x.source.meeting_dates.map(d=>d.date.slice(0,7)))],period=periods.find(p=>x.source.meeting_dates.filter(d=>d.date.startsWith(p)).length>=3),days=x.source.meeting_dates.filter(d=>d.date.startsWith(period)).map(d=>d.date),scope='program_weekend';
 assert(period&&days.length>=3);
 for(const day of days)await prepareTypedAppointmentDayLab({db,auth:getAuth(app),projectId:project,token:x.token,day,expectedSourceSha:latest.sha256,expectedSourceRevision:latest.revision,confirmed:true,enabled:true});
 const typed=createTypedAppointmentCandidate({db:x.d,sdk,session,enabled:true}),reader=createDirectReferenceReaderCandidate({db:x.d,sdk,session,enabled:true}),independent=createIndependentAppointmentReaderCandidate({reader,typedReader:typed,db:x.d,sdk,session,enabled:true});
 const make=async(excel,target)=>{const base=await independent.month(period),out=await excel.exportMonth(period,scope),name=base.people.find(p=>p.person_id===target).display_name+' ['+target+']';return {part:scope,import_schema:'atasst-excel-design-v2',independentBinding:{month:period,digest:out.digest},program_rows:base.appointments.map(a=>({date:a.date,name,assignment_text:a.assignment_text})),public_talk_rows:[]};};
 const excel=createIndependentExcelCandidate({reader:independent,session,enabled:true});
 const first=await excel.preview(period,scope,await make(excel,'p2'));assert.equal(first.atomic,false);assert.equal(first.changes.length,days.length);
 const saved=await excel.apply(first.token,{confirmed:true});assert.equal(saved.count,days.length);assert((await independent.month(period)).appointments.every(a=>a.person_id==='p2'));
 let calls=0;
 const failing={...independent,reassignAppointments:async args=>{calls++;if(calls>1)throw Error('SYNTHETIC_STOP');return independent.reassignAppointments(args);},reassignAppointment:async args=>{throw Error('SYNTHETIC_STOP');}};
 const excel2=createIndependentExcelCandidate({reader:failing,session,enabled:true});
 const second=await excel2.preview(period,scope,await make(excel2,'p3')),partial=await excel2.apply(second.token,{confirmed:true});
 assert.equal(partial.state,'STOPPED_UNCONFIRMED');assert.equal(partial.count,2);assert.deepEqual(partial.remainingDates,days.slice(2));
 const after=await independent.month(period);assert.deepEqual(after.appointments.map(a=>a.person_id),days.map((_,i)=>i<2?'p3':'p2'));
 assert.equal((await x.api.load({token:x.token})).sourceState.sha256,latest.sha256);
});

test('same-date distinct duties may be reassigned to one person; monthly import preserves event sequence and exact duplicates denied',async()=>{
 const x=await seed('same-day-duties',3,0,false,0,false,false,true),latest=(await x.api.load({token:x.token})).sourceState,session=()=>({uid:x.uid,same:()=>true});
 await prepareTypedAppointmentDayLab({db,auth:getAuth(app),projectId:project,token:x.token,day:x.day,expectedSourceSha:latest.sha256,expectedSourceRevision:latest.revision,confirmed:true,enabled:true});
 const typed=createTypedAppointmentCandidate({db:x.d,sdk,session,enabled:true}),reader=createDirectReferenceReaderCandidate({db:x.d,sdk,session,enabled:true}),independent=createIndependentAppointmentReaderCandidate({reader,typedReader:typed,db:x.d,sdk,session,enabled:true}),excel=createIndependentExcelCandidate({reader:independent,session,enabled:true}),period=x.day.slice(0,7),scope='program_weekend';
 const base=await independent.month(period),out=await excel.exportMonth(period,scope),name=base.people.find(p=>p.person_id==='p2').display_name+' [p2]',candidate={part:scope,import_schema:'atasst-excel-design-v2',independentBinding:{month:period,digest:out.digest},program_rows:base.appointments.map(a=>({date:a.date,name,assignment_text:a.assignment_text})),public_talk_rows:[]};
 await assert.rejects(excel.preview(period,scope,{...candidate,program_rows:[...candidate.program_rows,candidate.program_rows[0]]}));
 const preview=await excel.preview(period,scope,candidate);assert.equal(preview.atomic,false);assert.equal(preview.chunks,2);assert(preview.changes.every(c=>c.multipleCount===2));
 const saved=await excel.apply(preview.token,{confirmed:true});assert.equal(saved.count,2);assert.deepEqual(saved.results.map(a=>a.revision),[1,2]);const actual=await independent.month(period);assert(actual.appointments.every(a=>a.person_id==='p2'));assert.equal(actual.independentDays[x.day].revision,2);
 assert.equal(globalThis.AtRealSource103.multipleAppointments(actual.appointments).get(JSON.stringify([x.day,'p2'])).size,2);
});

test('future appointment add update cancel versioned explicitly; prior source and typed events remain immutable',async()=>{
 const x=await seed('future-structure',3,2,false,0,3),old=await x.api.load({token:x.token}),s=old.sourceState,session=()=>({uid:x.uid,same:()=>true}),days=x.source.meeting_dates.map(d=>d.date),day=days[1],other=days[2];
 for(const d of days)await prepareTypedAppointmentDayLab({db,auth:getAuth(app),projectId:project,token:x.token,day:d,expectedSourceSha:s.sha256,expectedSourceRevision:s.revision,confirmed:true,enabled:true});
 const typed=createTypedAppointmentCandidate({db:x.d,sdk,session,enabled:true});
 const edit={day,sourceSha:s.sha256,rowId:'r0',expectedRevision:0,expectedPersonId:'p1',personId:'p2',operationId:'structure-prior-edit',confirmed:true};
 await typed.reassign(edit);const prev=await typed.readHistoricalDay(edit),event=await typed.readEvent(edit),otherOld=await typed.inspect({day:other,sourceSha:s.sha256});
 const {appointmentRowDigest}=await import('../../atasst-appointment-edit-request-candidate.mjs');
 const update={action:'UPDATE',day,reason:'explicit future correction',expectedRevision:1,rowId:'r0',beforeDigest:await appointmentRowDigest(prev.rows.r0),personId:'p2',assignment:'기도'};
 const add={action:'ADD',day,reason:'explicit extra duty',expectedRevision:1,personId:'p2',assignment:'낭독'};
 const cancel={action:'CANCEL',day:other,reason:'explicit cancellation',expectedRevision:0,rowId:'r0',beforeDigest:await appointmentRowDigest(otherOld.rows.r0)};
 const q={token:x.token,raw:s.raw,expectedSourceSha:s.sha256,expectedSourceRevision:s.revision,scope:'FUTURE_APPOINTMENT_STRUCTURE'};
 await assert.rejects(x.api.previewIndependentRebind({...q,operations:[{...add,day:x.day,expectedRevision:0}]}),/FUTURE_ONLY/);
 await assert.rejects(x.api.previewIndependentRebind({...q,operations:[add,{...add,reason:'duplicate'}]}),/DUPLICATE/);
 await assert.rejects(x.api.previewIndependentRebind({...q,operations:[{...cancel,beforeDigest:'0'.repeat(64)}]}),/ROW_STALE/);
 const reader=createDirectReferenceReaderCandidate({db:x.d,sdk,session,enabled:true}),independent=createIndependentAppointmentReaderCandidate({reader,typedReader:typed,db:x.d,sdk,session,enabled:true}),excel=createIndependentExcelCandidate({reader:independent,session,enabled:true});
 const {buildFutureAppointmentPacket}=await import('../../atasst-future-appointment-packet-candidate.mjs'),{createFutureAppointmentOperatorLab}=await import('../../server/future-appointment-operator-lab.mjs'),operator=createFutureAppointmentOperatorLab({db,auth:getAuth(app)});
 const packetMonth=await independent.month(day.slice(0,7)),manual=await excel.manualStructural({month:packetMonth,operation:{action:'ADD',day,personId:'p2',assignment:'낭독',reason:'explicit extra duty'},confirmed:true});assert.deepEqual(manual.operations,[add]);assert.equal(Object.hasOwn(manual,'token'),false);
 const scope='program_weekend',out=await excel.exportMonth(packetMonth.month,scope),names=new Map(packetMonth.people.map(p=>[p.person_id,p.display_name+' ['+p.person_id+']'])),candidate={part:scope,import_schema:'atasst-excel-design-v2',independentBinding:{month:packetMonth.month,digest:out.digest},program_rows:[...packetMonth.appointments.map(a=>({date:a.date,name:names.get(a.person_id),assignment_text:a.assignment_text})),{date:day,name:names.get('p2'),assignment_text:'낭독'}],public_talk_rows:[]};
 const officialCandidate={part:scope,import_schema:'atasst-initial-part-xlsx-v1',independentBinding:{month:packetMonth.month,digest:out.digest},appointments:[...packetMonth.appointments.filter(a=>a.meeting_type===packetMonth.meeting_dates.find(d=>d.date===a.date)?.meeting_type),{date:day,meeting_type:packetMonth.meeting_dates.find(d=>d.date===day).meeting_type,person_id:'p2',assignment_text:'낭독',source_row:9,source_column:9}]};
 const officialDiff=await excel.previewStructural(packetMonth.month,scope,officialCandidate);assert.equal(officialDiff.added.length,1);assert.equal(officialDiff.removed.length,0);
 const pureOnly={part:scope,import_schema:'atasst-initial-part-xlsx-v2',appointments:[officialCandidate.appointments.at(-1)]};const pureDiff=await excel.previewStructural(packetMonth.month,scope,pureOnly);assert.equal(pureDiff.added.length,1);assert.equal(pureDiff.removed.length,0);assert.equal(pureDiff.writes,0);
 const diff=await excel.previewStructural(packetMonth.month,scope,candidate),selected=await excel.selectStructural({selectionId:diff.selectionId,selectedIds:[diff.added[0].id],reason:'explicit extra duty',confirmed:true});assert.deepEqual(selected.operations,[add]);assert.equal((await x.api.load({token:x.token})).sourceState.sha256,s.sha256);
 await assert.rejects(operator.preview({token:x.token,packet:{...selected,actor:'wrong'}}),/FUTURE_PACKET_ACTOR/);
 const req={...q,operations:[update,add,cancel]},p=await x.api.previewIndependentRebind(req);
 const combined={...selected,operations:[update,...selected.operations,cancel]},packets=[{...selected,operations:[update]},selected,{...selected,operations:[cancel]}],opPreview=await operator.preview({token:x.token,packets});assert.equal(opPreview.digest,p.digest);assert.deepEqual(opPreview.plan.pendingPreparedDates,days);await assert.rejects(operator.preview({token:x.token,packets:[selected,selected]}),/FUTURE_BUNDLE_DUPLICATE/);await assert.rejects(operator.preview({token:x.token,packets:[selected,{...selected,sourceRevision:selected.sourceRevision+1}]}),/FUTURE_BUNDLE_BINDING/);assert.deepEqual(await operator.status({token:x.token,packet:combined,operationId:'structure-apply',expectedDigest:p.digest}),{state:'NOT_FOUND',operationId:'structure-apply',requiresFreshPreview:true});await assert.rejects(operator.apply({token:x.token,packet:combined,operationId:'structure-op-unconfirmed',expectedDigest:p.digest,confirmed:false}),/CONFIRMATION/);assert.deepEqual(p.plan.changedDates,[day,other]);assert.equal((await x.api.load({token:x.token})).sourceState.sha256,s.sha256);
 await assert.rejects(x.api.applyIndependentRebind({...req,expectedDigest:p.digest,operationId:'structure-unconfirmed',confirmed:false}),/CONFIRMATION/);
 const args={...req,expectedDigest:p.digest,operationId:'structure-apply',confirmed:true},done=await operator.apply({token:x.token,packets,operationId:args.operationId,expectedDigest:p.digest,confirmed:true});assert.equal(done.state,'FUTURE_APPOINTMENTS_VERSIONED_LAB_ONLY');assert.deepEqual(await x.api.applyIndependentRebind(args),done);const reordered={...combined,operations:combined.operations.map(op=>Object.fromEntries(Object.entries(op).reverse()))};const status=await operator.status({token:x.token,packet:reordered,operationId:args.operationId,expectedDigest:p.digest});assert.equal(status.state,'COMMITTED');assert.deepEqual(status.result,done);assert.equal(status.currentSourceMatches,true);await assert.rejects(x.api.applyIndependentRebind({...args,operations:[...args.operations].reverse()}),/REFERENCE_REPLAY_CONFLICT/);await assert.rejects(operator.status({token:x.token,packet:{...combined,operations:[add]},operationId:args.operationId,expectedDigest:p.digest}),/FUTURE_RECEIPT_CONFLICT/);
 const current=await x.api.load({token:x.token});assert.deepEqual(current.source.appointments.filter(a=>a.date===day).map(a=>[a.person_id,a.assignment_text]),[['p2','기도'],['p2','낭독']]);assert.equal(current.source.appointments.filter(a=>a.date===other).length,0);
 assert.deepEqual(await typed.readHistoricalDay(edit),prev);assert.deepEqual(await typed.readEvent(edit),event);
 const newDay=await typed.inspect({day,sourceSha:done.sourceSha});assert.equal(newDay.revision,0);assert.equal(Object.keys(newDay.rows).length,2);
 const receipt=(await db.doc('excelReferenceLab/current/receipts/structure-apply').get()).data();assert.equal(receipt.structuralAudit[2].action,'CANCEL');assert.deepEqual(receipt.structuralAudit[2].before,otherOld.rows.r0);assert.equal(receipt.structuralAudit[2].after,null);
 assert.deepEqual((await db.doc('sourceImportState/current').get()).data(),x.pointer);
});
