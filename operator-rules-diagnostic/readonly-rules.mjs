// Fixed-project, read-only Rules inspection. No Firebase ID token, persistence,
 // deployment API, database enumeration, or token logging. The browser UI is
 // disabled until a dedicated HTTPS origin and OAuth client are approved.
export const PROJECT='atasst-auth-test-2026';
export const SCOPE='https://www.googleapis.com/auth/firebase.readonly';
const ROOT='https://firebaserules.googleapis.com/v1/projects/'+PROJECT;
const RELEASE='projects/'+PROJECT+'/releases/cloud.firestore';
const enc=new TextEncoder(),check=(v,c)=>{if(!v)throw Error(c)};
export function validateReadOnlyGrant(response){
 check(response&&!response.error&&typeof response.access_token==='string'&&response.access_token.length>0&&response.access_token.length<=8192&&!/\s/.test(response.access_token),'RULES_AUTH_REQUIRED');
 const scopes=new Set(String(response.scope??'').split(/\s+/).filter(Boolean));
 check(scopes.size===1&&scopes.has(SCOPE),'RULES_SCOPE_NOT_EXACT');
 const seconds=Number(response.expires_in);check(Number.isFinite(seconds)&&seconds>0&&seconds<=86400&&String(response.token_type).toLowerCase()==='bearer','RULES_AUTH_INVALID');
 return {token:response.access_token,expiresAt:Date.now()+Math.min(seconds*1000,120000)};
}
export async function sha256(text){check(typeof text==='string','RULES_TEXT_REQUIRED');return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(text))),x=>x.toString(16).padStart(2,'0')).join('');}
export async function inspectPublishedRules({grant,fetcher=globalThis.fetch,stillCurrent=()=>true,signal}={}){
 const guard=()=>check(stillCurrent()&&!signal?.aborted&&typeof grant?.token==='string'&&Date.now()<grant.expiresAt,'RULES_SESSION_ENDED');
 async function read(url){
  guard();let r;try{r=await fetcher(url,{method:'GET',headers:{Authorization:'Bearer '+grant.token,Accept:'application/json'},credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal});}catch{throw Error('RULES_NETWORK_OR_CANCELLED');}
  guard();check(r.status===200,'RULES_HTTP_'+(Number.isInteger(r.status)?r.status:'UNKNOWN'));
  const text=await r.text();guard();check(enc.encode(text).length<=2*1024*1024,'RULES_RESPONSE_LIMIT');try{return JSON.parse(text);}catch{throw Error('RULES_RESPONSE_INVALID');}
 }
 function release(x){
  check(x?.name===RELEASE&&typeof x.rulesetName==='string'&&new RegExp('^projects/'+PROJECT+'/rulesets/[A-Za-z0-9_-]{1,160}$').test(x.rulesetName)&&typeof x.updateTime==='string'&&Number.isFinite(Date.parse(x.updateTime)),'RULES_RELEASE_BINDING');
  return x;
 }
 const before=release(await read(ROOT+'/releases/cloud.firestore'));
 const rule=await read('https://firebaserules.googleapis.com/v1/'+before.rulesetName);
 check(rule?.name===before.rulesetName&&Array.isArray(rule.source?.files)&&rule.source.files.length>=1&&rule.source.files.length<=16,'RULES_SOURCE_BINDING');
 const seen=new Set(),files=[];
 for(const f of rule.source.files){
  check(typeof f.name==='string'&&/^[A-Za-z0-9_.-]{1,160}$/.test(f.name)&&!seen.has(f.name)&&typeof f.content==='string'&&enc.encode(f.content).length<=512*1024,'RULES_FILE_INVALID');seen.add(f.name);
  files.push({name:f.name,content:f.content,sha256:await sha256(f.content)});guard();
 }
 files.sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0);
 const after=release(await read(ROOT+'/releases/cloud.firestore'));
 check(before.rulesetName===after.rulesetName&&before.updateTime===after.updateTime,'RULES_RELEASE_CHANGED');
 return {schema:'atasst-published-rules-readonly-v1',project:PROJECT,release:RELEASE,ruleset:before.rulesetName,updateTime:before.updateTime,checkedAt:new Date().toISOString(),files,manifestSha:await sha256(JSON.stringify(files.map(({name,sha256})=>({name,sha256})))),writes:0,semanticSafetyVerified:false};
}
export async function compareSingleRules(snapshot,localText){
 check(snapshot?.schema==='atasst-published-rules-readonly-v1'&&snapshot.project===PROJECT&&snapshot.files?.length===1,'RULES_MULTIFILE_REVIEW');
 check(typeof localText==='string'&&enc.encode(localText).length<=512*1024,'RULES_COMPARE_LIMIT');
 const remote=snapshot.files[0],localSha=await sha256(localText);
 // Exact byte equality; line ending differences count. Not a semantic diff.
 const a=remote.content.split('\n'),b=localText.split('\n');let first=null;
 for(let i=0;i<Math.max(a.length,b.length);i++)if(a[i]!==b[i]){first=i+1;break;}
 return {sameBytes:remote.sha256===localSha,publishedSha:remote.sha256,localSha,firstDifferentLine:first,publishedLines:a.length,localLines:b.length,semanticSafetyVerified:false,writes:0};
}
