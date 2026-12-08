// Lossless XLSX transport of the existing typed Firestore archive. No database I/O.
export const FULL_BACKUP_SCHEMA='atasst-full-backup-xlsx-v3';
const RAW_SCHEMA='atasst-firestore-archive-lab-v1',SCOPE='firestore-documents-only',MAX_BYTES=50*1024*1024,MAX_XLSX_BYTES=80*1024*1024,ROWS=400,CHUNK=6000;
const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true}),check=(v,c)=>{if(!v)throw Error(c)},sha=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x),json=JSON.stringify;
const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(s))),x=>x.toString(16).padStart(2,'0')).join('');
const date=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const pathOK=x=>typeof x==='string'&&enc.encode(x).length<=6144&&x.split('/').length%2===0&&x.split('/').every(s=>s&&s!=='.'&&s!=='..'&&enc.encode(s).length<=1500&&!/[\x00-\x1f\x7f]/.test(s));
const secretKey=k=>/^(password|passwd|passwordhash|passwordsalt|privatekey|clientsecret|apikey|accesstoken|refreshtoken|idtoken|secretkey|serviceaccountkey)$/i.test(k.replace(/[^a-z0-9]/gi,''));
const cmp=(a,b)=>a<b?-1:a>b?1:0;
function inspectValue(v,depth=0){
 check(depth<=40&&Array.isArray(v),'FULL_BACKUP_TYPED_VALUE');
 const [tag,a,b]=v,arity=n=>check(v.length===n,'FULL_BACKUP_TYPED_ARITY');
 switch(tag){
 case 'null':arity(1);break;
 case 'bool':arity(2);check(typeof a==='boolean','FULL_BACKUP_BOOL');break;
 case 'string':arity(2);check(typeof a==='string','FULL_BACKUP_STRING');break;
 case 'number':arity(2);check(typeof a==='string'&&(['NaN','Infinity','-Infinity','-0'].includes(a)||Number.isFinite(Number(a))&&String(Number(a))===a&&(!Number.isInteger(Number(a))||Number.isSafeInteger(Number(a)))),'FULL_BACKUP_NUMBER');break;
 case 'int64':arity(2);check(typeof a==='string'&&/^-?(0|[1-9]\d*)$/.test(a)&&BigInt(a)>=-(1n<<63n)&&BigInt(a)<(1n<<63n),'FULL_BACKUP_INT64');break;
 case 'timestamp':arity(3);check(typeof a==='string'&&/^-?\d+$/.test(a)&&Number.isSafeInteger(Number(a))&&Number.isInteger(b)&&b>=0&&b<1e9,'FULL_BACKUP_TIMESTAMP');break;
 case 'geopoint':arity(3);check(Number.isFinite(a)&&Math.abs(a)<=90&&Number.isFinite(b)&&Math.abs(b)<=180,'FULL_BACKUP_GEOPOINT');break;
 case 'reference':arity(2);check(pathOK(a),'FULL_BACKUP_REFERENCE');break;
 case 'bytes':arity(2);check(typeof a==='string'&&/^[A-Za-z0-9+/]*={0,2}$/.test(a)&&a.length%4===0&&btoa(atob(a))===a,'FULL_BACKUP_BYTES');break;
 case 'array':arity(2);check(Array.isArray(a),'FULL_BACKUP_ARRAY');for(const x of a)inspectValue(x,depth+1);break;
 case 'map':arity(2);check(Array.isArray(a),'FULL_BACKUP_MAP');for(const [i,p] of a.entries()){check(Array.isArray(p)&&p.length===2&&typeof p[0]==='string'&&!secretKey(p[0])&&(i===0||cmp(a[i-1][0],p[0])<0),'FULL_BACKUP_MAP_KEY');inspectValue(p[1],depth+1);}break;
 default:throw Error('FULL_BACKUP_UNKNOWN_TYPE');
 }
}
export async function inspectTypedArchive(archive){
 check(archive?.schema===RAW_SCHEMA&&sha(archive.sha256)&&typeof archive.payload_json==='string'&&enc.encode(archive.payload_json).length<=MAX_BYTES&&await hash(archive.payload_json)===archive.sha256,'FULL_BACKUP_RAW_HASH_OR_CAPACITY');
 const body=JSON.parse(archive.payload_json),m=body?.manifest,docs=body?.documents;
 check(m?.schema===RAW_SCHEMA&&/^demo-atasst-[a-z0-9-]+$/.test(m.source_project??'')&&m.scope===SCOPE&&m.auth_credentials_included===false&&Array.isArray(docs)&&docs.length<=10000&&m.document_count===docs.length,'FULL_BACKUP_MANIFEST');
 const counts=new Map();
 for(const [i,d] of docs.entries()){
  check(d&&Object.keys(d).length===2&&pathOK(d.path)&&(i===0||cmp(docs[i-1].path,d.path)<0)&&d.value?.[0]==='map','FULL_BACKUP_DOCUMENT_PATH');
  inspectValue(d.value);const k=d.path.split('/')[0];counts.set(k,(counts.get(k)??0)+1);
 }
 const expected={schema:RAW_SCHEMA,source_project:m.source_project,document_count:docs.length,collection_counts:Object.fromEntries([...counts].sort(([a],[b])=>cmp(a,b))),scope:SCOPE,auth_credentials_included:false};
 check(json(expected)===json(m)&&Object.keys(body).length===2,'FULL_BACKUP_INVENTORY');
 return body;
}
function base64(s){const bytes=enc.encode(s);let binary='';for(let i=0;i<bytes.length;i+=4096)binary+=String.fromCharCode(...bytes.subarray(i,i+4096));return btoa(binary);}
function partitions(rows,prefix,header){const out=[];for(let i=0;i<Math.max(1,rows.length);i+=ROWS)out.push([prefix+String(out.length+1).padStart(3,'0'),[header,...rows.slice(i,i+ROWS)]]);return out;}
export async function archiveSheets(archive,{createdAt}){
 check(date(createdAt),'FULL_BACKUP_TIME');const {manifest:m,documents:docs}=await inspectTypedArchive(archive),encoded=base64(archive.payload_json),chunks=[];
 for(let i=0;i<encoded.length;i+=CHUNK)chunks.push([String(chunks.length),encoded.slice(i,i+CHUNK)]);
 const inventory=[];for(let i=0;i<docs.length;i+=64)inventory.push(...await Promise.all(docs.slice(i,i+64).map(async (d,j)=>[String(i+j),d.path,d.path.split('/')[0],await hash(json(d.value))])));
 const meta={schema:FULL_BACKUP_SCHEMA,spec_version:'3.0',scope:SCOPE,source_project:m.source_project,created_at_utc:createdAt,timezone:'UTC',document_count:String(docs.length),archive_schema:RAW_SCHEMA,archive_sha256:archive.sha256,archive_bytes:String(enc.encode(archive.payload_json).length),auth_credentials_included:'false',environment:'EMULATOR_ONLY'};
 const guide=['안내',[...Object.entries(meta),['manifest_sha256',await hash(json(meta))],['주의','격리 시험용 전체 Firestore 문서 백업 · 편집 금지 · 인증/Rules/IAM/인덱스 제외']]];
 return [guide,['컬렉션 목록',[['collection','document_count'],...Object.entries(m.collection_counts).map(([k,v])=>[k,String(v)])]],...partitions(inventory,'문서목록_',['index','path','collection','value_sha256']),...partitions(chunks,'DB원본_',['index','payload_base64'])];
}
export async function exportOperationalArchiveWorkbook(archive,{createdAt,workbook=globalThis.AtSourceIntake105?.compressedArchiveWorkbook}={}){
 check(typeof workbook==='function','FULL_BACKUP_WRITER');const sheets=await archiveSheets(archive,{createdAt});check(sheets.length<=290,'FULL_BACKUP_SHEET_LIMIT');
 const blob=await workbook(sheets);check(blob.size<=MAX_XLSX_BYTES,'FULL_BACKUP_XLSX_CAPACITY');return blob;
}
export async function readOperationalArchiveWorkbook({meta,partId,sheetNames,table}){
 check(!partId&&meta?.schema===FULL_BACKUP_SCHEMA&&meta.spec_version==='3.0'&&meta.scope===SCOPE&&meta.archive_schema===RAW_SCHEMA&&meta.auth_credentials_included==='false'&&meta.environment==='EMULATOR_ONLY'&&meta.timezone==='UTC'&&date(meta.created_at_utc)&&sha(meta.archive_sha256)&&sha(meta.manifest_sha256),'FULL_BACKUP_METADATA');
 const fields=['schema','spec_version','scope','source_project','created_at_utc','timezone','document_count','archive_schema','archive_sha256','archive_bytes','auth_credentials_included','environment'];
 const expectedMeta=Object.fromEntries(fields.map(k=>[k,meta[k]]));
 check(await hash(json(expectedMeta))===meta.manifest_sha256&&/^\d+$/.test(meta.document_count)&&/^\d+$/.test(meta.archive_bytes),'FULL_BACKUP_METADATA_HASH');
 const names=sheetNames.filter(n=>/^DB원본_\d{3}$/.test(n)).sort(),parts=[];
 check(names.length>0&&names.length<=290,'FULL_BACKUP_RAW_SHEETS');
 for(const [i,name] of names.entries()){
  check(name==='DB원본_'+String(i+1).padStart(3,'0'),'FULL_BACKUP_RAW_SEQUENCE');
  const rows=await table(name);check(rows.length>=2&&rows.length<=ROWS+1&&rows[0].n===1&&json(rows[0].values)===json(['index','payload_base64']),'FULL_BACKUP_RAW_HEADER');
  for(const [j,row] of rows.slice(1).entries()){check(row.n===j+2&&row.values.length===2&&row.values[0]===String(parts.length)&&typeof row.values[1]==='string'&&row.values[1].length>0&&row.values[1].length<=CHUNK,'FULL_BACKUP_RAW_CHUNK');parts.push(row.values[1]);}
 }
 const encoded=parts.join('');check(encoded.length<=Math.ceil(MAX_BYTES/3)*4&&/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)&&encoded.length%4===0,'FULL_BACKUP_RAW_ENCODING');
 const bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));check(String(bytes.length)===meta.archive_bytes,'FULL_BACKUP_RAW_SIZE');
 const archive={schema:RAW_SCHEMA,sha256:meta.archive_sha256,payload_json:dec.decode(bytes)},body=await inspectTypedArchive(archive);
 const expected=await archiveSheets(archive,{createdAt:meta.created_at_utc});check(expected[0][1].every(([k,v])=>meta[k]===v)&&sheetNames.length===expected.length&&expected.every(([n])=>sheetNames.includes(n)),'FULL_BACKUP_SHEETS');
 for(const [name,rows] of expected){const actual=await table(name);check(actual.length===rows.length&&actual.every((x,i)=>x.n===i+1&&json(x.values)===json(rows[i])),'FULL_BACKUP_VISIBLE_MISMATCH: '+name);}
 return {schema:FULL_BACKUP_SCHEMA,archive,manifest:body.manifest,createdAt:meta.created_at_utc,verified:true,operationalRestoreAllowed:false};
}
