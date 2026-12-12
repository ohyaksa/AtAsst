import test from 'node:test';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {managedBackupReadPlan} from './managed-backup-read-rules.mjs';
import {prepareManagedRecoveryPlanLab} from '../../atasst-managed-recovery-plan-candidate.mjs';
const hash=s=>createHash('sha256').update(s).digest('hex'),schema='atasst-firestore-archive-lab-v1',time=['timestamp','1797033600',0],int=n=>['int64',String(n)];
const type=x=>Array.isArray(x)?x:x===null?['null']:typeof x==='boolean'?['bool',x]:typeof x==='number'?int(x):['string',x];
const doc=(path,v)=>({path,value:['map',Object.keys(v).sort().map(k=>[k,type(v[k])])]});
const source=JSON.stringify({schema:'atasst-private-source-v1'}),sh=hash(source),talk=JSON.stringify({schema:'atasst-public-talk-v1'}),th=hash(talk),cat='a'.repeat(64);
const fixture=[
 doc('sourceImportState/current',{sha256:sh,revision:2}),doc('sourceImportBatches/'+sh,{schema:'atasst-private-source-v1',sha256:sh,payload_json:source}),
 doc('publicTalkState/current',{sha256:th,revision:3,source_sha256:sh,source_revision:2,catalog_sha256:cat}),doc('publicTalkVersionBatches/'+th,{schema:'atasst-public-talk-v1',sha256:th,payload_json:talk,catalog_sha256:cat}),doc('publicTalkCatalogAnchor/current',{schema:'atasst-public-talk-catalog-anchor-v1',sha256:cat}),
 doc('people/p1',{person_id:'p1',user_account_uid:'u1',is_active:true}),doc('userAccounts/u1',{person_id:'p1',role:'MASTER_ADMIN',account_status:'ACTIVE'}),
 doc('sparkSourceActivity/current',{schema:'atasst-spark-source-activity-v1',active_meeting_id:null,active_revision_id:null,version:0}),
 doc('phonePreparationAuthority/current',{job:'job1',count:1}),doc('phonePreparationState/bootstrap',{job:'job1',next:1,ready:true}),doc('phonePreparationPlans/job1/steps/0',{synthetic:true}),
 doc('maintenanceFence/current',{schema:'atasst-maintenance-fence-v1',phase:'BACKUP',version:3,jobId:'backup1',actorUid:'u1',updatedAt:time}),
 doc('attendanceMeetings/m1',{synthetic:true}),doc('attendanceMeetings/m1/attendanceRevisions/r1',{state:'CLOSED'}),doc('attendanceMeetings/m1/attendanceRevisions/r1/modeObservations/mode2/items/p1',{count:1}),
 doc('demoAdminGroupPolicies/g1',{synthetic:true})];
function parsed(rows=fixture){const documents=[...rows].sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0),counts={};for(const d of documents){const k=d.path.split('/')[0];counts[k]=(counts[k]??0)+1;}const manifest={schema,source_project:'demo-atasst-draft-010',document_count:documents.length,collection_counts:counts,scope:'firestore-documents-only',auth_credentials_included:false},payload_json=JSON.stringify({manifest,documents});return {verified:true,specVersion:'3.2',operationalRestoreAllowed:false,manifest,archive:{schema,sha256:hash(payload_json),payload_json}};}
const options={readPlan:managedBackupReadPlan(),targetProject:'demo-atasst-recovery-plan',confirmed:true,batchSize:2},plan=(p=parsed(),more={})=>prepareManagedRecoveryPlanLab({...options,parsed:p,...more});
test('REST int64 readiness, deterministic bounded plan and deferred authority, captured lock never replayed',async()=>{
 const file=parsed(),a=await plan(file),b=await plan(file);
 assert.equal(a.localPlanVerified,true,JSON.stringify(a.blockers));assert.equal(a.planSha,b.planSha);
 assert.equal(a.writes,0);assert.equal(a.operationalRestoreAllowed,false);assert.equal(a.targetEmptyVerified,false);assert.equal(a.activationAllowed,false);
 assert.equal(a.counts.fenceEvidence,1);assert.equal(a.counts.authorityDeferred,2);
 const records=a.batches.flatMap(x=>x.rows);assert.equal(records.length,fixture.length-1);assert.ok(records.every(x=>x.path!=='maintenanceFence/current'));
 for(const batch of a.batches){assert.ok(batch.count<=2);assert.equal(batch.sha256,hash(JSON.stringify(batch.rows)));}
 const stages=a.batches.map(x=>x.stage);assert.ok(stages.lastIndexOf('DATA_CREATE_ONLY')<stages.indexOf('POINTER_CREATE_ONLY'));assert.ok(stages.lastIndexOf('POINTER_CREATE_ONLY')<stages.indexOf('AUTHORITY_REVIEW_ONLY'));
 assert.equal(file.archive.payload_json,parsed().archive.payload_json);
 console.log('RECOVERY_LOCAL_PLAN '+JSON.stringify({docs:a.planHeader.documentCount,counts:a.counts,batches:a.batches.length,liveRestoreAllowed:a.operationalRestoreAllowed}));
});
test('reject unsafe target, corrupt file, unknown path, missing authority anchor, and in-progress maintenance',async()=>{
 await assert.rejects(plan(parsed(),{targetProject:'atasst-auth-test-2026'}),/DEMO_CONFIRMATION/);
 await assert.rejects(plan(parsed(),{targetProject:'demo-atasst-draft-010'}),/SOURCE_TARGET_SAME/);
 const f=parsed();f.archive.payload_json+=' ';await assert.rejects(plan(f),/HASH_OR_CAPACITY/);
 const bad=await plan(parsed([...fixture,doc('unknown/x',{synthetic:true})]));assert.ok(bad.blockers.includes('MANAGED_PATH_CLOSURE'));assert.equal(bad.batches.length,0);
 const missing=await plan(parsed(fixture.filter(x=>x.path!=='phonePreparationAuthority/current')));assert.ok(missing.blockers.includes('MANAGED_PATH_CLOSURE'));
 const locked=await plan(parsed(fixture.map(x=>x.path==='maintenanceFence/current'?doc(x.path,{schema:'atasst-maintenance-fence-v1',phase:'APPLYING',version:3,jobId:'maintenance1',actorUid:'u1',updatedAt:time}):x)));assert.ok(locked.blockers.includes('FENCE_UNSAFE'));
 await assert.rejects(plan(parsed(),{stillCurrent:()=>false}),/SESSION_CHANGED/);
});

test('idle activity requires both typed nulls and exact schema; active or missing fields remain blocked',async()=>{
 const file=parsed(),activity=JSON.parse(file.archive.payload_json).documents.find(d=>d.path==='sparkSourceActivity/current');
 assert.deepEqual(activity.value,['map',[['active_meeting_id',['null']],['active_revision_id',['null']],['schema',['string','spark-source-activity-v1']],['version',int(0)]]]);
 const out=await plan(file);assert.equal(out.readiness.checks.find(c=>c.key==='activity').status,'VERIFIED');
 for(const data of [{schema:'spark-source-activity-v1',active_meeting_id:'m1',active_revision_id:'r1',version:1},{schema:'spark-source-activity-v1',active_meeting_id:null,version:1},{schema:'wrong',active_meeting_id:null,active_revision_id:null,version:0}]){
  const x=await plan(parsed(fixture.map(d=>d.path===activity.path?doc(d.path,data):d)));
  assert.ok(x.blockers.includes('activity'));assert.equal(x.batches.length,0);
 }
});
