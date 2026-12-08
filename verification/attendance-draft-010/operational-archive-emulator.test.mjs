import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {initializeApp,deleteApp} from 'firebase-admin/app';
import * as types from 'firebase-admin/firestore';
import {exportOperationalArchiveLab,verifyOperationalArchiveLab,recoverOperationalArchiveLab} from '../../server/operational-archive-candidate.mjs';
const src='demo-atasst-draft-010',dst='demo-atasst-recovery-archive',apps=[];let db,target;
const options=(database,projectId)=>({db:database,types,projectId,quiescent:true});
before(async()=>{
 if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.ATASST_DRAFT_CONFIRM!==src)throw Error('DEMO_ONLY');
 for(const projectId of [src,dst])apps.push(initializeApp({projectId},projectId+'-archive-test'));
 db=types.getFirestore(apps[0]);target=types.getFirestore(apps[1]);
 const p='attendanceMeetings/m/attendanceRevisions/rev-1';
 const rows=[
 ['people/p1',{person_id:'p1',name:'Synthetic',joined:new types.Timestamp(1700000000,123456789),location:new types.GeoPoint(37,127),blob:Buffer.from([0,255,1]),n:1.5,flags:[true,false,null],map:{z:1,a:'한글'}}],
 ['userAccounts/a1',{role:'MASTER_ADMIN',person_id:'p1',must_change_password:false}],
 ['sourceImportBatches/source',{payload_json:'{"original":true}'}],
 ['attendanceMeetings/m',{meeting_id:'m',latest_finalized_revision_id:'rev-1'}],
 [p,{state:'CLOSED',person_ref:db.doc('people/p1'),counts:[1,0]}],
 [p+'/modeObservations/mode3/items/p1',{person_id:'p1',status:'IN_PERSON'}], // orphan parent
 [p+'/reviewProof/lock1',{next_index:1}],
 ['publicTalkTopics/5',{number:5,title:'Synthetic title'}],
 ['publicTalkHistory/2027-01-10/versions/1',{speaker_id:'s1',topic_number:5}],
 ['publicTalkAssignments/2027-01-10',{topic_number:5,speaker_id:'s1'}],
 ['externalSpeakers/s1',{name:'Synthetic speaker'}],
 ['personGroupMemberships/h1',{person_id:'p1',group_id:'g1'}]
 ];
 const b=db.batch();for(const [path,value] of rows)b.create(db.doc(path),value);await b.commit();
});
after(async()=>{for(const app of apps){await types.getFirestore(app).terminate();await deleteApp(app);}});
test('complete nested inventory with orphan parent, exact typed data, account metadata and historical records; isolated create-only recovery',async()=>{
 const archive=await exportOperationalArchiveLab(options(db,src)),body=verifyOperationalArchiveLab(archive,options(db,src));
 assert.equal(body.documents.length,12);assert(body.documents.some(x=>x.path.endsWith('mode3/items/p1')));assert(!body.documents.some(x=>x.path.endsWith('modeObservations/mode3')));
 assert.equal(body.manifest.auth_credentials_included,false);assert.equal(body.manifest.collection_counts.attendanceMeetings,4);
 const {archiveSheets,readOperationalArchiveWorkbook}=await import('../../atasst-operational-archive-xlsx-candidate.mjs');
 const tabs=await archiveSheets(archive,{createdAt:'2026-12-08T00:00:00.000Z'}),sheetNames=tabs.map(([name])=>name),table=async name=>tabs.find(([n])=>n===name)[1].map((values,i)=>({n:i+1,values})),meta=Object.fromEntries(tabs[0][1]);
 const wrapped=await readOperationalArchiveWorkbook({meta,partId:null,sheetNames,table});assert.deepEqual(wrapped.archive,archive);assert.equal(wrapped.operationalRestoreAllowed,false);
 const recovered=await recoverOperationalArchiveLab(wrapped.archive,{...options(target,dst),confirmed:true});assert.equal(recovered.documentCount,12);assert.equal(recovered.verified,true);
 const p=(await target.doc('people/p1').get()).data(),stored=(await db.doc('people/p1').get()).data();assert.equal(p.joined.seconds,stored.joined.seconds);assert.equal(p.joined.nanoseconds,stored.joined.nanoseconds);assert.equal(stored.joined.nanoseconds,123456000);assert.deepEqual(p.blob,Buffer.from([0,255,1]));assert.equal(p.location.latitude,37);
 const r=(await target.doc('attendanceMeetings/m/attendanceRevisions/rev-1').get()).data();assert.equal(r.state,'CLOSED');assert.equal(r.person_ref.path,'people/p1');assert.equal(r.person_ref.firestore,target);
 assert.equal((await db.doc('attendanceMeetings/m/attendanceRevisions/rev-1').get()).data().state,'CLOSED');
 await assert.rejects(recoverOperationalArchiveLab(archive,{...options(target,dst),confirmed:true}),/TARGET_NOT_EMPTY/);
 await assert.rejects(recoverOperationalArchiveLab(archive,{...options(db,src),confirmed:true}),/SOURCE_TARGET_SAME/);
});
test('rejects live target, corrupted archive, missing quiescence, capacity and credential fields',async()=>{
 const archive=await exportOperationalArchiveLab(options(db,src));
 assert.throws(()=>verifyOperationalArchiveLab({...archive,payload_json:archive.payload_json+' '},options(db,src)),/HASH_MISMATCH/);
 await assert.rejects(exportOperationalArchiveLab(options(db,'production')),/EMULATOR_ONLY/);
 await assert.rejects(exportOperationalArchiveLab({...options(db,src),quiescent:false}),/QUIESCENCE_REQUIRED/);
 await assert.rejects(exportOperationalArchiveLab({...options(db,src),maxDocs:1}),/ARCHIVE_.*LIMIT/);
 await db.doc('testSecrets/one').create({password_hash:'synthetic-not-a-real-secret'});
 try{await assert.rejects(exportOperationalArchiveLab(options(db,src)),/CREDENTIAL_FIELD_FOUND/)}finally{await db.doc('testSecrets/one').delete();}
});

