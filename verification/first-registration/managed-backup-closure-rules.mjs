// Isolated closure candidate. No new grants; add explicit participant-parent
// existence to every known projection writer. Other parent relations still
// require semantic verification, including trusted/admin writers.
import {managedBackupReadRules,managedBackupReadPlan} from './managed-backup-read-rules.mjs';
import {inventoryRuleCollections} from '../../atasst-managed-backup-registry-candidate.mjs';
import {planAnchoredBackupTree} from '../../atasst-managed-backup-anchors-candidate.mjs';
const once=(s,a,b)=>{if(s.split(a).length!==2)throw Error('BACKUP_CLOSURE_ANCHOR '+a);return s.replace(a,()=>b);};
export function managedBackupClosureRules(){
 let s=managedBackupReadRules();
 const guards=[
 ["ppRow('projection',m,p)","existsAfter(/databases/$(database)/documents/attendanceParticipants/$(p))"],
 ["raTargetWrite(raProj(p,m))","existsAfter(/databases/$(database)/documents/attendanceParticipants/$(p))"],
 ["projectionUpdate(p,m,resource.data,request.resource.data)","existsAfter(/databases/$(db)/documents/attendanceParticipants/$(p))"]
 ];
 for(const [expr,guard] of guards)s=once(s,expr,guard+' && '+expr);
 return s;
}
export function auditBackupParentPreservation(rules=managedBackupClosureRules()){
 const tree=planAnchoredBackupTree(managedBackupReadPlan()),audit=inventoryRuleCollections(rules);
 if(audit.unresolvedPatterns.length)throw Error('BACKUP_CLOSURE_UNKNOWN_GRANT');
 const overlaps=(a,b)=>{const x=a.split('/'),y=b.split('/');return x.length===y.length&&x.every((v,i)=>v==='*'||y[i]==='*'||v===y[i]);};
 const parents=tree.physicalParentPatterns.map(pattern=>{
  const matched=audit.entries.filter(e=>overlaps(pattern,e.documentPattern));
  return {pattern,matchedPatterns:matched.length,deleteGrant:matched.some(e=>e.verbs.includes('delete')||e.verbs.includes('write'))};
 });
 return {schema:'atasst-backup-parent-preservation-audit-v1',parents,
  clientParentDeletionBlocked:parents.every(p=>p.matchedPatterns>0&&!p.deleteGrant),
  allWriterClosureVerified:false,liveBaselineVerified:false,backupAllowed:false};
}
