// Today-only numeric input. Same stored observation document as MASTER;
// no full-source, person, seat or historical document read is granted.
const check=(x,c)=>{if(!x)throw Error(c)};
const date=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
const sha=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
const counts=x=>Array.isArray(x)&&x.length===6&&x.every(v=>Number.isSafeInteger(v)&&v>=0&&v<=9999);
export function createAdminMode1Candidate({db,sdk,account,today,enabled=false}={}){
 check(enabled===true&&db?.app?.options?.projectId==='demo-atasst-draft-010','ADMIN_MODE1_DEMO_ONLY');
 const ref=(...p)=>sdk.doc(db,...p),value=s=>{check(!s.metadata.fromCache&&!s.metadata.hasPendingWrites,'ADMIN_MODE1_SERVER_REQUIRED');return s.exists()?s.data():null;};
 const same=(a,b)=>a.uid===b.uid&&a.personId===b.personId&&a.generation===b.generation;
 const dayRef=d=>ref('attendanceMeetingDays',d),obsRef=p=>ref('attendanceMeetings',p.meeting_id,'attendanceRevisions',p.revision_id,'modeObservations','mode1');
 const row=(v,p)=>{if(!v)return {counts:Array(6).fill(0),revision:0};check(v.source_sha256===p.source_sha256&&counts(v.counts)&&Number.isSafeInteger(v.revision)&&v.revision>0,'ADMIN_MODE1_EXISTING_INVALID');return {counts:[...v.counts],revision:v.revision};};
 async function load(){
  const a=await account.current(),day=today();check(date(day),'ADMIN_MODE1_DATE');
  const p=value(await sdk.getDocFromServer(dayRef(day)));check(p?.date===day&&p.meeting_id==='meeting-'+day&&id(p.revision_id)&&sha(p.source_sha256),'ADMIN_MODE1_NO_OPEN_DAY');
  const observation=row(value(await sdk.getDocFromServer(obsRef(p))),p);
  check(same(a,await account.current())&&today()===day,'ADMIN_MODE1_SESSION_CHANGED');
  return {day,meetingId:p.meeting_id,revisionId:p.revision_id,sourceSha:p.source_sha256,...observation};
 }
 async function save(view,next,{confirmed=false,operationId}={}){
  check(confirmed===true&&counts(next)&&id(operationId),'ADMIN_MODE1_CONFIRMATION');
  const a=await account.current(),d=today();check(view.day===d&&view.meetingId==='meeting-'+d&&id(view.revisionId)&&sha(view.sourceSha)&&Number.isSafeInteger(view.revision)&&view.revision>=0,'ADMIN_MODE1_STALE');
  const p={meeting_id:view.meetingId,revision_id:view.revisionId,source_sha256:view.sourceSha},dst=obsRef(p);
  const revision=await sdk.runTransaction(db,async tx=>{
   const [ds,os]=await Promise.all([tx.get(dayRef(d)),tx.get(dst)]),day=value(ds),old=value(os);
   check(day?.meeting_id===p.meeting_id&&day.revision_id===p.revision_id&&day.source_sha256===p.source_sha256&&today()===d&&same(a,await account.current()),'ADMIN_MODE1_STALE');
   const prior=row(old,p);
   if(old?.operation_id===operationId){check(old.updated_by===a.uid&&prior.revision===view.revision+1&&JSON.stringify(prior.counts)===JSON.stringify(next),'ADMIN_MODE1_OPERATION_REUSED');return prior.revision;}
   check(prior.revision===view.revision,'ADMIN_MODE1_STALE');
   tx.set(dst,{counts:[...next],source_sha256:p.source_sha256,revision:prior.revision+1,operation_id:operationId,updated_by:a.uid,updated_at:sdk.serverTimestamp()});return prior.revision+1;
  });
  const result=await load();const saved=value(await sdk.getDocFromServer(dst));
  check(same(a,await account.current())&&result.revision===revision&&saved?.operation_id===operationId&&saved.updated_by===a.uid&&JSON.stringify(result.counts)===JSON.stringify(next),'ADMIN_MODE1_COMMIT_UNKNOWN');
  return {...result,confirmed:true};
 }
 return Object.freeze({load,save});
}
