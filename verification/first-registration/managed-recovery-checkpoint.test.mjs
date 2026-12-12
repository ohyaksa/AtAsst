import test from 'node:test';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {managedBackupReadPlan} from './managed-backup-read-rules.mjs';
import {advanceManagedRecoverySimulation} from '../../atasst-managed-recovery-checkpoint-candidate.mjs';
const hash=s=>createHash('sha256').update(s).digest('hex'),schema='atasst-firestore-archive-lab-v1';
const typed=x=>x===null?['null']:typeof x==='number'?['int64',String(x)]:typeof x==='boolean'?['bool',x]:['string',x],row=(path,v)=>({path,value:['map',Object.keys(v).sort().map(k=>[k,typed(v[k])])]});
const source=JSON.stringify({schema:'atasst-private-source-v1'}),sh=hash(source),talk=JSON.stringify({schema:'atasst-public-talk-v1'}),th=hash(talk),cat='a'.repeat(64);
const docs=[
 row('sourceImportState/current',{sha256:sh,revision:1}),row('sourceImportBatches/'+sh,{sha256:sh,schema:'atasst-private-source-v1',payload_json:source}),
 row('publicTalkState/current',{sha256:th,revision:1,source_sha256:sh,source_revision:1,catalog_sha256:cat}),row('publicTalkVersionBatches/'+th,{sha256:th,schema:'atasst-public-talk-v1',payload_json:talk,catalog_sha256:cat}),row('publicTalkCatalogAnchor/current',{schema:'atasst-public-talk-catalog-anchor-v1',sha256:cat}),
 row('people/p1',{person_id:'p1',is_active:true,user_account_uid:'u1'}),row('userAccounts/u1',{role:'MASTER_ADMIN',account_status:'ACTIVE',person_id:'p1'}),
 row('sparkSourceActivity/current',{schema:'spark-source-activity-v1',active_meeting_id:null,active_revision_id:null,version:0}),
 row('phonePreparationAuthority/current',{job:'job1',count:1}),row('phonePreparationState/bootstrap',{job:'job1',next:1,ready:true}),row('phonePreparationPlans/job1/steps/0',{synthetic:true})
].sort((a,b)=>a.path<b.path?-1:1);
const counts={};for(const d of docs){const k=d.path.split('/')[0];counts[k]=(counts[k]??0)+1;}
const manifest={schema,source_project:'demo-atasst-draft-010',document_count:docs.length,collection_counts:counts,scope:'firestore-documents-only',auth_credentials_included:false},payload_json=JSON.stringify({manifest,documents:docs}),parsed={verified:true,specVersion:'3.2',operationalRestoreAllowed:false,manifest,archive:{schema,sha256:hash(payload_json),payload_json}};
const projectId='demo-atasst-recovery-checkpoint',planOptions={parsed,readPlan:managedBackupReadPlan(),targetProject:projectId,batchSize:2};
function fixture(){let checkpoint=null,rows=[],lost=false,commits=0;return {kind:'SYNTHETIC_ONLY',projectId,lose:()=>{lost=true},inject:r=>rows.push(r),commits:()=>commits,snapshot:async()=>structuredClone({authoritative:true,checkpoint,rows}),atomicCommit:async({expectedCheckpoint,nextCheckpoint,createOnly})=>{
 assert.deepEqual(expectedCheckpoint,checkpoint);assert.ok(createOnly.every(d=>!rows.some(x=>x.path===d.path)));
 rows.push(...structuredClone(createOnly));checkpoint=structuredClone(nextCheckpoint);commits++;
 if(lost){lost=false;throw Error('SIMULATED_ACK_LOST');}
 }};}
const run=(adapter,extra={})=>advanceManagedRecoverySimulation({adapter,planOptions,confirmed:true,maxBatches:1,...extra});
test('lost acknowledgement resumes from authoritative cursor without overwrite or authority activation',async()=>{
 const a=fixture();a.lose();await assert.rejects(run(a),/ACK_LOST/);assert.equal(a.commits(),1);
 let out=await run(a);assert.equal(out.next,2);assert.equal(a.commits(),2);
 while(!out.dataPhaseComplete)out=await run(a);
 const end=await a.snapshot();assert.equal(end.rows.length,docs.length-1);assert.ok(end.rows.every(d=>!d.path.startsWith('userAccounts/')));
 assert.equal(out.authorityDeferred,1);assert.equal(out.operationalWrites,0);assert.equal(out.activationAllowed,false);
 const n=a.commits();assert.equal((await run(a)).advanced,0);assert.equal(a.commits(),n);
 console.log('RECOVERY_CHECKPOINT_SIMULATION '+JSON.stringify({batches:out.total,docs:out.verifiedDataCount,authorityDeferred:out.authorityDeferred}));
});
test('occupied target, drift, changed plan or interrupted session block before further commit',async()=>{
 const a=fixture();a.inject(row('people/existing',{synthetic:true}));await assert.rejects(run(a),/TARGET_NOT_EMPTY/);assert.equal(a.commits(),0);
 const b=fixture();await run(b);b.inject(row('people/unexpected',{synthetic:true}));await assert.rejects(run(b),/READBACK_MISMATCH/);assert.equal(b.commits(),1);
 const c=fixture();await run(c);await assert.rejects(run(c,{planOptions:{...planOptions,batchSize:1}}),/BINDING/);
 await assert.rejects(run(c,{stillCurrent:()=>false}),/SESSION/);assert.equal(c.commits(),1);
 await assert.rejects(run({...c,kind:'LIVE'}),/DEMO_ONLY/);
});
