import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {initializeApp,deleteApp} from 'firebase-admin/app';
import * as types from 'firebase-admin/firestore';
import {createHash} from 'node:crypto';
import '../../real-source-103.js';
import {publishManifestLab} from '../../server/manifest-publisher-lab.mjs';
const project='demo-atasst-draft-010',day='2027-01-10',p='p1',parent='attendanceParticipants/'+p,old='m1',current='m2',hp=id=>'personGroupMemberships/'+id,pp=id=>parent+'/groupMemberships/'+id;
let app,db,req,oldRow,currentRow;
const date=s=>types.Timestamp.fromMillis(Date.parse(s+'T00:00:00+09:00'));
const projectRow=x=>({person_id:x.person_id,group_id:x.group_id,valid_from:x.valid_from,valid_to:x.valid_to});
before(async()=>{
 if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.ATASST_DRAFT_CONFIRM!==project)throw Error('DEMO_ONLY');
 app=initializeApp({projectId:project},'epoch-manifest-inventory');db=types.getFirestore(app);
 const source={schema:'atasst-private-source-v1',people:[{person_id:p,display_name:'Synthetic',gender:'남자',group_id:'g2',group_name:'Synthetic group'}],vehicles:[],appointments:[],meeting_dates:[{date:day,meeting_type:'WEEKEND'}],seats:['left','center','right'].map((kind,i)=>({seat_id:'s'+i,kind,label:'S'+i,source_row:1,source_col:i+1,source_col_span:1}))};
 const payload_json=JSON.stringify(source),sha256=createHash('sha256').update(payload_json).digest('hex');
 req={db,types,projectId:project,meetingDate:day,meetingType:'WEEKEND',expectedSourceSha:sha256,expectedSourceRevision:1,confirmed:true,requireMembershipEpoch:true};
 oldRow={membership_id:old,person_id:p,group_id:'g1',valid_from:date('2020-01-01'),valid_to:date('2021-01-01'),revision:1};
 currentRow={...oldRow,membership_id:current,group_id:'g2',valid_from:oldRow.valid_to,valid_to:null};
 const b=db.batch(),add=(path,x)=>b.create(db.doc(path),x);
 add('sourceImportState/current',{sha256,revision:1});add('sourceImportBatches/'+sha256,{schema:source.schema,sha256,payload_json});
 add('sparkSourceActivity/current',{schema:'spark-source-activity-v1',version:0,active_meeting_id:null,active_revision_id:null});
 add('sparkMembershipEpoch/current',{schema:'spark-membership-epoch-v1',version:0,last_correction_id:null});
 add('groups/g1',{group_id:'g1'});add('groups/g2',{group_id:'g2'});
 add('people/'+p,{person_id:p,display_name:'Synthetic',is_active:true});add(parent,{display_name:'Synthetic',is_active:true});
 add('personMembershipControls/'+p,{person_id:p,membership_revision:0});add(hp(old),oldRow);add(hp(current),currentRow);add(pp(old),projectRow(oldRow));add(pp(current),projectRow(currentRow));await b.commit();
});
after(async()=>{await db?.terminate();if(app)await deleteApp(app);});
test('authoritative projection completeness and epoch publication use actual timestamp history',async()=>{
 const first=await publishManifestLab(req),pointer=db.doc('sparkDayManifestPointers/'+day),version=db.doc('sparkManifestVersions/'+first.manifestSha);
 assert.equal((await pointer.get()).data().membership_epoch,0);
 assert.equal((await version.get()).data().manifest.memberships[0].membership_id,current);
 // A historical change may leave the selected current membership identical.
 // Trusted publisher may reuse the immutable hash with an incremented epoch.
 const b=db.batch(),changed={...oldRow,group_id:'g2',revision:2};b.set(db.doc(hp(old)),changed);b.set(db.doc(pp(old)),projectRow(changed));b.update(db.doc('sparkMembershipEpoch/current'),{version:1,last_correction_id:'corr'});await b.commit();oldRow=changed;
 const again=await publishManifestLab(req);assert.equal(again.manifestSha,first.manifestSha);assert.equal((await pointer.get()).data().membership_epoch,1);assert.equal((await version.get()).data().manifest_sha256,first.manifestSha);
});
test('missing, extra, tampered or inactive projection blocks publishing and retains last trusted pointer',async()=>{
 const pointer=db.doc('sparkDayManifestPointers/'+day),before=(await pointer.get()).data();
 await db.doc(pp(old)).delete();try{await assert.rejects(publishManifestLab(req),/PROJECTION_INVENTORY_MISMATCH/);}finally{await db.doc(pp(old)).create(projectRow(oldRow));}
 await db.doc(pp('extra')).create(projectRow(oldRow));try{await assert.rejects(publishManifestLab(req),/PROJECTION_INVENTORY_MISMATCH/);}finally{await db.doc(pp('extra')).delete();}
 await db.doc(pp(current)).update({group_id:'g1'});try{await assert.rejects(publishManifestLab(req),/PROJECTION_ROW_MISMATCH/);}finally{await db.doc(pp(current)).set(projectRow(currentRow));}
 await db.doc(parent).update({display_name:'Tampered'});try{await assert.rejects(publishManifestLab(req),/PARTICIPANT_PROJECTION_MISMATCH/);}finally{await db.doc(parent).set({display_name:'Synthetic',is_active:true});}
 await db.doc('people/'+p).update({is_active:false});try{await assert.rejects(publishManifestLab(req),/INACTIVE_ROSTER_REVIEW/);}finally{await db.doc('people/'+p).update({is_active:true});}
 assert.deepEqual((await pointer.get()).data(),before);
});