test('logical readable views preserve source revisions, talk history and unknown document visibility',async()=>{
 const {archiveSheets,readOperationalArchiveWorkbook}=await import('../../atasst-operational-archive-xlsx-candidate.mjs'),{createHash}=await import('node:crypto');
 const h=x=>createHash('sha256').update(x).digest('hex'),typed=x=>typeof x==='number'?['number',String(x)]:['string',x],doc=(path,data)=>({path,value:['map',Object.keys(data).sort().map(k=>[k,typed(data[k])])]}),source={schema:'atasst-private-source-v1',people:[{person_id:'p',display_name:'합성 성원'}],vehicles:[{person_id:'p',plate_last4:'0007'}],appointments:[{person_id:'p',assignment_text:'합성 확성부'}],meeting_dates:[],seats:[],source_files:[]},talk={schema:'atasst-public-talk-v1',topics:[{number:1,title:'합성 제목',active:true}],speakers:[],assignments:[],history:[{date:'2027-01-03',title:'합성 제목',status:'HELD'}]};
 const payload=JSON.stringify(source),sh=h(payload),talkJson=JSON.stringify(talk),th=h(talkJson);
 const rows=[doc('sourceImportState/current',{sha256:sh,revision:2}),doc('sourceImportBatches/'+sh,{schema:source.schema,sha256:sh,payload_json:payload}),doc('publicTalkState/current',{sha256:th,revision:3}),doc('publicTalkVersionBatches/'+th,{schema:talk.schema,sha256:th,payload_json:talkJson}),doc('futureRoot/orphan/sub/x',{name:'future'})].sort((a,b)=>a.path<b.path?-1:1);
 const counts={};for(const d of rows){const k=d.path.split('/')[0];counts[k]=(counts[k]??0)+1;}
 const manifest={schema:'atasst-firestore-archive-lab-v1',source_project:'demo-atasst-readable',document_count:rows.length,collection_counts:counts,scope:'firestore-documents-only',auth_credentials_included:false},payload_json=JSON.stringify({manifest,documents:rows}),archive={schema:manifest.schema,sha256:h(payload_json),payload_json};
 const opts={createdAt:'2026-12-09T00:00:00.000Z'},tabs=await archiveSheets(archive,opts),t=new Map(tabs),read=()=>readOperationalArchiveWorkbook({meta:Object.fromEntries(t.get('안내')),partId:null,sheetNames:[...t.keys()],table:async n=>t.get(n).map((values,i)=>({n:i+1,values}))});
 assert.equal(t.get('열람_차량_001')[1][4],'0007');assert(t.get('열람_임명표_001')[1].includes('합성 확성부'));assert(t.get('열람_강연이력_001')[1].includes('HELD'));assert(t.get('열람상태').filter(r=>r[4]==='HASH_OK').length===2);assert.equal(t.get('DB_기타DB_001')[1][0],'futureRoot/orphan/sub/x');assert.equal((await read()).archive.payload_json,payload_json);
 t.get('열람_차량_001')[1][4]='9999';await assert.rejects(read(),/FULL_BACKUP_VISIBLE_MISMATCH/);
 const old=await archiveSheets(archive,{...opts,specVersion:'3.0'});assert(!old.some(([n])=>n==='열람상태'));
});
