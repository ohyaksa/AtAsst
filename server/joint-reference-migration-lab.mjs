// Isolated joint reference migration rehearsal. NEVER a production writer.
import {planLegacySourcePartition,verifyLegacySourcePartition} from '../source-partition-candidate.mjs';
import {planTalkPhysicalMigration,verifyTalkPhysicalMigration} from '../public-talk-physical-migration-candidate.mjs';
const check=(x,c)=>{if(!x)throw Error(c)};
const canonical=x=>Array.isArray(x)?x.map(canonical):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x;
const same=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
const sha=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const SOURCE='demo-atasst-draft-010';
const TARGET='demo-atasst-joint-reference';
function guard(db,target){
 check(process.env.FIRESTORE_EMULATOR_HOST==='127.0.0.1:8080'&&process.env.ATASST_DRAFT_CONFIRM===SOURCE&&db?.projectId===(target?TARGET:SOURCE),'JOINT_MIGRATION_EMULATOR_ONLY');
}
async function inventory(db){
 const docs=[];let seen=0;
 async function visit(coll,depth){
  check(depth<=5,'JOINT_INVENTORY_DEPTH');
  for(const ref of await coll.listDocuments()){
   check(++seen<=20000,'JOINT_INVENTORY_LIMIT');
   const s=await ref.get();if(s.exists)docs.push({path:ref.path,data:s.data()});
   for(const child of await ref.listCollections())await visit(child,depth+1);
  }
 }
 for(const coll of await db.listCollections())await visit(coll,0);
 return docs.sort((a,b)=>a.path.localeCompare(b.path));
}
async function snapshot(db){
 return db.runTransaction(async tx=>{
  const [ps,gs,ts,cs]=await Promise.all(['sourceImportState/current','sparkSourceActivity/current','publicTalkState/current','publicTalkCatalogAnchor/current'].map(p=>tx.get(db.doc(p))));
  const p=ps.data(),g=gs.data(),t=ts.data(),c=cs.data();
  check(sha(p?.sha256)&&Number.isSafeInteger(p.revision)&&p.revision>=1,'JOINT_SOURCE_POINTER');
  check(g?.schema==='spark-source-activity-v1'&&g.active_meeting_id===null&&g.active_revision_id===null&&Number.isSafeInteger(g.version)&&g.version>=0,'JOINT_ATTENDANCE_ACTIVE');
  const raw=(await tx.get(db.doc('sourceImportBatches/'+p.sha256))).data();
  check(raw?.sha256===p.sha256,'JOINT_SOURCE_RAW');
  await globalThis.AtRealSource103.decode(raw);
  const result={pointer:{sha256:p.sha256,revision:p.revision},raw:{schema:raw.schema,sha256:raw.sha256,payload_json:raw.payload_json},activityVersion:g.version,talk:null};
  // No-talk initialization is allowed only for an explicitly absent pointer,
  // absent catalog and no existing public-talk documents. Never infer empty
  // from a failed read, or discard existing orphaned data.
  if(!ts.exists){
   check(!cs.exists,'JOINT_ORPHAN_TALK_CATALOG');
   return result;
  }
  check(t?.schema==='atasst-public-talk-pointer-v1'&&sha(t.sha256)&&t.source_sha256===p.sha256&&t.source_revision===p.revision&&c?.schema==='atasst-public-talk-catalog-anchor-v1'&&c.sha256===t.catalog_sha256,'JOINT_TALK_BINDING');
  const b=(await tx.get(db.doc('publicTalkVersionBatches/'+t.sha256))).data();
  check(b?.sha256===t.sha256&&b.catalog_sha256===t.catalog_sha256,'JOINT_TALK_RAW');
  result.talk={raw:{schema:b.schema,sha256:b.sha256,catalog_sha256:b.catalog_sha256,payload_json:b.payload_json},pointer:{schema:t.schema,sha256:t.sha256,catalog_sha256:t.catalog_sha256,revision:t.revision,source_sha256:t.source_sha256,source_revision:t.source_revision}};
  return result;
 },{readOnly:true});
}
async function noTalkResidue(db,s){
 if(s.talk)return;
 // listDocuments sees orphan parent references as well.
 for(const k of ['publicTalkVersionBatches','publicTalkTopics','externalSpeakers','publicTalkAssignments','publicTalkHistory','publicTalkCommitEvents']){
  check((await db.collection(k).listDocuments()).length===0,'JOINT_ORPHAN_TALK_DATA');
 }
}
export async function migrateJointReferenceLab({sourceDb,targetDb,confirmed=false,quiescent=false}){
 guard(sourceDb,false);guard(targetDb,true);
 check(confirmed===true&&quiescent===true,'JOINT_CONFIRMATION_REQUIRED');
 check((await targetDb.listCollections()).length===0,'JOINT_TARGET_NOT_EMPTY');
 const before=await snapshot(sourceDb);await noTalkResidue(sourceDb,before);
 const source=await planLegacySourcePartition({raw:before.raw,pointer:before.pointer,inventory:[],confirmed:true});
 const talk=before.talk?await planTalkPhysicalMigration({...before.talk,sourceRevision:before.pointer.revision,sourceSha:before.pointer.sha256,inventory:[],confirmed:true}):null;
 const rows=[
  ...source.chunks.map(c=>({path:'sourcePartitionChunks/'+c.sha256,data:c})),
  {path:'sourcePartitionManifests/'+source.manifest_sha256,data:{manifest:source.manifest,manifest_sha256:source.manifest_sha256}},
  {path:'sourcePartitionLegacy/'+before.raw.sha256,data:before.raw},
  ...(talk?[...talk.documents,{path:'talkMigrationLegacy/'+talk.legacyRaw.sha256,data:talk.legacyRaw}]:[])
 ].sort((a,b)=>a.path.localeCompare(b.path));
 check(new Set(rows.map(d=>d.path)).size===rows.length,'JOINT_PATH_COLLISION');
 let created=0;
 try{
  // Write small bounded groups. Never use set/update; partial isolated target
  // after interruption is unusable and may not be retried over automatically.
  let batch=targetDb.batch(),n=0,bytes=0;
  async function flush(){if(n){await batch.commit();created+=n;batch=targetDb.batch();n=0;bytes=0;}}
  for(const x of rows){
   const size=Buffer.byteLength(JSON.stringify(x));
   check(size<=1048576,'JOINT_DOCUMENT_LIMIT');
   if(n>=100||bytes+size>2*1024*1024)await flush();
   batch.create(targetDb.doc(x.path),x.data);n++;bytes+=size;
  }
  await flush();
  const actual=await inventory(targetDb);check(same(actual,rows),'JOINT_INVENTORY_MISMATCH');
  const v=await verifyLegacySourcePartition(source,actual.filter(x=>x.path.startsWith('sourcePartitionChunks/')).map(x=>x.data));
  const tr=talk?await verifyTalkPhysicalMigration(talk,actual.filter(x=>/^(publicTalkTopics|externalSpeakers|publicTalkAssignments|publicTalkHistory)\//.test(x.path))):null;
  check(same(before,await snapshot(sourceDb)),'JOINT_SOURCE_DRIFT');await noTalkResidue(sourceDb,before);
  const receipt={schema:'atasst-joint-reference-lab-receipt-v1',source_sha256:before.raw.sha256,source_revision:before.pointer.revision,source_manifest_sha256:source.manifest_sha256,activity_version:before.activityVersion,talk_present:!!talk,talk_sha256:talk?.legacyRaw.sha256??null,talk_revision:before.talk?.pointer.revision??null,source_counts:v.counts,talk_counts:tr?.counts??null,document_count:created,verified:true,activation_allowed:false};
  const ref=targetDb.doc('jointReferenceMigrationLab/current');await ref.create(receipt);
  check(same((await ref.get()).data(),receipt)&&same(await inventory(targetDb),[...rows,{path:ref.path,data:receipt}].sort((a,b)=>a.path.localeCompare(b.path))),'JOINT_RECEIPT_READBACK');
  return {receipt,reports:tr?.reports??null};
 }catch(e){throw Object.assign(Error('JOINT_MIGRATION_INCOMPLETE'),{cause:e,created});}
}
