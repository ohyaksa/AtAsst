import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initializeApp,deleteApp} from 'firebase-admin/app';
import {getFirestore} from 'firebase-admin/firestore';
import {createMonthlyReferenceStore} from '../../server/monthly-reference-store-candidate.mjs';

test('monthly source and physical talk collections survive concurrent edits and retain prior rows',async()=>{
 assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8080');
 const app=initializeApp({projectId:'demo-atasst-draft-010'},'monthly-reference');
 const db=getFirestore(app),store=createMonthlyReferenceStore({db,enabled:true});
 try{
  const source={schema:'atasst-private-source-v1',people:[{person_id:'p',display_name:'Synthetic'}],vehicles:[],seats:[],meeting_dates:[{date:'2026-12-01',meeting_type:'WEEKEND'}],appointments:[],source_files:[],extra:{untouched:true}};
  const talk={schema:'atasst-public-talk-v1',topics:Array.from({length:194},(_,i)=>({number:i+1,title:i===11?'Synthetic title':'Synthetic '+(i+1),active:true})),speakers:[],assignments:[],history:[]};
  assert.equal((await store.initialize(source,talk)).talkRows,194);
  const before=await store.readMonth('2026-12');assert.deepEqual(before.meeting_dates,source.meeting_dates);
  const next={expectedVersion:1,meeting_dates:before.meeting_dates,appointments:[{date:'2026-12-01',meeting_type:'WEEKEND',person_id:'p',assignment_text:'안내',unknown:'kept'}]};
  const attempts=await Promise.allSettled([store.saveMonth('2026-12',next),store.saveMonth('2026-12',{...next,appointments:[{...next.appointments[0],assignment_text:'음향'}]})]);
  assert.equal(attempts.filter(x=>x.status==='fulfilled').length,1);
  assert.equal(attempts.filter(x=>x.status==='rejected').length,1);
  const after=await store.readMonth('2026-12');assert.equal(after.version,2);
  assert.deepEqual((await db.doc('monthlyReferenceGroups/2026-12_1').get()).data().appointments,[]);
  assert.deepEqual((await db.doc('monthlyReferenceVersions/1').get()).data().fixed.extra,{untouched:true});
  assert.deepEqual((await store.readTalkMonth('2026-12')).assignments,[]);
  await assert.rejects(store.saveMonth('2026-12',{expectedVersion:2,meeting_dates:before.meeting_dates,appointments:[{...next.appointments[0],unknown:undefined}]}),/REFERENCE_UNKNOWN_FIELD_REMOVED/);
  const row={date:'2026-12-01',topic_number:12,title:'Synthetic title',speaker_kind:'LOCAL',speaker_id:'p',speaker_name:'Synthetic',congregation:'Sample',status:'SCHEDULED',revision:1,operation_id:'talk-one'};
  await store.saveTalk(row.date,row,{expectedRevision:0,operationId:'talk-one'});
  assert.equal((await store.readTalkMonth('2026-12')).assignments[0].topic_number,12);
  assert.deepEqual((await store.readTalkMonth('2026-12')).history,[row]);
  await assert.rejects(store.saveMonth('2026-12',{expectedVersion:2,meeting_dates:[],appointments:[]}),/REFERENCE_LINK_INVALID/);
  await assert.rejects(store.saveTalk(row.date,row,{expectedRevision:0,operationId:'talk-one'}),/STALE_TALK_ASSIGNMENT/);
  assert.equal((await db.doc('publicTalkHistory/2026-12-01/versions/1').get()).data().row.title,'Synthetic title');
  await assert.rejects(store.saveMonth('2026-12',{expectedVersion:2,meeting_dates:[],appointments:next.appointments}),/REFERENCE_LINK_INVALID/);
  await assert.rejects(store.saveTalk(row.date,{...row,revision:2},{expectedRevision:1,operationId:row.operation_id}),/DUPLICATE_OPERATION/);
  const changed={...row,status:'HELD',revision:2,operation_id:'talk-two'};
  await store.saveTalk(row.date,changed,{expectedRevision:1,operationId:'talk-two'});
  assert.deepEqual((await store.readTalkMonth('2026-12')).history,[row,changed]);
  assert.equal((await db.doc('publicTalkHistory/2026-12-01/versions/2').get()).data().sequence,1);
  assert.equal((await store.readMonth('2026-12')).version,2);
 }finally{await db.terminate();await deleteApp(app)}
});
