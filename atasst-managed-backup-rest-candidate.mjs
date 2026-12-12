// Known-path REST reader. Loopback demo only; no production access.
// Raw Firestore JSON preserves integer width and timestamp nanoseconds.
import {planAnchoredBackupTree,expandAnchoredBackupStep,auditAnchoredBackupBaseline} from './atasst-managed-backup-anchors-candidate.mjs';
import {inspectTypedArchive} from './atasst-operational-archive-xlsx-candidate.mjs';
const check=(x,c)=>{if(!x)throw Error(c)},cmp=(a,b)=>a<b?-1:a>b?1:0,enc=new TextEncoder();
const sha=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(s))),x=>x.toString(16).padStart(2,'0')).join('');
const project='demo-atasst-draft-010',prefix='projects/'+project+'/databases/(default)/documents/',base='http://127.0.0.1:8080/v1/'+prefix;
const pathOK=p=>typeof p==='string'&&p.split('/').every(s=>s&&s!=='.'&&s!=='..'&&s!=='*'&&!/[\x00-\x1f\x7f]/.test(s));
function typedMap(fields,depth){check(fields&&typeof fields==='object'&&!Array.isArray(fields),'BACKUP_REST_MAP');return ['map',Object.keys(fields).sort(cmp).map(k=>[k,typed(fields[k],depth+1)])];}
function typed(v,depth){
 check(depth<=40&&v&&typeof v==='object'&&Object.keys(v).length===1,'BACKUP_REST_VALUE');
 const [k,x]=Object.entries(v)[0];
 switch(k){
 case 'nullValue':check(x===null||x==='NULL_VALUE','BACKUP_REST_NULL');return ['null'];
 case 'booleanValue':check(typeof x==='boolean','BACKUP_REST_BOOL');return ['bool',x];
 case 'stringValue':check(typeof x==='string','BACKUP_REST_STRING');return ['string',x];
 case 'integerValue':check(typeof x==='string'&&/^-?(0|[1-9]\d*)$/.test(x)&&BigInt(x)>=-(1n<<63n)&&BigInt(x)<(1n<<63n),'BACKUP_REST_INT');return ['int64',x];
 case 'doubleValue':check(typeof x==='number'||['NaN','Infinity','-Infinity'].includes(x),'BACKUP_REST_DOUBLE');return ['number',Object.is(x,-0)?'-0':String(x)];
 case 'timestampValue':{const m=typeof x==='string'&&/^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{1,9}))?Z$/.exec(x);check(m&&Number.isFinite(Date.parse(m[1]+'Z')),'BACKUP_REST_TIMESTAMP');return ['timestamp',String(Date.parse(m[1]+'Z')/1000),Number((m[2]??'').padEnd(9,'0'))];}
 case 'bytesValue':check(typeof x==='string','BACKUP_REST_BYTES');return ['bytes',x];
 case 'referenceValue':check(typeof x==='string'&&x.startsWith(prefix)&&pathOK(x.slice(prefix.length)),'BACKUP_REST_REFERENCE');return ['reference',x.slice(prefix.length)];
 case 'geoPointValue':return ['geopoint',x?.latitude??0,x?.longitude??0];
 case 'arrayValue':check(x&&typeof x==='object'&&Array.isArray(x.values??[]),'BACKUP_REST_ARRAY');return ['array',(x.values??[]).map(a=>typed(a,depth+1))];
 case 'mapValue':return typedMap(x?.fields??{},depth);
 default:throw Error('BACKUP_REST_UNSUPPORTED_TYPE');
 }
}
export function encodeBackupRestDocument(d){
 check(d&&typeof d.name==='string'&&d.name.startsWith(prefix)&&typeof d.createTime==='string'&&typeof d.updateTime==='string','BACKUP_REST_DOCUMENT');
 const path=d.name.slice(prefix.length);check(pathOK(path)&&path.split('/').length%2===0,'BACKUP_REST_PATH');
 return {path,value:typedMap(d.fields??{},0)};
}
export async function scanExactBackupRestLab({projectId,readPlan,getToken,readFence,lock,stillCurrent=()=>true,fetcher=globalThis.fetch,pageSize=100,maxDocs=10000,maxRequests=2000,maxBytes=50*1024*1024}={}){
 check(projectId===project&&typeof getToken==='function'&&typeof readFence==='function'&&typeof fetcher==='function','BACKUP_REST_DEMO_ONLY');
 check(lock?.phase==='BACKUP'&&lock.owned===true&&typeof lock.jobId==='string'&&Number.isSafeInteger(lock.version)&&lock.version>0,'BACKUP_REST_LOCK');
 check(Number.isSafeInteger(pageSize)&&pageSize>=1&&pageSize<=100&&Number.isSafeInteger(maxDocs)&&maxDocs>=1&&maxDocs<=10000&&Number.isSafeInteger(maxRequests)&&maxRequests>=1&&maxRequests<=2000&&Number.isSafeInteger(maxBytes)&&maxBytes>=1&&maxBytes<=50*1024*1024,'BACKUP_REST_LIMITS');
 const plan=planAnchoredBackupTree(readPlan);check(plan.structuralRouteAvailable,'BACKUP_REST_UNRESOLVED');
 const rows=new Map(),queried=new Set(),coverage=[];let requests=0,bytes=0;
 async function guard(){check(stillCurrent(),'BACKUP_REST_SESSION');const f=await readFence();check(stillCurrent()&&f?.owned===true&&f.phase==='BACKUP'&&f.jobId===lock.jobId&&f.version===lock.version,'BACKUP_REST_FENCE_CHANGED');}
 async function request(kind,target,token){
  check(stillCurrent()&&++requests<=maxRequests&&pathOK(target),'BACKUP_REST_REQUEST_LIMIT');
  const id=await getToken();check(stillCurrent()&&typeof id==='string'&&id.length>0,'BACKUP_REST_TOKEN');
  const url=base+target.split('/').map(encodeURIComponent).join('/')+(kind==='list'?'?'+new URLSearchParams({pageSize:String(pageSize),...(token?{pageToken:token}:{})}):'');
  const r=await fetcher(url,{headers:{Authorization:'Bearer '+id},cache:'no-store',redirect:'error'});
  const data=await r.json();await guard();
  if(kind==='get'&&r.status===404&&data?.error?.status==='NOT_FOUND')return {rows:[],next:null};
  check(r.status===200,'BACKUP_REST_HTTP_'+r.status);
  if(kind==='get')return {rows:[encodeBackupRestDocument(data)],next:null};
  check(Array.isArray(data.documents??[])&&(data.documents??[]).length<=pageSize&&(data.nextPageToken===undefined||typeof data.nextPageToken==='string'&&data.nextPageToken.length<=8192),'BACKUP_REST_PAGE');
  return {rows:(data.documents??[]).map(encodeBackupRestDocument),next:data.nextPageToken||null};
 }
 await guard();
 // Roots first; anchor docs at depth two precede all dependent steps.
 const steps=[...plan.steps].sort((a,b)=>a.pattern.split('/').length-b.pattern.split('/').length||cmp(a.pattern,b.pattern));
 for(const step of steps){
  for(const q of expandAnchoredBackupStep(plan,step,[...rows.values()])){
   const key=q.kind+':'+q.target;if(queried.has(key))continue;queried.add(key);
   let token=null,count=0;const tokens=new Set(),seen=new Set();
   do{
    const page=await request(q.kind,q.target,token);
    for(const d of page.rows){
     check(q.kind==='get'?d.path===q.target:d.path.split('/').slice(0,-1).join('/')===q.target,'BACKUP_REST_WRONG_PATH');
     check(!seen.has(d.path),'BACKUP_REST_DUPLICATE_PAGE');seen.add(d.path);count++;
     const old=rows.get(d.path),raw=JSON.stringify(d);
     if(old){check(JSON.stringify(old)===raw,'BACKUP_REST_DRIFT');continue;}
     bytes+=enc.encode(raw).length;check(rows.size<maxDocs&&bytes<=maxBytes,'BACKUP_REST_CAPACITY');rows.set(d.path,d);
    }
    token=page.next;if(token){check(!tokens.has(token),'BACKUP_REST_CURSOR');tokens.add(token);}
   }while(token);
   coverage.push({kind:q.kind,count,completed:true});
  }
 }
 await guard();
 const documents=[...rows.values()].sort((a,b)=>cmp(a.path,b.path)),closure=auditAnchoredBackupBaseline(plan,documents);
 check(closure.inputClosurePass,'BACKUP_REST_VISIBLE_CLOSURE');
 const counts=new Map();for(const d of documents){const k=d.path.split('/')[0];counts.set(k,(counts.get(k)??0)+1);}
 const schema='atasst-firestore-archive-lab-v1',manifest={schema,source_project:project,document_count:documents.length,collection_counts:Object.fromEntries([...counts].sort(([a],[b])=>cmp(a,b))),scope:'firestore-documents-only',auth_credentials_included:false};
 const payload_json=JSON.stringify({manifest,documents});check(enc.encode(payload_json).length<=maxBytes,'BACKUP_REST_CAPACITY');
 const archive={schema,sha256:await sha(payload_json),payload_json};await inspectTypedArchive(archive);await guard();
 return {archive,coverage,requests,documentCount:documents.length,visibleClosurePass:true,liveCompletenessVerified:false,backupAllowed:false,restoreAllowed:false};
}
