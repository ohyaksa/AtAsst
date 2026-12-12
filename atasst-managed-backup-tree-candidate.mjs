// Exact-path traversal alternative to denied showMissing and global group
// queries. Pure plan + synthetic baseline audit. No database access or grant.
// Fixed ancestors need not exist: their child collection path is known.
// Variable ancestors must be enumerable and preserved by all writers.
const cmp=(a,b)=>a<b?-1:a>b?1:0,check=(x,c)=>{if(!x)throw Error(c)};
const literal=/^[A-Za-z0-9_-]+$/;
const validPattern=p=>typeof p==='string'&&p.split('/').length%2===0&&p.split('/').every((s,i)=>literal.test(s)||(i%2===1&&s==='*'));
const validPath=p=>typeof p==='string'&&p.split('/').length%2===0&&p.split('/').every(s=>s&&s!=='.'&&s!=='..'&&s!=='*'&&!/[\x00-\x1f\x7f]/.test(s));
const matches=(pattern,path)=>{const a=pattern.split('/'),b=path.split('/');return a.length===b.length&&a.every((s,i)=>s==='*'||s===b[i]);};
export function planManagedBackupTree(readPlan){
 check(Array.isArray(readPlan)&&readPlan.length>0&&readPlan.every(e=>validPattern(e.path)&&e.list===e.path.endsWith('/*')),'BACKUP_TREE_PLAN');
 const patterns=[...new Set(readPlan.map(e=>e.path))].sort(cmp);
 const variableParents=new Set(),gaps=new Set(),steps=[];
 for(const pattern of patterns){
  const p=pattern.split('/'),ancestors=[];
  for(let n=2;n<p.length;n+=2){
   if(p[n-1]!=='*')continue;
   const parent=p.slice(0,n).join('/');
   variableParents.add(parent);ancestors.push(parent);
   if(!patterns.includes(parent))gaps.add(parent);
  }
  steps.push({pattern,kind:p.at(-1)==='*'?'list':'get',variableParents:ancestors});
 }
 return {schema:'atasst-exact-backup-tree-plan-v1',patterns,steps,
  requiredParentPatterns:[...variableParents].sort(cmp),unenumerableParentPatterns:[...gaps].sort(cmp),
  staticCoverageVerified:gaps.size===0,allWriterClosureVerified:false,
  liveBaselineVerified:false,operationalReadAllowed:false,backupAllowed:false};
}
// Accept a synthetic path inventory, not an attestation that a live inventory
// is complete. No paths or values returned to report; counts only.
export function auditManagedTreeBaseline(plan,paths){
 check(plan?.schema==='atasst-exact-backup-tree-plan-v1'&&Array.isArray(paths)&&paths.every(validPath),'BACKUP_TREE_BASELINE');
 check(new Set(paths).size===paths.length,'BACKUP_TREE_DUPLICATE_PATH');
 const existing=new Set(paths),missing=new Set(),unregistered=new Set();let managedCount=0;
 for(const path of paths){
  const matching=plan.steps.filter(e=>matches(e.pattern,path));
  if(!matching.length){unregistered.add(path);continue;}
  managedCount++;
  for(const e of matching)for(const ancestor of e.variableParents){
   const actual=path.split('/').slice(0,ancestor.split('/').length).join('/');
   if(!existing.has(actual))missing.add(actual);
  }
 }
 return {schema:'atasst-exact-backup-tree-baseline-audit-v1',managedCount,
  unregisteredCount:unregistered.size,missingVariableParentCount:missing.size,
  inputClosurePass:plan.staticCoverageVerified&&missing.size===0&&unregistered.size===0,
  liveCompletenessVerified:false,backupAllowed:false,restoreAllowed:false};
}
// Expand an exact query only from previously observed variable parents.
// Each variable prefix must be present. Fixed ancestors may be absent.
export function expandManagedTreeStep(step,observed){
 check(step&&validPattern(step.pattern)&&Array.isArray(step.variableParents)&&Array.isArray(observed)&&observed.every(validPath),'BACKUP_TREE_EXPAND');
 const parts=step.pattern.split('/'),last=step.variableParents.at(-1);
 const bindings=last?observed.filter(p=>matches(last,p)):[null],out=new Set();
 for(const path of bindings){
  const prefix=path?path.split('/'):[],bound=parts.map((s,i)=>s==='*'&&i<prefix.length?prefix[i]:s);
  const target=step.kind==='list'?bound.slice(0,-1).join('/'):bound.join('/');
  check(!target.includes('*'),'BACKUP_TREE_UNBOUND_PARENT');out.add(target);
 }
 return [...out].sort(cmp).map(target=>({kind:step.kind,target}));
}
