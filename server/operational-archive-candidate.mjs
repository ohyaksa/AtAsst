// Full Firestore document archive experiment. Emulator ONLY; no live access.
// This is not an Auth export, a security Rules backup, or an operational writer.
// A stable double enumeration detects ordinary drift, not a snapshot guarantee
// on an active database. Production requires trusted quiescence and authority.
import {createHash} from 'node:crypto';
const SCHEMA='atasst-firestore-archive-lab-v1';
const check=(v,c)=>{if(!v)throw Error(c)};
const sha=x=>createHash('sha256').update(x,'utf8').digest('hex');
const safeProject=x=>typeof x==='string'&&/^demo-atasst-[a-z0-9-]+$/.test(x);
const pathOK=x=>typeof x==='string'&&x.length<=6144&&x.split('/').length%2===0&&x.split('/').every(s=>s.length>0&&s!=='.'&&s!=='..'&&Buffer.byteLength(s)<=1500);
const cmp=(a,b)=>a<b?-1:a>b?1:0;
const stable=x=>JSON.stringify(x);
const secretKey=k=>/^(password|passwd|passwordhash|passwordsalt|privatekey|clientsecret|apikey|accesstoken|refreshtoken|idtoken|secretkey|serviceaccountkey)$/i.test(k.replace(/[^a-z0-9]/gi,''));
const plain=x=>x!==null&&typeof x==='object'&&[Object.prototype,null].includes(Object.getPrototypeOf(x));
const sortedKeys=x=>Object.keys(x).sort(cmp);
const maxDepth=40;
function guard(db,projectId){
 check(process.env.FIRESTORE_EMULATOR_HOST==='127.0.0.1:8080'&&process.env.ATASST_DRAFT_CONFIRM==='demo-atasst-draft-010'&&safeProject(projectId)&&db?.projectId===projectId,'ARCHIVE_EMULATOR_ONLY');
}
function encode(value,db,types,depth=0){
 check(depth<=maxDepth,'ARCHIVE_DEPTH');
 if(value===null)return ['null'];
 if(typeof value==='boolean')return ['bool',value];
 if(typeof value==='string')return ['string',value];
 if(typeof value==='number'){
  if(Number.isNaN(value))return ['number','NaN'];
  if(value===Infinity)return ['number','Infinity'];
  if(value===-Infinity)return ['number','-Infinity'];
  check(!Number.isInteger(value)||Number.isSafeInteger(value),'ARCHIVE_UNSAFE_NUMBER');
  return ['number',Object.is(value,-0)?'-0':String(value)];
 }
 if(typeof value==='bigint')return ['int64',value.toString()];
 if(value instanceof types.Timestamp)return ['timestamp',String(value.seconds),value.nanoseconds];
 if(value instanceof types.GeoPoint)return ['geopoint',value.latitude,value.longitude];
 if(value instanceof types.DocumentReference){
  check(value.firestore===db&&pathOK(value.path),'ARCHIVE_EXTERNAL_REFERENCE');return ['reference',value.path];
 }
 if(Buffer.isBuffer(value)||value instanceof Uint8Array)return ['bytes',Buffer.from(value).toString('base64')];
 if(Array.isArray(value))return ['array',value.map(x=>encode(x,db,types,depth+1))];
 check(plain(value),'ARCHIVE_UNSUPPORTED_VALUE');
 const keys=sortedKeys(value);check(keys.every(k=>!secretKey(k)),'ARCHIVE_CREDENTIAL_FIELD_FOUND');
 return ['map',keys.map(k=>[k,encode(value[k],db,types,depth+1)])];
}
function decode(v,db,types,depth=0){
 check(depth<=maxDepth&&Array.isArray(v),'ARCHIVE_INVALID_TYPED_VALUE');
 const [tag,a,b]=v,arity=n=>check(v.length===n,'ARCHIVE_TYPED_ARITY');
 switch(tag){
  case 'null':arity(1);return null;
  case 'bool':arity(2);check(typeof a==='boolean','ARCHIVE_BOOL');return a;
  case 'string':arity(2);check(typeof a==='string','ARCHIVE_STRING');return a;
  case 'number':{arity(2);check(typeof a==='string','ARCHIVE_NUMBER');const n=Number(a);check(['NaN','Infinity','-Infinity','-0'].includes(a)||Number.isFinite(n)&&String(n)===a&&(!Number.isInteger(n)||Number.isSafeInteger(n)),'ARCHIVE_NUMBER');return n;}
  case 'int64':{arity(2);check(typeof a==='string'&&/^-?(0|[1-9][0-9]*)$/.test(a),'ARCHIVE_INT64');const n=BigInt(a);check(n>=-(1n<<63n)&&n<(1n<<63n),'ARCHIVE_INT64');return n;}
  case 'timestamp':arity(3);check(typeof a==='string'&&/^-?\d+$/.test(a)&&Number.isSafeInteger(Number(a))&&Number.isInteger(b)&&b>=0&&b<1e9,'ARCHIVE_TIMESTAMP');return new types.Timestamp(Number(a),b);
  case 'geopoint':arity(3);return new types.GeoPoint(a,b);
  case 'reference':arity(2);check(pathOK(a),'ARCHIVE_REFERENCE');return db.doc(a);
  case 'bytes':arity(2);check(typeof a==='string'&&Buffer.from(a,'base64').toString('base64')===a,'ARCHIVE_BYTES');return Buffer.from(a,'base64');
  case 'array':arity(2);check(Array.isArray(a),'ARCHIVE_ARRAY');return a.map(x=>decode(x,db,types,depth+1));
  case 'map':{arity(2);check(Array.isArray(a)&&a.every((x,i)=>Array.isArray(x)&&x.length===2&&typeof x[0]==='string'&&!secretKey(x[0])&&(i===0||cmp(a[i-1][0],x[0])<0)),'ARCHIVE_MAP');return Object.fromEntries(a.map(([k,x])=>[k,decode(x,db,types,depth+1)]));}
  default:throw Error('ARCHIVE_UNKNOWN_TYPE');
 }
}
function limits(maxDocs,maxBytes){check(Number.isSafeInteger(maxDocs)&&maxDocs>0&&maxDocs<=10000&&Number.isSafeInteger(maxBytes)&&maxBytes>0&&maxBytes<=50*1024*1024,'ARCHIVE_LIMIT');}
async function scan(db,types,maxDocs,maxBytes){
 const rows=[],seen=new Set();let count=0,bytes=0;
 async function walk(collections,depth){
  check(depth<=50,'ARCHIVE_COLLECTION_DEPTH');
  for(const collection of [...collections].sort((a,b)=>cmp(a.path,b.path))){
   // listDocuments includes document references with missing parent documents.
   // Always recurse into their child collections, even when snap.exists=false.
   const refs=await collection.listDocuments();
   for(const ref of [...refs].sort((a,b)=>cmp(a.path,b.path))){
    check(pathOK(ref.path)&&!seen.has(ref.path),'ARCHIVE_DUPLICATE_PATH');seen.add(ref.path);
    check(++count<=maxDocs*2,'ARCHIVE_REFERENCE_LIMIT');
    const snap=await ref.get();
    if(snap.exists){
     check(rows.length<maxDocs,'ARCHIVE_DOCUMENT_LIMIT');
     const row={path:ref.path,value:encode(snap.data(),db,types)};
     bytes+=Buffer.byteLength(stable(row));check(bytes<=maxBytes,'ARCHIVE_BYTE_LIMIT');rows.push(row);
    }
    await walk(await ref.listCollections(),depth+1);
   }
  }
 }
 await walk(await db.listCollections(),0);
 return rows.sort((a,b)=>cmp(a.path,b.path));
}
function manifest(projectId,rows){
 const scopes=new Map();for(const x of rows){const root=x.path.split('/')[0];scopes.set(root,(scopes.get(root)??0)+1);}
 return {schema:SCHEMA,source_project:projectId,document_count:rows.length,collection_counts:Object.fromEntries([...scopes].sort(([a],[b])=>cmp(a,b))),scope:'firestore-documents-only',auth_credentials_included:false};
}
export async function exportOperationalArchiveLab({db,types,projectId,quiescent=false,maxDocs=10000,maxBytes=50*1024*1024}){
 guard(db,projectId);limits(maxDocs,maxBytes);check(quiescent===true,'ARCHIVE_QUIESCENCE_REQUIRED');
 const a=await scan(db,types,maxDocs,maxBytes),b=await scan(db,types,maxDocs,maxBytes);
 check(stable(a)===stable(b),'ARCHIVE_INVENTORY_DRIFT');
 const body={manifest:manifest(projectId,a),documents:a};const payload_json=stable(body);
 check(Buffer.byteLength(payload_json)<=maxBytes,'ARCHIVE_BYTE_LIMIT');
 return {schema:SCHEMA,sha256:sha(payload_json),payload_json};
}
export function verifyOperationalArchiveLab(archive,{db,types,projectId,maxDocs=10000,maxBytes=50*1024*1024}){
 guard(db,projectId);limits(maxDocs,maxBytes);
 check(archive?.schema===SCHEMA&&typeof archive.payload_json==='string'&&Buffer.byteLength(archive.payload_json)<=maxBytes&&sha(archive.payload_json)===archive.sha256,'ARCHIVE_HASH_MISMATCH');
 const body=JSON.parse(archive.payload_json),rows=body.documents,m=body.manifest;
 check(safeProject(m?.source_project)&&Array.isArray(rows)&&rows.length<=maxDocs&&rows.every((r,i)=>pathOK(r.path)&&(i===0||cmp(rows[i-1].path,r.path)<0))&&stable(m)===stable(manifest(m.source_project,rows)),'ARCHIVE_MANIFEST_MISMATCH');
 for(const row of rows){const value=decode(row.value,db,types);check(plain(value)&&stable(encode(value,db,types))===stable(row.value),'ARCHIVE_TYPE_ROUNDTRIP');}
 return body;
}
export async function recoverOperationalArchiveLab(archive,{db,types,projectId,confirmed=false,quiescent=false,maxDocs=10000,maxBytes=50*1024*1024}){
 guard(db,projectId);check(confirmed===true&&quiescent===true,'ARCHIVE_RECOVERY_CONFIRMATION');
 const body=verifyOperationalArchiveLab(archive,{db,types,projectId,maxDocs,maxBytes});
 check(projectId!==body.manifest.source_project,'ARCHIVE_SOURCE_TARGET_SAME');
 check((await scan(db,types,maxDocs,maxBytes)).length===0,'ARCHIVE_TARGET_NOT_EMPTY');
 // create-only batches; no updates/deletions. Failure may leave a partial
 // isolated target. Never retry over it automatically or call it recovered.
 let created=0;
 try{
  for(let i=0;i<body.documents.length;i+=100){
   const chunk=body.documents.slice(i,i+100),batch=db.batch();
   for(const row of chunk)batch.create(db.doc(row.path),decode(row.value,db,types));
   await batch.commit();created+=chunk.length;
  }
  const after=await exportOperationalArchiveLab({db,types,projectId,quiescent:true,maxDocs,maxBytes}),verified=verifyOperationalArchiveLab(after,{db,types,projectId,maxDocs,maxBytes});
  check(stable(verified.documents)===stable(body.documents),'ARCHIVE_READBACK_MISMATCH');
 }catch(e){throw Object.assign(Error('ARCHIVE_RECOVERY_INCOMPLETE'),{cause:e,created});}
 return {projectId,documentCount:created,scope:'firestore-documents-only',verified:true,authCredentialsIncluded:false,productionActivationAllowed:false};
}
