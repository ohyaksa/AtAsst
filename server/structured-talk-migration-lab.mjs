// Real Firestore SDK exercise, strictly isolated in local demo projects.
// Does not modify source, enable structured reads, or authorize production.
import {planTalkPhysicalMigration,verifyTalkPhysicalMigration} from '../public-talk-physical-migration-candidate.mjs';
const check=(v,c)=>{if(!v)throw Error(c)};
const stable=x=>Array.isArray(x)?x.map(stable):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
const same=(a,b)=>JSON.stringify(stable(a))===JSON.stringify(stable(b));
const guard=(db,project)=>check(process.env.FIRESTORE_EMULATOR_HOST==='127.0.0.1:8080'&&process.env.ATASST_DRAFT_CONFIRM==='demo-atasst-draft-010'&&/^demo-atasst-[a-z0-9-]+$/.test(project??'')&&db?.projectId===project,'TALK_MIGRATION_EMULATOR_ONLY');
const roots=['publicTalkTopics','externalSpeakers','publicTalkAssignments','publicTalkHistory'];
async function inventory(db){
 const docs=[];let refs=0;
 async function scan(coll,depth=0){
  check(depth<=4,'MIGRATION_COLLECTION_DEPTH');
  for(const ref of await coll.listDocuments()){
   check(++refs<=10000,'MIGRATION_INVENTORY_LIMIT');
   const snap=await ref.get();if(snap.exists)docs.push({path:ref.path,data:snap.data()});
   for(const child of await ref.listCollections())await scan(child,depth+1);
  }
 }
 for(const r of roots)await scan(db.collection(r));
 return docs.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
}
async function readSource(db){
 return db.runTransaction(async tx=>{
  const [p,t,g,c]=await Promise.all(['sourceImportState/current','publicTalkState/current','sparkSourceActivity/current','publicTalkCatalogAnchor/current'].map(path=>tx.get(db.doc(path))));
  const source=p.data(),pointer=t.data(),gate=g.data(),catalog=c.data();
  check(source?.revision>=1&&pointer?.source_revision===source.revision&&pointer.source_sha256===source.sha256,'MIGRATION_SOURCE_DRIFT');
  check(gate?.schema==='spark-source-activity-v1'&&gate.active_meeting_id===null&&gate.active_revision_id===null,'MIGRATION_ATTENDANCE_ACTIVE');
  check(catalog?.schema==='atasst-public-talk-catalog-anchor-v1'&&catalog.sha256===pointer.catalog_sha256,'MIGRATION_CATALOG_MISSING');
  const [s,b]=await Promise.all([tx.get(db.doc('sourceImportBatches/'+source.sha256)),tx.get(db.doc('publicTalkVersionBatches/'+pointer.sha256))]),sourceRaw=s.data(),raw=b.data();
  check(sourceRaw?.sha256===source.sha256&&raw?.sha256===pointer.sha256,'MIGRATION_RAW_MISSING');
  await globalThis.AtRealSource103.decode(sourceRaw);
  const exact={schema:raw.schema,sha256:raw.sha256,catalog_sha256:raw.catalog_sha256,payload_json:raw.payload_json};
  return {raw:exact,pointer:{schema:pointer.schema,sha256:pointer.sha256,catalog_sha256:pointer.catalog_sha256,revision:pointer.revision,source_sha256:pointer.source_sha256,source_revision:pointer.source_revision},sourceRevision:source.revision,sourceSha:source.sha256,gateVersion:gate.version};
 },{readOnly:true});
}
export async function migrateStructuredTalkLab({sourceDb,targetDb,sourceProject,targetProject,confirmed=false,quiescent=false}){
 guard(sourceDb,sourceProject);guard(targetDb,targetProject);
 check(confirmed===true&&quiescent===true&&sourceProject!==targetProject,'MIGRATION_ISOLATED_CONFIRMATION');
 check((await targetDb.listCollections()).length===0,'MIGRATION_TARGET_NOT_EMPTY');
 const snapshot=await readSource(sourceDb);
 const plan=await planTalkPhysicalMigration({...snapshot,inventory:await inventory(targetDb),confirmed:true});
 let created=0;
 try{
  // create-only. Partial isolated target is never activated or overwritten.
  for(let i=0;i<plan.documents.length;i+=100){
   const rows=plan.documents.slice(i,i+100),batch=targetDb.batch();
   for(const x of rows)batch.create(targetDb.doc(x.path),x.data);
   await batch.commit();created+=rows.length;
  }
  const actual=await inventory(targetDb),verified=await verifyTalkPhysicalMigration(plan,actual);
  check(same(snapshot,await readSource(sourceDb)),'MIGRATION_SOURCE_CHANGED');
  const receipt={schema:'atasst-talk-migration-lab-receipt-v1',...plan.manifest,source_project:sourceProject,target_project:targetProject,document_count:created,verified:true,activation_allowed:false};
  // Preserve exact prior payload in isolated target, not only its hash.
  const b=targetDb.batch();b.create(targetDb.doc('talkMigrationLegacy/'+snapshot.raw.sha256),snapshot.raw);b.create(targetDb.doc('talkMigrationLab/current'),receipt);await b.commit();
  check(same((await targetDb.doc('talkMigrationLab/current').get()).data(),receipt)&&same((await targetDb.doc('talkMigrationLegacy/'+snapshot.raw.sha256).get()).data(),snapshot.raw),'MIGRATION_RECEIPT_READBACK');
  return {receipt,counts:verified.counts,reports:verified.reports};
 }catch(e){throw Object.assign(Error('MIGRATION_INCOMPLETE'),{cause:e,created});}
}
