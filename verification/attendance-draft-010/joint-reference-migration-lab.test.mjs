import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {initializeApp,deleteApp} from 'firebase-admin/app';
import {getFirestore} from 'firebase-admin/firestore';
import {createHash} from 'node:crypto';
import '../../real-source-103.js';
import {emptyTalkState,planTalkChange,talkReports} from '../../public-talk-db-candidate.mjs';
import {talkBatchCandidate} from '../../atasst-spark-weekend-commit-candidate.mjs';
import {reconstructSourcePartition} from '../../source-partition-candidate.mjs';
import {migrateJointReferenceLab} from '../../server/joint-reference-migration-lab.mjs';
const SRC='demo-atasst-draft-010',DST='demo-atasst-joint-reference',apps=[];let db,target,raw,source,talk,talkRaw;
before(async()=>{
 if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.ATASST_DRAFT_CONFIRM!==SRC)throw Error('DEMO_ONLY');
 for(const id of [SRC,DST])apps.push(initializeApp({projectId:id},id+'-joint'));
 db=getFirestore(apps[0]);target=getFirestore(apps[1]);
 source={schema:'atasst-private-source-v1',source_note:'Synthetic joint migration',unknown:{preserve:true},people:[{person_id:'p1',display_name:'Synthetic member',gender:'남자',group_id:'g1',group_name:'G1'}],vehicles:[],seats:['left','center','right'].map((kind,i)=>({seat_id:'s'+i,kind,label:'S'+i,source_row:1,source_col:i+1,source_col_span:1})),meeting_dates:[{date:'2027-02-07',meeting_type:'WEEKEND'},{date:'2027-01-10',meeting_type:'WEEKEND'}],appointments:[{date:'2027-02-07',meeting_type:'WEEKEND',person_id:'p1',assignment_text:'Synthetic role B'},{date:'2027-01-10',meeting_type:'WEEKEND',person_id:'p1',assignment_text:'Synthetic role A'}]};
 const payload_json=JSON.stringify(source,null,1);raw={schema:source.schema,sha256:createHash('sha256').update(payload_json).digest('hex'),payload_json};
 const topics=Array.from({length:194},(_,i)=>({number:i+1,title:i>=162?'(사용하지 않음)':'Synthetic topic '+(i+1),active:i<162}));
 const input={date:'2027-01-10',topic_number:1,speaker_name:'Synthetic speaker',congregation:'Synthetic congregation'};
 talk=planTalkChange(emptyTalkState(topics),input,{meetingDates:source.meeting_dates,operationId:'initial',speakerSelection:{kind:'NEW',id:'e1',confirmNew:true}}).state;
 talkRaw=await talkBatchCandidate(talk);
 const b=db.batch();b.create(db.doc('sourceImportState/current'),{sha256:raw.sha256,revision:5});b.create(db.doc('sourceImportBatches/'+raw.sha256),raw);b.create(db.doc('sparkSourceActivity/current'),{schema:'spark-source-activity-v1',version:2,active_meeting_id:null,active_revision_id:null});await b.commit();
});
after(async()=>{for(const app of apps){await getFirestore(app).terminate();await deleteApp(app);}});
const opts=()=>({sourceDb:db,targetDb:target,confirmed:true,quiescent:true});
test('reject unconfirmed, incorrect target, active gate and orphan talk data before writing',async()=>{
 await assert.rejects(migrateJointReferenceLab({...opts(),confirmed:false}),/JOINT_CONFIRMATION_REQUIRED/);
 await assert.rejects(migrateJointReferenceLab({...opts(),targetDb:db}),/JOINT_MIGRATION_EMULATOR_ONLY/);
 const gate=db.doc('sparkSourceActivity/current');await gate.update({active_meeting_id:'busy',active_revision_id:'rev-1'});
 try{await assert.rejects(migrateJointReferenceLab(opts()),/JOINT_ATTENDANCE_ACTIVE/);}finally{await gate.update({active_meeting_id:null,active_revision_id:null});}
 const orphan=db.doc('publicTalkHistory/2027-01-10/versions/1');await orphan.create({synthetic:true});
 try{await assert.rejects(migrateJointReferenceLab(opts()),/JOINT_ORPHAN_TALK_DATA/);}finally{await orphan.delete();}
 assert.equal((await target.listCollections()).length,0);
});
test('same isolated target preserves source monthly partitions, original raw, talk history and statistics',async()=>{
 const b=db.batch();b.create(db.doc('publicTalkState/current'),{schema:'atasst-public-talk-pointer-v1',sha256:talkRaw.sha256,catalog_sha256:talkRaw.catalog_sha256,revision:1,source_sha256:raw.sha256,source_revision:5});b.create(db.doc('publicTalkVersionBatches/'+talkRaw.sha256),talkRaw);b.create(db.doc('publicTalkCatalogAnchor/current'),{schema:'atasst-public-talk-catalog-anchor-v1',sha256:talkRaw.catalog_sha256});await b.commit();
 const x=await migrateJointReferenceLab(opts());
 assert.equal(x.receipt.source_counts.appointments,2);assert.equal(x.receipt.talk_counts.topics,194);assert.equal(x.receipt.talk_counts.history,1);assert.equal(x.receipt.activation_allowed,false);assert.deepEqual(x.reports,talkReports(talk));
 const m=(await target.doc('sourcePartitionManifests/'+x.receipt.source_manifest_sha256).get()).data(),chunks=(await target.collection('sourcePartitionChunks').get()).docs.map(d=>d.data());
 assert.deepEqual(await reconstructSourcePartition({...m,chunks}),source);
 assert.deepEqual((await target.doc('sourcePartitionLegacy/'+raw.sha256).get()).data(),raw);
 assert.deepEqual((await target.doc('talkMigrationLegacy/'+talkRaw.sha256).get()).data(),talkRaw);
 assert.deepEqual((await db.doc('sourceImportBatches/'+raw.sha256).get()).data(),raw);
 assert.equal((await db.doc('jointReferenceMigrationLab/current').get()).exists,false);
 await assert.rejects(migrateJointReferenceLab(opts()),/JOINT_TARGET_NOT_EMPTY/);
});
