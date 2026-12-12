// Isolated successor composition; no new data-reading grants.
import {adminMode3Rules} from './admin-mode3-rules.mjs';
export function managedBackupFenceRules(){
 let s=adminMode3Rules(),wrapped=0,normal=0,scopes=0;
 const writeGrants=x=>[...x.matchAll(/\ballow\s+([a-z,\s]+):\s*if\s+([^;]+);/g)].filter(m=>m[2].trim()!=='false'&&m[1].split(',').some(v=>['write','create','update','delete'].includes(v.trim())));
 const original=writeGrants(s);
 s=s.replace(/\ballow\s+([a-z,\s]+):\s*if\s+([^;]+);/g,(all,verbs,cond)=>{
  const v=verbs.split(',').map(x=>x.trim());
  if(!v.some(x=>['write','create','update','delete'].includes(x))||cond.trim()==='false')return all;
  if(v.some(x=>['read','get','list'].includes(x)))throw Error('BACKUP_MIXED_GRANT');
  if(/^mfNormalWrite\(\)\s*&&/.test(cond.trim())){normal++;return all;}
  wrapped++;return 'allow '+verbs+': if bfNoBackupWrite() && ('+cond+');';
 });
 // Compare actual write grants, not a threshold inherited from the
 // original maintenance wrapper (which counts reads as well).
 const guarded=writeGrants(s);
 if(!normal||!wrapped||original.length!==normal+wrapped||guarded.length!==original.length||
  guarded.some((m,i)=>m[1]!==original[i][1]||
   m[2]!==(/^mfNormalWrite\(\)\s*&&/.test(original[i][2].trim())?original[i][2]:'bfNoBackupWrite() && ('+original[i][2]+')')))throw Error('BACKUP_FENCE_GRANT_COVERAGE');
 console.log('BACKUP_FENCE_WRITE_GRANTS '+JSON.stringify({total:original.length,existing:normal,additional:wrapped}));
 s=s.replace(/match \/databases\/\{(database|db)\}\/documents\s*\{/g,(m,v)=>{
  scopes++;return m+
  '\n function bfPath(){return /databases/$('+v+')/documents/maintenanceFence/current;}\n'+
  " function bfNoBackupWrite(){return (!exists(bfPath()) || get(bfPath()).data.phase!='BACKUP') && (!existsAfter(bfPath()) || getAfter(bfPath()).data.phase!='BACKUP');}\n";
 });
 if(scopes!==2)throw Error('BACKUP_SCOPE_COUNT');
 const anchor='  function mfAuthority(){';
 if(s.split(anchor).length!==2)throw Error('BACKUP_FENCE_ANCHOR');
 return s.replace(anchor,()=>`
  function bfNeutral(f){return f.schema=='atasst-maintenance-fence-v1' && f.phase=='IDLE' && f.jobId==null && f.actorUid==null && f.version is int && f.version>=0;}
  function bfAcquire(f){return ppMaster() && mfFenceShape(f) && f.phase=='BACKUP' && safeId(f.jobId) && f.actorUid==request.auth.uid && idle(get(ppGate()).data) && get(ppCursor()).data.ready==true;}
  function bfRelease(old,n){return ppMaster() && old.schema=='atasst-maintenance-fence-v1' && old.phase=='BACKUP' && old.actorUid==request.auth.uid && mfFenceShape(n) && bfNeutral(n) && n.version==old.version+1;}
  match /maintenanceFence/current{
   allow create: if bfAcquire(request.resource.data) && request.resource.data.version==1;
   allow update: if (bfNeutral(resource.data) && bfAcquire(request.resource.data) && request.resource.data.version==resource.data.version+1) || bfRelease(resource.data,request.resource.data);
   allow delete: if false;
  }
 `+anchor);
}
