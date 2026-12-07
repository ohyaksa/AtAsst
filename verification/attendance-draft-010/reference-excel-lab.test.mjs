import {createHash} from 'node:crypto';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initializeApp,deleteApp} from 'firebase-admin/app';
import {getAuth} from 'firebase-admin/auth';
import {getFirestore} from 'firebase-admin/firestore';
import '../../source-intake-105.js';
import {createReferenceExcelLab} from '../../server/reference-excel-lab.mjs';
import {planUnifiedWeekend} from '../../atasst-final-excel-candidate.mjs';
test('Excel weekend commit, stale concurrent import, replay, monthly read and empty-target recovery',async()=>{
 const projectId='demo-atasst-draft-010',app=initializeApp({projectId},'reference-excel'),db=getFirestore(app);
 assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8080');
 assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST,'127.0.0.1:9099');
 const api=createReferenceExcelLab({db,auth:getAuth(app)});
 async function signIn(email){
  const response=await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=demo-only',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({requestUri:'http://localhost',postBody:new URLSearchParams({providerId:'google.com',id_token:JSON.stringify({sub:email,email,email_verified:true})}).toString(),returnSecureToken:true})});
  assert(response.ok);return response.json();
 }
 try{
  const {localId:uid,idToken:token}=await signIn('excel-master@example.invalid');
  const date='2027-02-07',source={people:[{person_id:'p',display_name:'Test',gender:'남자',group_id:'g',group_name:'Group',source_group_history:{}}],vehicles:[],appointments:[],meeting_dates:[{date,meeting_type:'WEEKEND',source_row:1,weekday:'일요일'}],source_files:[],seats:['left','center','right'].map((kind,i)=>({kind,seat_id:'s'+i,label:kind,source_row:1,source_col:i+1,source_col_span:1}))};
  const raw=await AtSourceIntake105.envelope(source);
  await db.doc('userAccounts/'+uid).set({role:'MASTER_ADMIN',account_status:'ACTIVE',person_id:'owner'});
  await db.doc('people/owner').set({is_active:true,user_account_uid:uid});
  await db.doc('sourceImportState/current').set({sha256:raw.sha256,revision:1});await db.doc('sourceImportBatches/'+raw.sha256).set(raw);
  await assert.rejects(api.load({token:(await signIn('excel-reader@example.invalid')).idToken}),/MASTER_REQUIRED/);
  const topics=Array.from({length:194},(_,i)=>({number:i+1,title:i<162?'Title '+i:'미사용',active:i<162})).map(t=>t.active?t:{...t,title:'사용하지 않음'});
  await api.initialize({token,confirmed:true,candidate:{part:'other',public_talk_topics:topics,derived_talk_dates:topics.map(t=>({number:t.number,dates:[]}))}});
  const state=await api.load({token});
  const plan=await planUnifiedWeekend({...state,talkState:state.talk,candidate:{import_schema:'atasst-excel-design-v2',part:'program_weekend',program_rows:[{date,name:'Test',assignment_text:'사회'}],public_talk_rows:[{date,topic_number:2,congregation:'Group',speaker_name:'Guest'}]},operationId:'excel1',selectSpeaker:()=>({kind:'NEW',id:'guest',confirmNew:true})});
  const broken=structuredClone(plan);broken.talkState.history[0].title='Invalid';
  await assert.rejects(api.commit({token,plan:broken,confirmed:true}));assert.equal((await api.load({token})).source.appointments.length,0);
  const commit=()=>api.commit({token,plan,confirmed:true});
  const [result,replayed]=await Promise.all([commit(),commit()]);assert.deepEqual(replayed,result);
  await assert.rejects(api.commit({token,plan:{...plan,operationId:'racing'},confirmed:true}),/STALE_REFERENCE_BASE/);
  const month=await api.month({token,period:'2027-02'});assert.equal(month.appointments.length,1);assert.equal(month.talks[0].title,'Title 1');
  const current=await api.load({token});assert.equal(current.talk.history.length,1);assert.equal(current.sourceState.sha256,result.sourceSha);
  const {createReferenceBackup,readReferenceBackup}=await import('../../atasst-reference-backup-candidate.mjs');
  let sheets;
  const backup=await createReferenceBackup({sourceState:current.sourceState,talkState:current.talk,talkRevision:current.talkRevision,readback:result,workbook:rows=>{sheets=rows;return AtSourceIntake105.workbook(rows)}});
  assert(backup.size>0);
  const tables=new Map(sheets),meta=Object.fromEntries(tables.get('안내'));
  const decoded=await readReferenceBackup({meta,sheetNames:[...tables.keys()],table:async n=>tables.get(n).map((row,i)=>({n:i+1,values:row.map(String)})),SPECS:AtSourceIntake105.SPECS,canonical:AtSourceIntake105.canonical});
  await assert.rejects(api.restore({token,backup:decoded,confirmed:true}),/EMPTY_RECOVERY_REQUIRED/);
  await db.recursiveDelete(db.doc('excelReferenceLab/current'));
  await api.restore({token,backup:decoded,confirmed:true});
  const restored=await api.load({token});
  assert.deepEqual(restored.talk,current.talk);assert.deepEqual(restored.source,current.source);
  assert.equal((await db.doc('sourceImportState/current').get()).data().sha256,raw.sha256);
  const large=structuredClone(restored.source);
  large.appointments=Array.from({length:450},(_,i)=>({...current.source.appointments[0],source_row:i+1,assignment_text:'자료'.repeat(200)}));
  const payload_json=JSON.stringify(large),sha256=createHash('sha256').update(payload_json).digest('hex');
  assert(Buffer.byteLength(payload_json)>262143);
  const enlarged={schema:'atasst-reference-rebind-plan-v1',operationId:'large',expected:{source_sha256:restored.sourceState.sha256,source_revision:restored.sourceState.revision,talk_sha256:restored.talkSha,talk_revision:restored.talkRevision,activity_version:0},raw:{schema:raw.schema,payload_json,sha256},talkState:restored.talk};
  await api.commit({token,plan:enlarged,confirmed:true});
  assert.deepEqual((await api.month({token,period:'2027-02'})).appointments,large.appointments);
  assert.deepEqual((await api.load({token})).sourceState.raw,enlarged.raw);
 }finally{await db.terminate();await deleteApp(app)}
});
