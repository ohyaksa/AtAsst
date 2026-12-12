import test from 'node:test';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';import {createRequire} from 'node:module';
import {managedBackupReadPlan} from './managed-backup-read-rules.mjs';
import {recoveryAuthorityLabRules} from './recovery-authority-lab-rules.mjs';
import {prepareRecoveryTicketPacketLab,buildRecoveryRestCommitLab} from '../../atasst-managed-recovery-ticket-candidate.mjs';
const require=createRequire(new URL('../attendance-draft-010/package.json',import.meta.url)),{initializeTestEnvironment}=require('@firebase/rules-unit-testing'),{createMockUserToken}=require('@firebase/util');
const project='demo-atasst-recovery-authority',root='projects/'+project+'/databases/(default)/documents',api='http://127.0.0.1:8080/v1/';
const hash=s=>createHash('sha256').update(s).digest('hex'),schema='atasst-firestore-archive-lab-v1';
const typed=x=>Array.isArray(x)?x:x===null?['null']:typeof x==='number'?['int64',String(x)]:typeof x==='boolean'?['bool',x]:['string',x],row=(path,v)=>({path,value:['map',Object.keys(v).sort().map(k=>[k,typed(v[k])])]});
const source=JSON.stringify({schema:'atasst-private-source-v1'}),sh=hash(source),talk=JSON.stringify({schema:'atasst-public-talk-v1'}),th=hash(talk),cat='a'.repeat(64);
const docs=[
 row('sourceImportState/current',{sha256:sh,revision:1}),row('sourceImportBatches/'+sh,{sha256:sh,schema:'atasst-private-source-v1',payload_json:source}),
 row('publicTalkState/current',{sha256:th,revision:1,source_sha256:sh,source_revision:1,catalog_sha256:cat}),row('publicTalkVersionBatches/'+th,{sha256:th,schema:'atasst-public-talk-v1',payload_json:talk,catalog_sha256:cat}),row('publicTalkCatalogAnchor/current',{schema:'atasst-public-talk-catalog-anchor-v1',sha256:cat}),
 row('people/p1',{person_id:'p1',is_active:true,user_account_uid:'u1',big:['int64','9223372036854775807'],stamp:['timestamp','1700000000',123456000],bytes:['bytes','AAEC'],ref:['reference','people/p1']}),
 row('userAccounts/u1',{role:'MASTER_ADMIN',account_status:'ACTIVE',person_id:'p1'}),
 row('sparkSourceActivity/current',{schema:'spark-source-activity-v1',active_meeting_id:null,active_revision_id:null,version:0}),
 row('phonePreparationAuthority/current',{job:'job1',count:1}),row('phonePreparationState/bootstrap',{job:'job1',next:1,ready:true}),row('phonePreparationPlans/job1/steps/0',{synthetic:true})
].sort((a,b)=>a.path<b.path?-1:1);
const counts={};for(const d of docs){const k=d.path.split('/')[0];counts[k]=(counts[k]??0)+1;}
const manifest={schema,source_project:'demo-atasst-draft-010',document_count:docs.length,collection_counts:counts,scope:'firestore-documents-only',auth_credentials_included:false},payload_json=JSON.stringify({manifest,documents:docs}),parsed={verified:true,specVersion:'3.2',operationalRestoreAllowed:false,manifest,archive:{schema,sha256:hash(payload_json),payload_json}};
const now=Math.floor(Date.now()/1000),options={planOptions:{parsed,readPlan:managedBackupReadPlan(),targetProject:project},ownerUid:'owner',minAuthTime:now-60,expiresAt:new Date(Date.now()+240000).toISOString(),confirmed:true};
const call=async(path,token,body)=>{const res=await fetch(api+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});return {status:res.status,data:await res.json()};};
test('verified typed archive to exact sealed REST tickets and commits in isolated recovery target',async()=>{
 if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.ATASST_DRAFT_CONFIRM!==project)throw Error('DEMO_ONLY');
 const env=await initializeTestEnvironment({projectId:project,firestore:{host:'127.0.0.1',port:8080,rules:recoveryAuthorityLabRules()}});
 try{
 await env.clearFirestore();const packet=await prepareRecoveryTicketPacketLab(options);
 assert.equal(packet.total,10);assert.equal(packet.authorityDeferred,1);assert.equal(packet.operationalRestoreAllowed,false);
 const commit=root+':commit',token=createMockUserToken({sub:'owner',user_id:'owner',auth_time:now,firebase:{sign_in_provider:'google.com'}},project);
 const seed=await call(commit,'owner',{writes:[packet.authority,packet.checkpoint,...packet.tickets].map(update=>({update,currentDocument:{exists:false}}))});
 assert.equal(seed.status,200,JSON.stringify(seed.data));
 // owner bearer above is emulator-only privileged fixture; user token below
 // is evaluated by the actual recovery rules.
 let n=0;
 for(;n<packet.total;n++){
  const request=buildRecoveryRestCommitLab(packet,n),r=await call(commit,token,request);assert.equal(r.status,200,JSON.stringify(r.data));
  if(n===0){const replay=await call(commit,token,request);assert.ok(replay.status!==200);}
 }
 const cp=await call(root+'/recoveryCheckpointLab/current',token);assert.equal(cp.status,200);assert.equal(cp.data.fields.next.integerValue,String(packet.total));
 const p=await call(root+'/people/p1','owner');assert.equal(p.status,200);assert.equal(p.data.fields.big.integerValue,'9223372036854775807');assert.equal(Date.parse(p.data.fields.stamp.timestampValue),Date.parse('2023-11-14T22:13:20.123456Z'));assert.ok(/\.123456(?:000)?Z$/.test(p.data.fields.stamp.timestampValue));assert.equal(p.data.fields.bytes.bytesValue,'AAEC');assert.equal(p.data.fields.ref.referenceValue,root+'/people/p1');
 assert.equal((await call(root+'/userAccounts/u1','owner')).status,404);
 console.log('RECOVERY_TYPED_REST_PASS '+JSON.stringify({documents:n,authorityDeferred:packet.authorityDeferred,operationalActivation:false}));
 }finally{await env.cleanup();}
});
