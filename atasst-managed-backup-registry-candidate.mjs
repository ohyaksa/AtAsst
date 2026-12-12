// Read-only release inventory audit. An enumerated Rules path is a schema
// candidate, not proof of existence, production coverage, or restore authority.
// The registry is generated from the composed candidate, never from user data.
const check=(x,c)=>{if(!x)throw Error(c)};
const cmp=(a,b)=>a<b?-1:a>b?1:0;
const buckets=Object.freeze(['manifests','chunks','inventories','originals','sourceSegments','publicTalkTopics','externalSpeakers','publicTalkAssignments','publicTalkHistory']);
const literal=/^[A-Za-z0-9_-]+$/;
const variable=/^\{[A-Za-z_][A-Za-z0-9_]*\}$/;
export function inventoryRuleCollections(source){
 check(typeof source==='string'&&source.length>0,'REGISTRY_RULES_REQUIRED');
 // Recognize match headers before braces; ignore comments and quoted
 // literals, including braces inside timestamp/regex/map-key strings.
 const token=/\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\bmatch\s+(\/(?:\{[A-Za-z_][A-Za-z0-9_]*(?:=\*\*)?\}|[A-Za-z0-9_-]+)(?:\/(?:\{[A-Za-z_][A-Za-z0-9_]*(?:=\*\*)?\}|[A-Za-z0-9_-]+))*)\s*\{|\b(allow)\b|[{}]/g;
 const stack=[],patterns=new Map(),unknown=new Set();let scopes=0;
 function add(path,verbs){
  const parts=path.split('/').filter(Boolean);
  if(parts.some(x=>x.endsWith('=**}'))){unknown.add(path);return;}
  if(parts.length%2!==0||!parts.length){unknown.add(path);return;}
  let combinations=[[]];
  for(let i=0;i<parts.length;i++){
   const p=parts[i];
   if(i%2===1){if(!literal.test(p)&&!variable.test(p)){unknown.add(path);return;}combinations=combinations.map(a=>[...a,variable.test(p)?'*':p]);}
   else if(literal.test(p))combinations=combinations.map(a=>[...a,p]);
   else if(i===2&&parts[0]==='excelReferenceLab'&&parts[1]==='current'&&p==='{bucket}')combinations=combinations.flatMap(a=>buckets.map(k=>[...a,k]));
   else{unknown.add(path);return;}
  }
  for(const arr of combinations){
   const pattern=arr.join('/'),entry=patterns.get(pattern)??{documentPattern:pattern,collectionId:arr.at(-2),collectionGroupRequired:arr.length>2&&arr.slice(0,-2).includes('*'),verbs:new Set()};
   verbs.forEach(v=>entry.verbs.add(v));patterns.set(pattern,entry);
  }
 }
 for(const m of source.matchAll(token)){
  const t=m[0];if(m[1]){
   const part=m[1],parent=[...stack].reverse().find(x=>x.match);
   if(/^\/databases\/\{(?:database|db)\}\/documents$/.test(part)){scopes++;stack.push({match:true,path:''});}
   else{check(parent,'REGISTRY_MATCH_OUTSIDE_DATABASE');stack.push({match:true,path:parent.path+part});}
  }else if(t==='{')stack.push({match:false});
  else if(t==='}'){check(stack.length>0,'REGISTRY_BRACES');stack.pop();}
  else if(m[2]){
   const parent=stack.at(-1);
   if(!parent?.match)continue;
   const tail=source.slice(m.index);
   const a=/^allow\s+([a-z,\s]+):\s*if\s+([^;]+);/.exec(tail);
   check(a,'REGISTRY_ALLOW_SYNTAX');
   if(a[2].trim()==='false')continue;
   add(parent.path,a[1].split(',').map(v=>v.trim()));
  }
 }
 check(stack.length===0&&scopes===2,'REGISTRY_SCOPE_COUNT');
 const entries=[...patterns.values()].map(x=>({...x,verbs:[...x.verbs].sort(cmp)})).sort((a,b)=>cmp(a.documentPattern,b.documentPattern));
 const roots=[...new Set(entries.map(x=>x.documentPattern.split('/')[0]))].sort(cmp);
 const collectionGroups=[...new Set(entries.filter(x=>x.collectionGroupRequired).map(x=>x.collectionId))].sort(cmp);
 return {schema:'atasst-managed-rules-inventory-audit-v1',roots,collectionGroups,entries,unresolvedPatterns:[...unknown].sort(cmp),rulesScopeCount:scopes,liveCompletenessVerified:false,backupAllowed:false,restoreAllowed:false};
}
// Rule dependencies can be referenced by get/exists without any matching
// client-visible grant. Report these separately; a match inventory alone
// is not a complete backup registry. This conservative lexical pass detects
// static root names only, not the entire runtime database or dynamic paths.
export function auditManagedRuleDependencies(source,audit=inventoryRuleCollections(source)){
 const roots=new Set(audit.roots),refs=new Set();
 const clean=source.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g,'');
 for(const m of clean.matchAll(/\/databases\/\$\((?:database|db)\)\/documents\/([A-Za-z0-9_-]+)(?=\/|\s|[);])/g))refs.add(m[1]);
 const referencedRoots=[...refs].sort(cmp);
 const dependencyOnlyRoots=referencedRoots.filter(x=>!roots.has(x));
 return {schema:'atasst-managed-rule-dependency-audit-v1',referencedRoots,dependencyOnlyRoots,
  matchedRootCount:roots.size,unresolvedPatterns:[...audit.unresolvedPatterns],
  completeRegistryVerified:false,backupAllowed:false,restoreAllowed:false};
}
export function classifyManagedPath(path,audit){
 check(typeof path==='string'&&Array.isArray(audit?.entries),'REGISTRY_PATH_INPUT');
 const parts=path.split('/');
 if(parts.length%2!==0||parts.some(x=>!x||x==='.'||x==='..'))return 'INVALID';
 return audit.entries.some(e=>{const p=e.documentPattern.split('/');return p.length===parts.length&&p.every((s,i)=>s==='*'||s===parts[i]);})?'MANAGED_CANDIDATE':'UNREGISTERED';
}
