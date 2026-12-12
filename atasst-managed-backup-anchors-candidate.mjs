// Resolve intentionally documentless containers and optional mode aggregates from existing
// immutable business authority, not synthetic parent documents or new DB.
import {planManagedBackupTree,expandManagedTreeStep,auditManagedTreeBaseline} from './atasst-managed-backup-tree-candidate.mjs';
const check=(v,c)=>{if(!v)throw Error(c)},cmp=(a,b)=>a<b?-1:a>b?1:0;
const jobPattern='phonePreparationPlans/*',dayPattern='phonePreparationDayReviews/*';
const modePattern='attendanceMeetings/*/attendanceRevisions/*/modeObservations/*',revisionPattern='attendanceMeetings/*/attendanceRevisions/*';
const specs=Object.freeze([
 {parentPattern:jobPattern,anchorPattern:'phonePreparationAuthority/current',key:'job'},
 {parentPattern:dayPattern,anchorPattern:'phonePreparationDays/*',key:'documentId'},
 {parentPattern:modePattern,anchorPattern:revisionPattern,key:'fixedModes'}
]);
export function planAnchoredBackupTree(readPlan){
 const tree=planManagedBackupTree(readPlan),covered=specs.filter(s=>tree.requiredParentPatterns.includes(s.parentPattern)&&tree.patterns.includes(s.anchorPattern));
 const unresolved=tree.unenumerableParentPatterns.filter(p=>!covered.some(s=>s.parentPattern===p));
 // The syntactic gaps have a known anchor route; correctness of existing
 // documents and closure of all future writes remain independent gates.
 return {...tree,schema:'atasst-anchored-backup-tree-plan-v1',anchorSpecs:covered,unresolvedParentPatterns:unresolved,
  physicalParentPatterns:tree.requiredParentPatterns.filter(p=>!covered.some(s=>s.parentPattern===p)),
  structuralRouteAvailable:unresolved.length===0,allWriterClosureVerified:false,liveBaselineVerified:false,backupAllowed:false};
}
const field=(row,key)=>row?.value?.[0]==='map'?row.value[1].find(x=>x[0]===key)?.[1]:undefined;
const safeId=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(s);
function routeParents(plan,rows){
 check(plan?.schema==='atasst-anchored-backup-tree-plan-v1'&&Array.isArray(rows)&&rows.every(r=>typeof r?.path==='string'&&r.value?.[0]==='map'),'BACKUP_ANCHOR_ROWS');
 check(new Set(rows.map(r=>r.path)).size===rows.length,'BACKUP_ANCHOR_DUPLICATE');
 const route=new Set(),authority=rows.find(r=>r.path==='phonePreparationAuthority/current');
 if(authority&&plan.anchorSpecs.some(s=>s.parentPattern===jobPattern)){
  const j=field(authority,'job');check(j?.[0]==='string'&&safeId(j[1]),'BACKUP_ANCHOR_JOB_INVALID');
  route.add('phonePreparationPlans/'+j[1]);
 }
 if(plan.anchorSpecs.some(s=>s.parentPattern===dayPattern))for(const row of rows){
  const m=/^phonePreparationDays\/([^/]+)$/.exec(row.path);if(!m)continue;
  check(/^\d{4}-\d{2}-\d{2}$/.test(m[1]),'BACKUP_ANCHOR_DAY_INVALID');
  route.add('phonePreparationDayReviews/'+m[1]);
 }
 if(plan.anchorSpecs.some(s=>s.parentPattern===modePattern))for(const row of rows){
  const m=/^attendanceMeetings\/([^/]+)\/attendanceRevisions\/([^/]+)$/.exec(row.path);
  if(!m)continue;
  // Enumerate the closed mode namespace, not only selected/collected modes.
  // A missing aggregate is not a zero count and must never become a row.
  for(const mode of ['mode1','mode2','mode3'])route.add(row.path+'/modeObservations/'+mode);
 }
 return route;
}
export function expandAnchoredBackupStep(plan,step,rows){
 const routes=routeParents(plan,rows);
 // Synthetic paths exist only as query bindings. Never exported as rows.
 return expandManagedTreeStep(step,[...new Set([...rows.map(r=>r.path),...routes])]);
}
export function auditAnchoredBackupBaseline(plan,rows){
 const routes=routeParents(plan,rows),paths=rows.map(r=>r.path),existing=new Set(paths);
 const base=auditManagedTreeBaseline({...plan,schema:'atasst-exact-backup-tree-plan-v1'},paths);
 const missing=new Set(),unbound=new Set();
 // A physical aggregate or descendant with a non-contract mode ID cannot
 // be discovered via the three fixed routes; report it as a blocking gap.
 for(const row of rows){const m=/^attendanceMeetings\/[^/]+\/attendanceRevisions\/[^/]+\/modeObservations\/([^/]+)(?:\/|$)/.exec(row.path);if(m&&!['mode1','mode2','mode3'].includes(m[1]))unbound.add(row.path.split('/').slice(0,6).join('/'));}
 for(const row of rows)for(const step of plan.steps){
  const p=step.pattern.split('/'),actual=row.path.split('/');
  if(p.length!==actual.length||!p.every((x,i)=>x==='*'||x===actual[i]))continue;
  for(const parent of step.variableParents){
   const target=actual.slice(0,parent.split('/').length).join('/');
   if(plan.anchorSpecs.some(s=>s.parentPattern===parent)){
    if(!routes.has(target))unbound.add(target);
   }else if(!existing.has(target))missing.add(target);
  }
 }
 return {schema:'atasst-anchored-backup-baseline-audit-v1',managedCount:base.managedCount,
  unregisteredCount:base.unregisteredCount,missingPhysicalParentCount:missing.size,missingAnchorCount:unbound.size,
  anchorRouteCount:routes.size,inputClosurePass:plan.structuralRouteAvailable&&base.unregisteredCount===0&&missing.size===0&&unbound.size===0,
  liveCompletenessVerified:false,allWriterClosureVerified:false,backupAllowed:false,restoreAllowed:false};
}
