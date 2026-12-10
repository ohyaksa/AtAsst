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

// Deterministic, read-only domain projections. Raw documents remain the only
// restore authority. Unavailable logical snapshots are explicitly labelled.
const LEGACY_SOURCE_VIEWS=[
 ['성원','people',['person_id','display_name','gender','group_id','group_name','source_group_history','source_attendee_type']],
 ['차량','vehicles',['person_id','plate_last4','manufacturer','model','source_date']],
 ['집회일','meeting_dates',['date','meeting_type','weekday','source_row']],
 ['임명표','appointments',['date','meeting_type','person_id','assignment_text','source_row','source_column']],
 ['좌석','seats',['seat_id','kind','label','source_col','source_row','source_col_span']],
 ['출처','source_files',['name','sha256']]
];
const sourceViews=version=>LEGACY_SOURCE_VIEWS.map(([name,key,cols])=>[name,key,key==='vehicles'&&version==='3.2'?[...cols,'color','vehicle_type']:cols]);
const TALK_COLS=['date','topic_number','title','speaker_kind','speaker_id','speaker_name','congregation','status','revision','operation_id'];
const TALK_VIEWS=[['강연제목','topics','publicTalkTopics',['number','title','active']],['외부연사','speakers','externalSpeakers',['speaker_id','name','congregation']],['강연일정','assignments','publicTalkAssignments',TALK_COLS],['강연이력','history','publicTalkHistory',TALK_COLS]];
const VIEW_GROUPS=['기초원본','성원소속','임명변경','강연DB','참석기록','집회준비','계정권한','감사복구','기타DB'];
function physicalGroup(path){
 const root=path.split('/')[0];
 if(/^(sourceImportState|sourceImportBatches|migrationSources|excelReferenceLab)$/.test(root))return '기초원본';
 if(/^(people|groups|personGroupMemberships|personMembershipControls|membershipCorrectionAudits|attendanceParticipants|sparkMembershipEpoch)$/.test(root))return '성원소속';
 if(/^(typedAppointmentDaysLab|appointmentEditRequestsLab|attendanceAppointmentPinsLab)/.test(root))return '임명변경';
 if(/^(publicTalk|externalSpeakers)/.test(root))return '강연DB';
 if(/^(attendanceMeetings|attendanceMeetingDays|closed|attendanceFinal)/.test(root))return '참석기록';
 if(/^(sparkManifest|sparkDayManifest|sparkSourceActivity|attendanceProjected|phonePreparation)/.test(root))return '집회준비';
 if(/^(userAccounts|admin|master|demoAdmin)/.test(root))return '계정권한';
 if(/restore|audit|receipt|recovery/i.test(root))return '감사복구';
 return '기타DB';
}
const getField=(d,k)=>d?.value?.[0]==='map'?d.value[1].find(p=>p[0]===k)?.[1]:undefined;
const val=(d,k)=>getField(d,k)?.[1];
function human(v){
 if(!v||v[0]==='null')return null;
 if(['bool','string','number','int64','reference'].includes(v[0]))return v[1];
 if(v[0]==='timestamp')return v[1]+'.'+String(v[2]).padStart(9,'0')+' UTC epoch';
 return json(v);
}
function previewCell(v,max=600){
 if(v===undefined||v===null)return '';
 let s=typeof v==='string'?v:typeof v==='object'?json(v):String(v),long=s.length>max;
 s=s.slice(0,max+1).replace(/[\x00-\x1f\x7f\ufffe\uffff]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
 if(s.length>max||long)s=s.slice(0,max).replace(/[\ud800-\udbff]$/,'')+' … [DB원본 참조]';
 return s;
}
function typedPreview(v){
 const p=v[0]==='map'?v[1].slice(0,8).map(([k,x])=>[previewCell(k,48),previewCell(human(x),48)]):[];
 return previewCell(p,320)+(v[0]==='map'&&v[1].length>8?' … [추가 필드]':'');
}
async function readableViews(docs,version){
 const SOURCE_VIEWS=sourceViews(version);
 const byPath=new Map(docs.map(d=>[d.path,d])),physical=new Map(VIEW_GROUPS.map(k=>[k,[]]));
 const statuses=[['분류','원본 위치','버전','원본_SHA256','상태','설명']];
 const logical=new Map([...SOURCE_VIEWS,...TALK_VIEWS].map(([n])=>[n,[]]));
 const report=(kind,path,rev,digest,state,note)=>statuses.push([kind,path,previewCell(rev),previewCell(digest),state,note]);
 const readBody=async(bucket,key)=>{
  check(sha(key),'VIEW_OBJECT_KEY');const body=val(byPath.get('excelReferenceLab/current/'+bucket+'/'+key),'body');
  check(typeof body==='string'&&await hash(body)===key,'VIEW_OBJECT_HASH');return JSON.parse(body);
 };
 async function addSnapshot(kind,path,revision,digest,load,defs){
  try{
   check(typeof revision==='string'&&/^\d+$/.test(revision)&&sha(digest),'VIEW_POINTER');
   const state=await load(),rows=[];
   for(const spec of defs){const [name,key]=spec,cols=spec.at(-1),data=state?.[key]??(key==='source_files'?[]:null);
    check(Array.isArray(data)&&data.length<=10000&&data.every(x=>x&&typeof x==='object'&&!Array.isArray(x)),'VIEW_ROWS');
    rows.push([name,data.map(x=>[path,revision,digest,...cols.map(c=>previewCell(x[c]))])]);
   }
   for(const [name,items] of rows)for(const row of items)logical.get(name).push(row);
   report(kind,path,revision,digest,'HASH_OK','원본 해시 확인 · 열람용 투영 · 미표시 필드 및 긴 값은 DB원본 참조');
  }catch{report(kind,path,revision,digest,'UNAVAILABLE','원본 연결·해시·구조 확인 실패 · DB원본 자체는 보존됨');}
 }
 const sp=byPath.get('sourceImportState/current'),legacy=byPath.get('migrationSources/seatattend-v0292-103');
 if(sp||legacy){
  const path=sp?'sourceImportState/current':legacy.path,digest=val(sp??legacy,'sha256'),revision=sp?human(getField(sp,'revision')):'0';
  await addSnapshot('기초자료',path,revision,digest,async()=>{
   const d=sp?byPath.get('sourceImportBatches/'+digest):legacy,payload=val(d,'payload_json');
   check(val(d,'schema')==='atasst-private-source-v1'&&val(d,'sha256')===digest&&typeof payload==='string'&&await hash(payload)===digest,'VIEW_SOURCE_HASH');
   const x=JSON.parse(payload);check(x.schema==='atasst-private-source-v1','VIEW_SOURCE_SCHEMA');return x;
  },SOURCE_VIEWS);
 }else report('기초자료','sourceImportState/current','','','ABSENT','현재 원본 포인터 없음');
 const tp=byPath.get('publicTalkState/current');
 if(tp){
  const digest=val(tp,'sha256');
  await addSnapshot('공개 강연',tp.path,human(getField(tp,'revision')),digest,async()=>{
   const d=byPath.get('publicTalkVersionBatches/'+digest),payload=val(d,'payload_json');
   check(val(d,'schema')==='atasst-public-talk-v1'&&val(d,'sha256')===digest&&typeof payload==='string'&&await hash(payload)===digest,'VIEW_TALK_HASH');
   const x=JSON.parse(payload);check(x.schema==='atasst-public-talk-v1','VIEW_TALK_SCHEMA');return x;
  },TALK_VIEWS);
 }else report('공개 강연','publicTalkState/current','','','ABSENT','현재 강연 포인터 없음');
 const head=byPath.get('excelReferenceLab/current');
 if(head){
  await addSnapshot('통합 기초자료',head.path,human(getField(head,'sourceRevision')),val(head,'sourceSha'),async()=>{
   let raw=await readBody('originals',val(head,'original'));
   if(raw.parts){check(Array.isArray(raw.parts)&&raw.parts.length<=1000,'VIEW_SEGMENTS');const parts=[];for(const key of raw.parts){const v=await readBody('sourceSegments',key);check(typeof v==='string','VIEW_SEGMENT');parts.push(v);}raw={schema:raw.schema,sha256:raw.sha256,payload_json:parts.join('')};}
   check(raw.schema==='atasst-private-source-v1'&&raw.sha256===val(head,'sourceSha')&&typeof raw.payload_json==='string'&&await hash(raw.payload_json)===raw.sha256,'VIEW_SOURCE_HASH');
   const x=JSON.parse(raw.payload_json);check(x.schema==='atasst-private-source-v1','VIEW_SOURCE_SCHEMA');return x;
  },SOURCE_VIEWS);
  await addSnapshot('통합 공개 강연',head.path,human(getField(head,'talkRevision')),val(head,'talkSha'),async()=>{
   const refs=await readBody('inventories',val(head,'inventory'));check(Array.isArray(refs)&&refs.length<=10000&&new Set(refs.map(e=>e.path)).size===refs.length,'VIEW_TALK_INVENTORY');
   const state={schema:'atasst-public-talk-v1',topics:[],speakers:[],assignments:[],history:[]};
   const buckets=new Map(TALK_VIEWS.map(([,k,c])=>[c,k])),rows=new Map([...buckets.values()].map(k=>[k,[]]));
   for(const e of refs){const bucket=e.path.split('/')[0],k=buckets.get(bucket);check(k,'VIEW_TALK_BUCKET');const v=await readBody(bucket,e.object);check(v?.schema==='atasst-public-talk-row-v1'&&Number.isSafeInteger(v.sequence)&&v.sequence>=0&&v.row,'VIEW_TALK_ROW');rows.get(k).push(v);}
   for(const [k,list] of rows){list.sort((a,b)=>a.sequence-b.sequence);check(list.every((a,i)=>a.sequence===i),'VIEW_TALK_SEQUENCE');state[k]=list.map(a=>a.row);}
   check(await hash(json(state))===val(head,'talkSha'),'VIEW_TALK_HASH');return state;
  },TALK_VIEWS);
 }else report('통합 자료','excelReferenceLab/current','','','ABSENT','격리 통합 포인터 없음');
 const cols=['문서경로','문서ID','스키마','성원ID','표시이름','집회일','임명','상태','버전','요약(일부)'];
 for(const d of docs){
  const first=(...keys)=>{for(const k of keys){const v=human(getField(d,k));if(v!==undefined&&v!==null&&v!=='')return previewCell(v,240);}return '';};
  physical.get(physicalGroup(d.path)).push([d.path,d.path.split('/').at(-1),first('schema'),first('person_id','personId','speaker_id'),first('display_name','name','speaker_name','title'),first('meeting_date','date','day'),first('assignment_text','assignment'),first('status','state','account_status','active_state','role'),first('revision','version','revision_no'),typedPreview(d.value)]);
 }
 check([...physical.values()].reduce((n,v)=>n+v.length,0)===docs.length,'VIEW_PHYSICAL_INVENTORY');
 return [['열람상태',statuses],['열람분류',[['분류','문서수'],...VIEW_GROUPS.map(k=>[k,String(physical.get(k).length)])]],
 ...[...SOURCE_VIEWS,...TALK_VIEWS].flatMap(spec=>partitions(logical.get(spec[0]),'열람_'+spec[0]+'_',['출처','버전','원본_SHA256',...spec.at(-1)])),
 ...VIEW_GROUPS.flatMap(k=>partitions(physical.get(k),'DB_'+k+'_',cols))];
}

export async function archiveSheets(archive,{createdAt,specVersion='3.2'}){
 check(date(createdAt)&&['3.0','3.1','3.2'].includes(specVersion),'FULL_BACKUP_TIME_OR_VERSION');const {manifest:m,documents:docs}=await inspectTypedArchive(archive),encoded=base64(archive.payload_json),chunks=[];
 for(let i=0;i<encoded.length;i+=CHUNK)chunks.push([String(chunks.length),encoded.slice(i,i+CHUNK)]);
 const inventory=[];for(let i=0;i<docs.length;i+=64)inventory.push(...await Promise.all(docs.slice(i,i+64).map(async (d,j)=>[String(i+j),d.path,d.path.split('/')[0],await hash(json(d.value))])));
 const meta={schema:FULL_BACKUP_SCHEMA,spec_version:specVersion,scope:SCOPE,source_project:m.source_project,created_at_utc:createdAt,timezone:'UTC',document_count:String(docs.length),archive_schema:RAW_SCHEMA,archive_sha256:archive.sha256,archive_bytes:String(enc.encode(archive.payload_json).length),auth_credentials_included:'false',environment:'EMULATOR_ONLY',...(specVersion!=='3.0'?{view_schema:specVersion==='3.2'?'atasst-archive-readable-v2':'atasst-archive-readable-v1'}:{})};
 const guide=['안내',[...Object.entries(meta),['manifest_sha256',await hash(json(meta))],['주의','격리 시험용 전체 Firestore 문서 백업 · 편집 금지 · 인증/Rules/IAM/인덱스 제외']]];
 return [guide,['컬렉션 목록',[['collection','document_count'],...Object.entries(m.collection_counts).map(([k,v])=>[k,String(v)])]],...partitions(inventory,'문서목록_',['index','path','collection','value_sha256']),...partitions(chunks,'DB원본_',['index','payload_base64']),...(specVersion!=='3.0'?await readableViews(docs,specVersion):[])];
}
export async function exportOperationalArchiveWorkbook(archive,{createdAt,workbook=globalThis.AtSourceIntake105?.compressedArchiveWorkbook}={}){
 check(typeof workbook==='function','FULL_BACKUP_WRITER');const sheets=await archiveSheets(archive,{createdAt});check(sheets.length<=290,'FULL_BACKUP_SHEET_LIMIT');
 const blob=await workbook(sheets);check(blob.size<=MAX_XLSX_BYTES,'FULL_BACKUP_XLSX_CAPACITY');return blob;
}
export async function readOperationalArchiveWorkbook({meta,partId,sheetNames,table}){
 check(!partId&&meta?.schema===FULL_BACKUP_SCHEMA&&['3.0','3.1','3.2'].includes(meta.spec_version)&&(meta.spec_version==='3.0'?meta.view_schema===undefined:meta.view_schema===(meta.spec_version==='3.2'?'atasst-archive-readable-v2':'atasst-archive-readable-v1'))&&meta.scope===SCOPE&&meta.archive_schema===RAW_SCHEMA&&meta.auth_credentials_included==='false'&&meta.environment==='EMULATOR_ONLY'&&meta.timezone==='UTC'&&date(meta.created_at_utc)&&sha(meta.archive_sha256)&&sha(meta.manifest_sha256),'FULL_BACKUP_METADATA');
 const fields=['schema','spec_version','scope','source_project','created_at_utc','timezone','document_count','archive_schema','archive_sha256','archive_bytes','auth_credentials_included','environment',...(meta.spec_version!=='3.0'?['view_schema']:[])];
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
 const expected=await archiveSheets(archive,{createdAt:meta.created_at_utc,specVersion:meta.spec_version});check(expected[0][1].every(([k,v])=>meta[k]===v)&&sheetNames.length===expected.length&&expected.every(([n])=>sheetNames.includes(n)),'FULL_BACKUP_SHEETS');
 for(const [name,rows] of expected){const actual=await table(name);check(actual.length===rows.length&&actual.every((x,i)=>x.n===i+1&&json(x.values)===json(rows[i])),'FULL_BACKUP_VISIBLE_MISMATCH: '+name);}
 return {schema:FULL_BACKUP_SCHEMA,specVersion:meta.spec_version,archive,manifest:body.manifest,createdAt:meta.created_at_utc,verified:true,operationalRestoreAllowed:false};
}
