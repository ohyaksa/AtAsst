// Destructive TEST FIXTURE cleanup only. Never accepts a project or target from caller.
import {initializeApp,deleteApp} from 'firebase-admin/app';
import {getFirestore} from 'firebase-admin/firestore';
const projectId='demo-atasst-draft-010';
if(process.env.ATASST_DRAFT_CONFIRM!==projectId||process.env.ATASST_LIFECYCLE_LAB!=='1'||process.env.ATASST_COMBINATION_FIXTURE!=='1'||process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.FIREBASE_AUTH_EMULATOR_HOST!=='127.0.0.1:9099')throw Error('SYNTHETIC_FIXTURE_ONLY');
const app=initializeApp({projectId}),db=getFirestore(app);
try{
 const day=new Date(Date.now()+9*3600000).toISOString().slice(0,10),m='meeting-'+day;
 const p=(await db.doc('sourceImportState/current').get()).data(),raw=(await db.doc('sourceImportBatches/'+p.sha256).get()).data(),source=JSON.parse(raw.payload_json);
 if(source.source_note!=='격리 시험 원본'||source.people.length!==1||source.people[0].person_id!=='lab'||source.people[0].display_name!=='시험 성원'||source.meeting_dates.length!==1||source.meeting_dates[0].date!==day)throw Error('FIXTURE_IDENTITY');
 const meetings=await db.collection('attendanceMeetings').get(),days=await db.collection('attendanceMeetingDays').get(),gate=db.doc('sparkSourceActivity/current');
 if(meetings.size!==1||meetings.docs[0].id!==m||days.size!==1||days.docs[0].id!==day)throw Error('FIXTURE_INVENTORY');
 const meet=meetings.docs[0].data(),rev=(await db.doc('attendanceMeetings/'+m+'/attendanceRevisions/'+meet.latest_finalized_revision_id).get()).data(),g=(await gate.get()).data();
 if(rev?.state!=='CLOSED'||rev.source_sha256!==p.sha256||meet.active_revision_id!==meet.latest_finalized_revision_id||meet.pending_revision_id!==null||g.active_meeting_id!==null||g.active_revision_id!==null)throw Error('FIXTURE_NOT_CLOSED');
 await db.recursiveDelete(db.doc('attendanceMeetings/'+m));
 await db.doc('attendanceMeetingDays/'+day).delete();
 await gate.update({version:0});
 if(!(await db.collection('attendanceMeetings').get()).empty||!(await db.collection('attendanceMeetingDays').get()).empty)throw Error('FIXTURE_RESET_INCOMPLETE');
}finally{await db.terminate();await deleteApp(app);}
