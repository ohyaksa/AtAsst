// Read-only protected reference projection for Spark-only clients. Never write.
import {reconstructSourcePartition} from './source-partition-candidate.mjs';
import {reconstructTalkState} from './public-talk-physical-migration-candidate.mjs';
const check=(x,c)=>{if(!x)throw Error(c)};
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
const rev=x=>Number.isSafeInteger(x)&&x>=1;
const date=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
const stable=x=>Array.isArray(x)?x.map(stable):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
const canon=x=>JSON.stringify(stable(x)),same=(a,b)=>canon(a)===canon(b);
const enc=new TextEncoder(),hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(s))),b=>b.toString(16).padStart(2,'0')).join('');
const keys=['people','vehicles','meeting_dates','appointments','seats','source_files'],dated=new Set(['meeting_dates','appointments']);
const buckets=['manifests','chunks','inventories','originals','sourceSegments','publicTalkTopics','externalSpeakers','publicTalkAssignments','publicTalkHistory'];
export function createDirectReferenceReaderCandidate({db,sdk,session,enabled=false}={}){
 const guard=g=>check(enabled===true&&id(g?.uid)&&g.same(),'REFERENCE_DIRECT_NOT_AUTHORIZED');
 async function read(g,...path){guard(g);const s=await sdk.getDocFromServer(sdk.doc(db,...path));guard(g);check(s.metadata?.fromCache===false&&!s.metadata.hasPendingWrites&&s.exists(),'REFERENCE_DIRECT_UNVERIFIED');return s.data();}
 async function object(g,bucket,key){
  check(buckets.includes(bucket)&&sha(key),'REFERENCE_DIRECT_OBJECT_KEY');
  const data=await read(g,'excelReferenceLab','current',bucket,key),body=data.body;
  check(Object.keys(data).length===1&&typeof body==='string'&&enc.encode(body).length<950000&&await hash(body)===key,'REFERENCE_DIRECT_OBJECT_HASH');
  guard(g);return JSON.parse(body);
 }
 async function many(rows,fn){const result=[];for(let i=0;i<rows.length;i+=16)result.push(...await Promise.all(rows.slice(i,i+16).map(fn)));return result;}
 async function start(pin=null){
  const g=session?.();guard(g);
  if(pin!==null)check(sha(pin.sourceSha)&&rev(pin.sourceRevision)&&rev(pin.talkRevision),'REFERENCE_DIRECT_PIN');
  const headPath=pin===null?['excelReferenceLab','current']:['excelReferenceLab','current','versions',String(pin.talkRevision)];
  const h=await read(g,...headPath);
  if(pin!==null)check(h.sourceSha===pin.sourceSha&&h.sourceRevision===pin.sourceRevision&&h.talkRevision===pin.talkRevision,'REFERENCE_DIRECT_PIN_MISMATCH');
  check(['sourceSha','talkSha','manifest','inventory','original','layout'].every(k=>sha(h[k]))&&rev(h.sourceRevision)&&rev(h.talkRevision),'REFERENCE_DIRECT_HEAD');
  const [m,inventory]=await Promise.all([object(g,'manifests',h.manifest),object(g,'inventories',h.inventory)]);
  check(m?.schema==='atasst-source-partition-v2-candidate'&&Array.isArray(m.index)&&m.index.length<=10000&&Array.isArray(m.fields)&&sha(m.logical_sha256)&&typeof m.metadata_json==='string','REFERENCE_DIRECT_MANIFEST');
  const manifest={...m,index:m.index.map(({object,...e})=>e)};
  check(await hash(canon(manifest))===h.layout,'REFERENCE_DIRECT_LAYOUT');
  const counts=new Map();
  for(const f of m.fields){check(keys.includes(f.key)&&!counts.has(f.key)&&Number.isSafeInteger(f.count)&&f.count>=0&&f.count<=100000,'REFERENCE_DIRECT_FIELD');counts.set(f.key,f.count);}
  check(keys.slice(0,5).every(k=>counts.has(k))&&counts.get('people')>=1&&counts.get('people')<=150&&counts.get('seats')<=300,'REFERENCE_DIRECT_ROSTER');
  const totals=new Map(),used=new Set();
  for(const e of m.index){check(counts.has(e.key)&&sha(e.sha256)&&sha(e.object)&&!used.has(e.sha256)&&Number.isSafeInteger(e.count)&&e.count>0&&(dated.has(e.key)?/^\d{4}-(0[1-9]|1[0-2])$/.test(e.period):e.period==='base'),'REFERENCE_DIRECT_INDEX');used.add(e.sha256);totals.set(e.key,(totals.get(e.key)??0)+e.count);}
  check([...counts].every(([k,v])=>(totals.get(k)??0)===v),'REFERENCE_DIRECT_INVENTORY');
  check(Array.isArray(inventory)&&inventory.length<=10000&&inventory.every(e=>sha(e.object)&&typeof e.path==='string'&&/^(publicTalkTopics\/[1-9]\d*|externalSpeakers\/[A-Za-z0-9_-]{1,120}|publicTalkAssignments\/\d{4}-\d{2}-\d{2}|publicTalkHistory\/\d{4}-\d{2}-\d{2}\/versions\/[1-9]\d*)$/.test(e.path))&&new Set(inventory.map(e=>e.path)).size===inventory.length,'REFERENCE_DIRECT_TALK_INDEX');
  return {g,h,m,manifest,counts,inventory,headPath};
 }
 async function end(x){const again=await read(x.g,...x.headPath);check(same(again,x.h),'REFERENCE_DIRECT_HEAD_CHANGED');guard(x.g);}
 async function chunk(x,e){
  const c=await object(x.g,'chunks',e.object);
  check(c?.schema==='atasst-source-chunk-v2-candidate'&&c.sha256===e.sha256&&typeof c.payload_json==='string'&&enc.encode(c.payload_json).length<=65536&&await hash(c.payload_json)===c.sha256,'REFERENCE_DIRECT_CHUNK');
  return c;
 }
 async function talkDoc(x,e){return {path:e.path,data:await object(x.g,e.path.split('/')[0],e.object)};}
 async function month(period,withBinding=false){
  check(typeof period==='string'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(period),'REFERENCE_DIRECT_MONTH');
  const x=await start(),entries=x.m.index.filter(e=>e.key==='people'||dated.has(e.key)&&e.period===period),chunks=await many(entries,e=>chunk(x,e)),rows=new Map(['people','meeting_dates','appointments'].map(k=>[k,new Map()]));
  for(let i=0;i<entries.length;i++){
   const e=entries[i],p=JSON.parse(chunks[i].payload_json),target=rows.get(e.key);
   check(p.key===e.key&&p.period===e.period&&Array.isArray(p.rows)&&p.rows.length===e.count,'REFERENCE_DIRECT_CHUNK_INDEX');
   for(const v of p.rows){check(Number.isSafeInteger(v.position)&&v.position>=0&&v.position<x.counts.get(e.key)&&!target.has(v.position)&&v.row&&(!dated.has(e.key)||date(v.row.date)&&v.row.date.startsWith(period+'-')),'REFERENCE_DIRECT_POSITION');target.set(v.position,v.row);}
  }
  const get=k=>[...rows.get(k)].sort(([a],[b])=>a-b).map(([,v])=>v);
  const people=get('people'),meeting_dates=get('meeting_dates'),appointments=get('appointments'),personIds=new Set(people.map(p=>p.person_id)),days=new Map(meeting_dates.map(d=>[d.date,d.meeting_type]));
  check(people.length===x.counts.get('people')&&personIds.size===people.length&&people.every(p=>id(p.person_id)&&typeof p.display_name==='string'&&p.display_name.trim())&&days.size===meeting_dates.length&&meeting_dates.every(d=>typeof d.meeting_type==='string'&&d.meeting_type.trim())&&appointments.every(a=>personIds.has(a.person_id)&&days.get(a.date)===a.meeting_type&&typeof a.assignment_text==='string'&&a.assignment_text.trim()),'REFERENCE_DIRECT_MONTH_LINK');
  const chosen=x.inventory.filter(e=>e.path.startsWith('publicTalkAssignments/'+period+'-')),docs=await many(chosen,e=>talkDoc(x,e)),talks=docs.map(d=>{const t=d.data.row;check(d.data.schema==='atasst-public-talk-row-v1'&&Number.isSafeInteger(d.data.sequence)&&d.data.sequence>=0&&date(t?.date)&&d.path==='publicTalkAssignments/'+t.date&&days.has(t.date)&&Number.isSafeInteger(t.topic_number)&&t.topic_number>=1&&t.topic_number<=194&&typeof t.title==='string'&&t.title.trim()&&typeof t.speaker_name==='string'&&t.speaker_name.trim()&&['SCHEDULED','HELD','CANCELLED'].includes(t.status)&&rev(t.revision),'REFERENCE_DIRECT_TALK_ROW');return t;});
  const catalog=new Map(x.inventory.map(e=>[e.path,e]));
  for(const t of talks){const entry=catalog.get('publicTalkTopics/'+t.topic_number);check(entry,'REFERENCE_DIRECT_TOPIC_MISSING');const d=(await talkDoc(x,entry)).data;check(d.schema==='atasst-public-talk-row-v1'&&d.row?.active===true&&d.row.number===t.topic_number&&d.row.title===t.title,'REFERENCE_DIRECT_TOPIC_MISMATCH');}
  await end(x);return {month:period,revision:x.h.sourceRevision,people,meeting_dates,appointments,talks,...(withBinding?{binding:{sourceSha:x.h.sourceSha,sourceRevision:x.h.sourceRevision,talkRevision:x.h.talkRevision,talkSha:x.h.talkSha}}:{})};
 }
 async function loadSnapshot(pin=null){
  const x=await start(pin),chunks=await many(x.m.index,e=>chunk(x,e)),source=await reconstructSourcePartition({manifest:x.manifest,manifest_sha256:x.h.layout,chunks}),original=await object(x.g,'originals',x.h.original);
  check(original?.schema==='atasst-private-source-v1'&&original.sha256===x.h.sourceSha&&Array.isArray(original.parts)&&original.parts.length>=1&&original.parts.length<=128,'REFERENCE_DIRECT_ORIGINAL');
  const parts=await many(original.parts,k=>object(x.g,'sourceSegments',k));check(parts.every(p=>typeof p==='string'),'REFERENCE_DIRECT_SEGMENT');
  const raw={schema:original.schema,sha256:original.sha256,payload_json:parts.join('')};
  const decoded=await globalThis.AtRealSource103.decode(raw,2097152);check(same(source,decoded),'REFERENCE_DIRECT_RECONSTRUCTION');
  const talk=reconstructTalkState(await many(x.inventory,e=>talkDoc(x,e)));
  check(await hash(JSON.stringify(talk))===x.h.talkSha,'REFERENCE_DIRECT_TALK_HASH');await end(x);
  return {source:decoded,talk,sourceState:{data:decoded,raw,revision:x.h.sourceRevision,sha256:x.h.sourceSha},talkRevision:x.h.talkRevision,talkSha:x.h.talkSha};
 }
 return Object.freeze({month,monthWithBinding:period=>month(period,true),load:()=>loadSnapshot(),loadPinned:pin=>{check(pin!==null&&typeof pin==='object','REFERENCE_DIRECT_PIN');return loadSnapshot(pin);}});
}
