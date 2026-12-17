// Candidate only: immutable month-partitioned source layout, no writes.
// Existing raw v1 bytes and all historical source references remain untouched.
import './real-source-103.js';
const check=(v,c)=>{if(!v)throw Error(c)};
const clone=x=>JSON.parse(JSON.stringify(x));
const sortKeys=x=>Array.isArray(x)?x.map(sortKeys):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,sortKeys(x[k])])):x;
const canon=x=>JSON.stringify(sortKeys(x));
const eq=(a,b)=>canon(a)===canon(b);
const enc=new TextEncoder(),bytes=x=>enc.encode(x).length;
const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(s))),b=>b.toString(16).padStart(2,'0')).join('');
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const date=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
const fields=['people','vehicles','meeting_dates','appointments','seats','source_files'];
const dated=new Set(['meeting_dates','appointments']);
const LIMIT=65536,MAX=10000,MAX_ROWS=100000;
function validate(source){
 check(source?.schema==='atasst-private-source-v1'&&fields.slice(0,5).every(k=>Array.isArray(source[k]))&&(!Object.hasOwn(source,'source_files')||Array.isArray(source.source_files)),'SOURCE_PARTITION_SHAPE');
 check(source.people.length>=1&&source.people.length<=150&&source.seats.length<=300,'SOURCE_PARTITION_ROSTER_LIMIT');
 const people=new Set(source.people.map(p=>p.person_id)),seats=new Set(source.seats.map(p=>p.seat_id));
 check(people.size===source.people.length&&[...people].every(id)&&seats.size===source.seats.length&&[...seats].every(id),'SOURCE_PARTITION_IDENTITY');
 const days=new Map();
 for(const x of source.meeting_dates){check(date(x.date)&&typeof x.meeting_type==='string'&&x.meeting_type.trim()&&!days.has(x.date),'SOURCE_PARTITION_DAY');days.set(x.date,x.meeting_type);}
 for(const x of source.appointments)check(people.has(x.person_id)&&date(x.date)&&days.get(x.date)===x.meeting_type&&typeof x.assignment_text==='string'&&x.assignment_text.trim(),'SOURCE_PARTITION_APPOINTMENT');
 for(const x of source.vehicles)check(people.has(x.person_id),'SOURCE_PARTITION_VEHICLE');
 check(fields.reduce((n,k)=>n+(source[k]?.length??0),0)<=MAX_ROWS,'SOURCE_PARTITION_ROW_LIMIT');
}
async function chunk(key,period,rows){
 const payload_json=JSON.stringify({key,period,rows});
 check(bytes(payload_json)<=LIMIT,'SOURCE_PARTITION_CHUNK_LIMIT');
 return {schema:'atasst-source-chunk-v2-candidate',sha256:await hash(payload_json),payload_json};
}
export async function layoutSourcePartition(source){
 validate(source);
 const metadata=Object.fromEntries(Object.entries(source).filter(([k])=>!fields.includes(k)));
 const meta_json=JSON.stringify(metadata);
 check(bytes(meta_json)<=LIMIT,'SOURCE_PARTITION_METADATA_LIMIT');
 const chunks=[],index=[];
 for(const key of fields.filter(k=>Object.hasOwn(source,k))){
  const groups=new Map();
  source[key].forEach((row,position)=>{
   const period=dated.has(key)?row.date.slice(0,7):'base';
   if(!groups.has(period))groups.set(period,[]);
   groups.get(period).push({position,row:clone(row)});
  });
  for(const [period,items] of [...groups].sort(([a],[b])=>a.localeCompare(b))){
   let part=[],partBytes=bytes(JSON.stringify({key,period,rows:[]}));
   const flush=async()=>{if(!part.length)return;const c=await chunk(key,period,part);chunks.push(c);index.push({key,period,sha256:c.sha256,count:part.length});part=[];partBytes=bytes(JSON.stringify({key,period,rows:[]}));};
   for(const item of items){
    const n=bytes(JSON.stringify(item))+1;
    check(n+bytes(JSON.stringify({key,period,rows:[]}))<=LIMIT,'SOURCE_PARTITION_SINGLE_ROW_LIMIT');
    if(partBytes+n>LIMIT)await flush();
    part.push(item);partBytes+=n;
   }
   await flush();
  }
 }
 check(chunks.length<=MAX&&new Set(chunks.map(c=>c.sha256)).size===chunks.length,'SOURCE_PARTITION_CHUNK_INVENTORY');
 const manifest={schema:'atasst-source-partition-v2-candidate',metadata_json:meta_json,fields:fields.filter(k=>Object.hasOwn(source,k)).map(k=>({key:k,count:source[k].length})),index,logical_sha256:await hash(canon(source))};
 check(bytes(JSON.stringify(manifest))<=262143,'SOURCE_PARTITION_MANIFEST_LIMIT');
 return {manifest,manifest_sha256:await hash(canon(manifest)),chunks,activationAllowed:false};
}
export async function reconstructSourcePartition(plan){
 const m=plan?.manifest;
 check(m?.schema==='atasst-source-partition-v2-candidate'&&sha(plan.manifest_sha256)&&await hash(canon(m))===plan.manifest_sha256&&Array.isArray(m.index)&&Array.isArray(m.fields)&&Array.isArray(plan.chunks)&&plan.chunks.length<=MAX&&plan.chunks.length===m.index.length,'SOURCE_PARTITION_MANIFEST_INVALID');
 const metadata=JSON.parse(m.metadata_json);
 check(metadata&&typeof metadata==='object'&&!Array.isArray(metadata)&&fields.every(k=>!Object.hasOwn(metadata,k)),'SOURCE_PARTITION_METADATA_INVALID');
 const entries=new Map();
 for(const f of m.fields){check(fields.includes(f.key)&&!entries.has(f.key)&&Number.isSafeInteger(f.count)&&f.count>=0&&f.count<=MAX_ROWS,'SOURCE_PARTITION_FIELD_INVALID');entries.set(f.key,{count:f.count,rows:new Map()});}
 const byHash=new Map();
 for(const c of plan.chunks){check(c?.schema==='atasst-source-chunk-v2-candidate'&&sha(c.sha256)&&!byHash.has(c.sha256)&&typeof c.payload_json==='string'&&bytes(c.payload_json)<=LIMIT&&await hash(c.payload_json)===c.sha256,'SOURCE_PARTITION_CHUNK_INVALID');byHash.set(c.sha256,c);}
 const used=new Set();
 for(const e of m.index){
  const target=entries.get(e.key),c=byHash.get(e.sha256);
  check(target&&c&&!used.has(e.sha256),'SOURCE_PARTITION_INDEX_INVALID');used.add(e.sha256);
  const x=JSON.parse(c.payload_json);
  check(x.key===e.key&&x.period===e.period&&Array.isArray(x.rows)&&x.rows.length===e.count,'SOURCE_PARTITION_INDEX_MISMATCH');
  for(const r of x.rows){
   check(Number.isSafeInteger(r.position)&&r.position>=0&&r.position<target.count&&!target.rows.has(r.position)&&(dated.has(e.key)?date(r.row?.date)&&r.row.date.slice(0,7)===e.period:e.period==='base'),'SOURCE_PARTITION_POSITION');
   target.rows.set(r.position,r.row);
  }
 }
 const result={...metadata};
 for(const [key,v] of entries){check(v.rows.size===v.count,'SOURCE_PARTITION_INVENTORY_GAP');result[key]=Array.from({length:v.count},(_,i)=>v.rows.get(i));}
 validate(result);check(await hash(canon(result))===m.logical_sha256,'SOURCE_PARTITION_LOGICAL_DIGEST');
 return result;
}
export async function planLegacySourcePartition({raw,pointer,inventory,confirmed=false}){
 check(confirmed===true&&Array.isArray(inventory)&&inventory.length===0,'SOURCE_PARTITION_EMPTY_TARGET_REQUIRED');
 check(pointer?.sha256===raw?.sha256&&Number.isSafeInteger(pointer.revision)&&pointer.revision>=1,'SOURCE_PARTITION_POINTER_MISMATCH');
 const source=await globalThis.AtRealSource103.decode(raw),layout=await layoutSourcePartition(source);
 check(eq(await reconstructSourcePartition(layout),source),'SOURCE_PARTITION_RECONSTRUCTION');
 return {...layout,legacyRaw:{schema:raw.schema,sha256:raw.sha256,payload_json:raw.payload_json},legacyRevision:pointer.revision,requiresVerifiedEmptyTarget:true,activationAllowed:false};
}
export async function verifyLegacySourcePartition(plan,inventory){
 check(plan?.requiresVerifiedEmptyTarget===true&&Array.isArray(inventory),'SOURCE_PARTITION_PLAN_INVALID');
 const source=await globalThis.AtRealSource103.decode(plan.legacyRaw),rebuilt=await reconstructSourcePartition({...plan,chunks:inventory});
 check(eq(source,rebuilt),'SOURCE_PARTITION_LEGACY_MISMATCH');
 return {verified:true,counts:Object.fromEntries(fields.map(k=>[k,source[k]?.length??0])),activationAllowed:false};
}
