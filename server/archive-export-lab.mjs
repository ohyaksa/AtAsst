// Isolated read-only full archive endpoint. No operational handler or restore.
import {isDeepStrictEqual} from 'node:util';
import {requireCurrentSession} from './account-session.mjs';
import {exportOperationalArchiveLab,verifyOperationalArchiveLab} from './operational-archive-candidate.mjs';
const check=(x,c)=>{if(!x)throw Error(c)},id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
export function createArchiveExportLab({db,auth,archiveTypes:types,projectId,archiveLab=false}){
 const guard=()=>check(archiveLab===true&&projectId==='demo-atasst-draft-010'&&db?.projectId===projectId&&auth?.app?.options?.projectId===projectId&&process.env.ATASST_DRAFT_CONFIRM===projectId&&process.env.FIRESTORE_EMULATOR_HOST==='127.0.0.1:8080'&&process.env.FIREBASE_AUTH_EMULATOR_HOST==='127.0.0.1:9099'&&types?.Timestamp&&types?.GeoPoint&&types?.DocumentReference,'ARCHIVE_EMULATOR_ONLY');
 guard();let busy=false;
 async function authorize(token){
  guard();const claims=await auth.verifyIdToken(token,true);check(id(claims.uid)&&claims.firebase?.sign_in_provider==='google.com','MASTER_REQUIRED');
  return db.runTransaction(async tx=>{
   const a=(await tx.get(db.doc('userAccounts/'+claims.uid))).data();check(a?.role==='MASTER_ADMIN'&&a.account_status==='ACTIVE'&&id(a.person_id),'MASTER_REQUIRED');requireCurrentSession(a,claims.auth_time);
   const [p,g]=await tx.getAll(db.doc('people/'+a.person_id),db.doc('sparkSourceActivity/current'));
   check(p.data()?.is_active===true&&p.data().user_account_uid===claims.uid,'MASTER_REQUIRED');
   const activity=g.data();check(activity?.schema==='spark-source-activity-v1'&&Number.isSafeInteger(activity.version)&&activity.version>=0&&activity.active_meeting_id===null&&activity.active_revision_id===null,'ARCHIVE_ATTENDANCE_ACTIVE');
   return {uid:claims.uid,account:a,activity};
  });
 }
 return async function exportArchive(req){
  check(req?.confirmed===true&&Object.keys(req).length===2&&typeof req.token==='string','ARCHIVE_CONFIRMATION_REQUIRED');check(!busy,'ARCHIVE_BUSY');busy=true;
  try{const before=await authorize(req.token),options={db,types,projectId,quiescent:true};
   const archive=await exportOperationalArchiveLab(options),body=verifyOperationalArchiveLab(archive,options),after=await authorize(req.token);
   check(isDeepStrictEqual(before,after),'ARCHIVE_AUTH_OR_ACTIVITY_DRIFT');
   return {archive,createdAt:new Date().toISOString(),documentCount:body.manifest.document_count};
  }finally{busy=false}
 };
}
