// Isolated exact-path read grants. Never grant recursive collection-group
// access: identical collection names may occur outside the managed schema.
// Group-query authorization and orphan enumeration remain separate gates.
import {adminMode3Rules} from './admin-mode3-rules.mjs';
import {managedBackupFenceRules} from './managed-backup-fence-rules.mjs';
import {inventoryRuleCollections,auditManagedRuleDependencies} from '../../atasst-managed-backup-registry-candidate.mjs';
const literal=/^[A-Za-z0-9_-]+$/;
export function managedBackupReadPlan(){
 const base=adminMode3Rules(),audit=inventoryRuleCollections(base),dep=auditManagedRuleDependencies(base,audit);
 if(audit.unresolvedPatterns.length)throw Error('BACKUP_READ_UNKNOWN_PATTERN');
 const paths=[...new Set([...audit.entries.map(e=>e.documentPattern),...dep.dependencyOnlyRoots.map(r=>r+'/*')])].sort();
 if(paths.some(p=>{const s=p.split('/');return s.length%2!==0||s.some((x,i)=>!literal.test(x)&&!(i%2===1&&x==='*'));}))throw Error('BACKUP_READ_PATTERN');
 return paths.map(path=>({path,list:path.endsWith('/*')}));
}
export function managedBackupReadRules(){
 const s=managedBackupFenceRules(),anchor='  function mfAuthority(){';
 if(s.split(anchor).length!==2)throw Error('BACKUP_READ_ANCHOR');
 const grants=managedBackupReadPlan().map(({path,list})=>{
  const match=path.split('/').map((p,i)=>p==='*'?'{bk'+i+'}':p).join('/');
  return '  match /'+match+' {allow get: if bkReadOwner();'+(list?'allow list: if bkReadOwner() && request.query.limit<=100;':'')+'}';
 }).join('\n');
 return s.replace(anchor,()=>`
  function bkReadOwner(){
   let f=get(mfFencePath()).data;
   return ppMaster() && f.schema=='atasst-maintenance-fence-v1' && f.phase=='BACKUP' &&
    f.actorUid==request.auth.uid && f.version is int && f.version>0 && safeId(f.jobId);
  }
 `+grants+'\n'+anchor);
}
