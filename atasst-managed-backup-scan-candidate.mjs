// Managed archive scan contract. Synthetic adapter only. Never grants access,
// creates a lock, writes Firestore, or claims operational backup completeness.
import {inventoryRuleCollections,auditManagedRuleDependencies,classifyManagedPath} from './atasst-managed-backup-registry-candidate.mjs';
const check=(x,c)=>{if(!x)throw Error(c)},cmp=(a,b)=>a<b?-1:a>b?1:0;
const literal=/^[A-Za-z0-9_-]+$/;
const pathOK=p=>typeof p==='string'&&p.split('/').length%2===0&&p.split('/').every(x=>x&&x!=='.'&&x!=='..'&&!/[\x00-\x1f\x7f]/.test(x));
export function planManagedBackupScan(rules){
 const audit=inventoryRuleCollections(rules),dependencies=auditManagedRuleDependencies(rules,audit);
 check(!audit.unresolvedPatterns.length,'MANAGED_UNRESOLVED_RULE_PATTERN');
 const roots=[...new Set([...audit.roots,...dependencies.dependencyOnlyRoots])].sort(cmp),queries=new Map();
 function add(kind,target){const key=kind+':'+target;queries.set(key,{key,kind,target});}
 for(const r of roots){check(literal.test(r),'MANAGED_ROOT');add('collection',r);}
 // List known static nested collections even if the parent document is absent.
 // Group queries cover variable-parent descendants, including orphan paths.
 for(const e of audit.entries){
  const p=e.documentPattern.split('/');if(p.length===2)continue;
  const parent=p.slice(0,-2),collection=p.at(-2);
  check(literal.test(collection),'MANAGED_COLLECTION_ID');
  if(parent.includes('*'))add('collectionGroup',collection);
  else add('collection',[...parent,collection].join('/'));
 }
 return {schema:'atasst-managed-scan-plan-v1',audit,roots,dependencyOnlyRoots:dependencies.dependencyOnlyRoots,
  queries:[...queries.values()].sort((a,b)=>cmp(a.key,b.key)),operationalReadAllowed:false,completeRegistryVerified:false};
}
function queryMatches(q,path){
 const p=path.split('/');return q.kind==='collection'?p.slice(0,-1).join('/')===q.target:p.at(-2)===q.target;
}
function managed(plan,path){
 if(classifyManagedPath(path,plan.audit)==='MANAGED_CANDIDATE')return true;
 const p=path.split('/');return p.length===2&&plan.dependencyOnlyRoots.includes(p[0]);
}
// Adapter contract: getPage({query,pageToken,limit}) returns authoritative
// synthetic typed rows and nextPageToken. Real REST/SDK access, raw integer
// preservation, verified maintenance fence and server readTime are separate
// gates. No cached or partial page may produce a successful result.
export async function scanManagedBackupLab({rules,projectId,getPage,stillCurrent=()=>true,pageSize=100,maxDocs=10000,maxPages=2000,maxBytes=50*1024*1024}={}){
 check(/^demo-atasst-[a-z0-9-]+$/.test(projectId??'')&&typeof getPage==='function','MANAGED_SCAN_DEMO_ONLY');
 check(Number.isSafeInteger(pageSize)&&pageSize>=1&&pageSize<=500&&Number.isSafeInteger(maxDocs)&&maxDocs>=1&&maxDocs<=10000&&Number.isSafeInteger(maxPages)&&maxPages>=1&&maxPages<=2000&&Number.isSafeInteger(maxBytes)&&maxBytes>=1&&maxBytes<=50*1024*1024,'MANAGED_SCAN_LIMITS');
 const plan=planManagedBackupScan(rules),rows=new Map(),coverage=[],enc=new TextEncoder();let pages=0,bytes=0;
 for(const query of plan.queries){
  let token=null,count=0;const seenTokens=new Set(),seenPaths=new Set();
  do{
   check(stillCurrent()&&++pages<=maxPages,'MANAGED_SCAN_INTERRUPTED_OR_PAGE_LIMIT');
   const page=await getPage({query:{...query},pageToken:token,limit:pageSize});
   check(stillCurrent(),'MANAGED_SCAN_SESSION_CHANGED');
   check(page?.authoritative===true&&Array.isArray(page.rows)&&page.rows.length<=pageSize&&
    (page.nextPageToken===null||typeof page.nextPageToken==='string'&&page.nextPageToken.length>0&&page.nextPageToken.length<=8192),'MANAGED_SCAN_PAGE');
   for(const row of page.rows){
    check(row&&Object.keys(row).length===2&&pathOK(row.path)&&queryMatches(query,row.path)&&row.value?.[0]==='map','MANAGED_SCAN_ROW');
    check(managed(plan,row.path),'MANAGED_SCAN_UNKNOWN_PATH');
    check(!seenPaths.has(row.path),'MANAGED_SCAN_DUPLICATE_PAGE_ROW');seenPaths.add(row.path);count++;
    const canonical=JSON.stringify(row.value),old=rows.get(row.path);
    if(old!==undefined){check(old===canonical,'MANAGED_SCAN_OVERLAP_DRIFT');continue;}
    bytes+=enc.encode(row.path).length+enc.encode(canonical).length;
    check(rows.size<maxDocs&&bytes<=maxBytes,'MANAGED_SCAN_CAPACITY');rows.set(row.path,canonical);
   }
   token=page.nextPageToken;
   if(token!==null){check(!seenTokens.has(token),'MANAGED_SCAN_REPEATED_CURSOR');seenTokens.add(token);}
  }while(token!==null);
  coverage.push({query:query.key,count,completed:true});
 }
 check(stillCurrent(),'MANAGED_SCAN_SESSION_CHANGED');
 return {schema:'atasst-managed-scan-lab-v1',projectId,documents:[...rows].sort(([a],[b])=>cmp(a,b)).map(([path,value])=>({path,value:JSON.parse(value)})),coverage,pages,
  dependencyOnlyRoots:plan.dependencyOnlyRoots,managedQueriesComplete:true,liveCompletenessVerified:false,backupAllowed:false,restoreAllowed:false};
}
