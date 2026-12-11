// Browser-side reservation only. No backup-data or recovery authority.
const check=(x,c)=>{if(!x)throw Error(c)},id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,90}$/.test(x);
const rev=x=>Number.isSafeInteger(x)&&x>=0;
const neutral=f=>f===null||f?.schema==='atasst-maintenance-fence-v1'&&f.phase==='IDLE'&&f.actorUid===null&&f.jobId===null&&rev(f.version);
export function createManagedBackupFenceCandidate({db,sdk,session,canStart=()=>true,enabled=false}={}){
 check(enabled===true&&db?.app?.options?.projectId==='demo-atasst-draft-010','BACKUP_FENCE_DEMO_ONLY');
 const f=sdk.doc(db,'maintenanceFence','current'),guard=g=>check(g?.uid&&g.same(),'BACKUP_FENCE_SESSION');
 const data=s=>s.exists()?s.data():null;
 async function status(){
  const g=session();guard(g);const snap=await sdk.getDocFromServer(f);guard(g);
  check(!snap.metadata.fromCache&&!snap.metadata.hasPendingWrites,'BACKUP_FENCE_SERVER_REQUIRED');
  const x=data(snap);if(neutral(x))return {phase:'IDLE',version:x?.version??0,owned:false};
  check(x?.schema==='atasst-maintenance-fence-v1'&&rev(x.version)&&id(x.jobId)&&id(x.actorUid)&&['BACKUP','REVIEWED','APPLYING','VERIFYING'].includes(x.phase),'BACKUP_FENCE_INVALID');
  return {phase:x.phase,version:x.version,jobId:x.jobId,owned:x.actorUid===g.uid};
 }
 async function acquire(jobId,{confirmed=false}={}){
  const g=session();guard(g);check(confirmed===true&&id(jobId)&&canStart(),'BACKUP_FENCE_CONFIRMATION_OR_BUSY');
  await sdk.runTransaction(db,async tx=>{
   guard(g);check(canStart(),'BACKUP_FENCE_BUSY');const old=data(await tx.get(f));
   check(neutral(old),'BACKUP_FENCE_NOT_IDLE');guard(g);
   tx.set(f,{schema:'atasst-maintenance-fence-v1',phase:'BACKUP',version:(old?.version??0)+1,jobId,actorUid:g.uid,updatedAt:sdk.serverTimestamp()});
  });
  guard(g);const x=await status();check(x.phase==='BACKUP'&&x.owned&&x.jobId===jobId,'BACKUP_FENCE_ACQUIRE_UNKNOWN');return x;
 }
 async function release({jobId,version,confirmed=false}={}){
  const g=session();guard(g);check(confirmed===true&&id(jobId)&&rev(version),'BACKUP_FENCE_RELEASE_CONFIRMATION');
  await sdk.runTransaction(db,async tx=>{
   guard(g);const old=data(await tx.get(f));check(old?.phase==='BACKUP'&&old.actorUid===g.uid&&old.jobId===jobId&&old.version===version,'BACKUP_FENCE_STALE_OR_FOREIGN');guard(g);
   tx.set(f,{schema:'atasst-maintenance-fence-v1',phase:'IDLE',version:old.version+1,jobId:null,actorUid:null,updatedAt:sdk.serverTimestamp()});
  });
  guard(g);const x=await status();check(x.phase==='IDLE'&&x.version===version+1,'BACKUP_FENCE_RELEASE_UNKNOWN');return x;
 }
 return Object.freeze({status,acquire,release});
}
