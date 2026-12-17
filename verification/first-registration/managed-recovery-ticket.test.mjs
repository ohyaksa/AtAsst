import test from 'node:test';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';import {createRequire} from 'node:module';
import {managedBackupReadPlan} from './managed-backup-read-rules.mjs';
import {recoveryAuthorityLabRules} from './recovery-authority-lab-rules.mjs';
import {prepareRecoveryTicketPacketLab,buildRecoveryRestCommitLab} from '../../atasst-managed-recovery-ticket-candidate.mjs';
import {advanceRecoveryRestLab} from '../../atasst-managed-recovery-rest-candidate.mjs';
import {auditRecoveryTargetInventoryLab} from '../../server/recovery-target-inventory-candidate.mjs';
import {revokeRecoveryAuthorityLab} from '../../server/recovery-authority-revocation-candidate.mjs';
import {emergencyStopRecoveryLab} from '../../server/recovery-emergency-stop-candidate.mjs';
const require=createRequire(new URL('../attendance-draft-010/package.json',import.meta.url)),{initializeTestEnvironment}=require('@firebase/rules-unit-testing'),{createMockUserToken}=require('@firebase/util');
const {initializeApp,deleteApp}=require('firebase-admin/app'),{getFirestore}=require('firebase-admin/firestore');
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
test('isolated REST resume and final expected-document typed readback with corruption rejection',async()=>{
 if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.ATASST_DRAFT_CONFIRM!==project)throw Error('DEMO_ONLY');
 const env=await initializeTestEnvironment({projectId:project,firestore:{host:'127.0.0.1',port:8080,rules:recoveryAuthorityLabRules()}});
 const app=initializeApp({projectId:project},'recovery-inventory-lab'),db=getFirestore(app);
 const audit=phase=>auditRecoveryTargetInventoryLab({db,ticketOptions:options,phase,confirmed:true,quiescent:true});
 try{
 await env.clearFirestore();const packet=await prepareRecoveryTicketPacketLab(options);
 const empty=await audit('EMPTY');assert.equal(empty.targetEmptyVerified,true);assert.equal(empty.observedDocuments,0);
 // An orphaned subcollection must be found even when the parent is absent.
 const extraPath=root+'/unexpectedRoot/absent/nested/extra';
 const injected=await call(root+':commit','owner',{writes:[{update:{name:extraPath,fields:{synthetic:{booleanValue:true}}},currentDocument:{exists:false}}]});assert.equal(injected.status,200);
 const occupied=await audit('EMPTY');assert.equal(occupied.targetEmptyVerified,false);assert.equal(occupied.extra,1);assert.ok(occupied.missingParentReferences>=1);
 assert.equal((await call(root+':commit','owner',{writes:[{delete:extraPath}]})).status,200);
 assert.equal(packet.total,10);assert.equal(packet.authorityDeferred,1);assert.equal(packet.operationalRestoreAllowed,false);
 const commit=root+':commit',token=createMockUserToken({sub:'owner',user_id:'owner',auth_time:now,firebase:{sign_in_provider:'google.com'}},project);
 const seed=await call(commit,'owner',{writes:[packet.authority,packet.checkpoint,...packet.tickets].map(update=>({update,currentDocument:{exists:false}}))});
 assert.equal(seed.status,200,JSON.stringify(seed.data));
 // owner bearer above is emulator-only privileged fixture; user token below
 // is evaluated by the actual recovery rules.
 const args={ticketOptions:options,getToken:()=>token,confirmed:true,maxSteps:3};
 const revokeArgs={db,ticketOptions:options,confirmed:true,quiescent:true};
 await assert.rejects(revokeRecoveryAuthorityLab(revokeArgs),/INVENTORY_BLOCKED/);
 assert.equal((await call(root+'/recoveryAuthorityLab/current',token)).data.fields.enabled.booleanValue,true);
 let lost=false,commits=0;
 const interrupted=async(url,init)=>{const response=await fetch(url,init);if(url.endsWith(':commit')&&response.status===200){commits++;if(!lost){lost=true;throw Error('TEST_ACK_LOST_AFTER_COMMIT');}}return response;};
 await assert.rejects(advanceRecoveryRestLab({...args,fetcher:interrupted}),/TEST_ACK_LOST_AFTER_COMMIT/);assert.equal(commits,1);
 await assert.rejects(advanceRecoveryRestLab({...args,verifyReadback:true}),/READBACK_NOT_READY/);
 const early=await call(root+'/people/p1',token);assert.notEqual(early.status,200,'no early readback');
 const afterLoss=await call(root+'/recoveryCheckpointLab/current',token);assert.equal(afterLoss.data.fields.next.integerValue,'1');
 const replay=await call(commit,token,buildRecoveryRestCommitLab(packet,0));assert.notEqual(replay.status,200);
 await assert.rejects(advanceRecoveryRestLab({...args,ticketOptions:{...options,ownerUid:'other'}}),/AUTHORITY_BINDING/);
 await assert.rejects(advanceRecoveryRestLab({...args,stillCurrent:()=>false}),/SESSION_CHANGED/);
 let progress=await advanceRecoveryRestLab(args);assert.equal(progress.startedAt,1);assert.equal(progress.next,4);
 while(!progress.dataWritesAcknowledged)progress=await advanceRecoveryRestLab(args);
 const done=await advanceRecoveryRestLab(args);assert.equal(done.advanced,0);assert.equal(done.next,packet.total);assert.equal(done.activationAllowed,false);
 const n=done.next;
 const complete=await audit('RESTORED');assert.equal(complete.targetInventoryVerified,true,JSON.stringify(complete));assert.equal(complete.expectedDocuments,22);assert.equal(complete.observedDocuments,22);assert.equal(complete.activationAllowed,false);
 const window1=await advanceRecoveryRestLab({...args,verifyReadback:true,maxReadback:4});
 assert.equal(window1.advanced,0);assert.equal(window1.verifiedCount,4);assert.equal(window1.verifiedWindow.start,0);assert.equal(window1.verifiedWindow.endExclusive,4);assert.equal(window1.exactTypedReadbackVerified,false);
 const window2=await advanceRecoveryRestLab({...args,verifyReadback:true,readbackStart:4,maxReadback:6});
 assert.equal(window2.verifiedCount,6);assert.equal(window2.verifiedWindow.endExclusive,packet.total);assert.equal(window2.verifiedWindow.checkpointUpdateTime,window1.verifiedWindow.checkpointUpdateTime);assert.equal(window2.exactTypedReadbackVerified,false);assert.equal(window2.activationAllowed,false);
 await assert.rejects(advanceRecoveryRestLab({...args,verifyReadback:true,readbackStart:packet.total}),/READBACK_RANGE/);
 await assert.rejects(advanceRecoveryRestLab({...args,verifyReadback:true,maxReadback:101}),/VERIFY_FLAG/);
 console.log('RECOVERY_BOUNDED_READBACK_PASS '+JSON.stringify({windows:[window1.verifiedCount,window2.verifiedCount],total:packet.total,activation:false}));
 const verified=await advanceRecoveryRestLab({...args,verifyReadback:true});
 assert.equal(verified.exactTypedReadbackVerified,true);assert.equal(verified.verifiedCount,packet.total);
 assert.equal(verified.targetInventoryVerified,false);assert.equal(verified.activationAllowed,false);
 assert.notEqual((await call(root+'/people',token)).status,200,'no list grant');
 assert.notEqual((await call(root+'/userAccounts/u1',token)).status,200);
 const foreign=createMockUserToken({sub:'other',user_id:'other',auth_time:now,firebase:{sign_in_provider:'google.com'}},project);
 assert.notEqual((await call(root+'/people/p1',foreign)).status,200);
 // Privileged synthetic corruption: a real restored document changes.
 const personTicket=packet.tickets.find(t=>t.fields.target.referenceValue===root+'/people/p1');
 const fields=personTicket.fields.payload.mapValue.fields;
 const mutate=await call(commit,'owner',{writes:[{update:{name:root+'/people/p1',fields:{...fields,big:{integerValue:'9223372036854775806'}}},currentDocument:{exists:true}}]});
 assert.equal(mutate.status,200);
 await assert.rejects(advanceRecoveryRestLab({...args,verifyReadback:true}),/READBACK_MISMATCH/);
 const changed=await audit('RESTORED');assert.equal(changed.targetInventoryVerified,false);assert.equal(changed.changed,1);
 await assert.rejects(revokeRecoveryAuthorityLab(revokeArgs),/INVENTORY_BLOCKED/);
 const restore=await call(commit,'owner',{writes:[{update:{name:root+'/people/p1',fields},currentDocument:{exists:true}}]});assert.equal(restore.status,200);
 // Unexpected authority metadata plus missing business document.
 const personPath=root+'/people/p1',accountPath=root+'/userAccounts/u1';
 const damage=await call(commit,'owner',{writes:[{delete:personPath},{update:{name:accountPath,fields:{role:{stringValue:'MASTER_ADMIN'}}},currentDocument:{exists:false}}]});assert.equal(damage.status,200);
 const broken=await audit('RESTORED');assert.equal(broken.targetInventoryVerified,false);assert.equal(broken.missing,1);assert.equal(broken.extra,1);
 assert.equal((await call(commit,'owner',{writes:[{delete:accountPath},{update:{name:personPath,fields},currentDocument:{exists:false}}]})).status,200);
 console.log('RECOVERY_TARGET_INVENTORY_PASS '+JSON.stringify({expected:complete.expectedDocuments,observed:complete.observedDocuments,orphanDetected:occupied.extra===1,corruptionDetected:changed.changed===1,missingDetected:broken.missing===1,extraAuthorityDetected:broken.extra===1,activation:false}));
 console.log('RECOVERY_EXPECTED_TYPED_READBACK_PASS '+JSON.stringify({verified:verified.verifiedCount,inventoryVerified:verified.targetInventoryVerified}));
 const cp=await call(root+'/recoveryCheckpointLab/current',token);assert.equal(cp.status,200);assert.equal(cp.data.fields.next.integerValue,String(packet.total));
 const p=await call(root+'/people/p1','owner');assert.equal(p.status,200);assert.equal(p.data.fields.big.integerValue,'9223372036854775807');assert.equal(Date.parse(p.data.fields.stamp.timestampValue),Date.parse('2023-11-14T22:13:20.123456Z'));assert.ok(/\.123456(?:000)?Z$/.test(p.data.fields.stamp.timestampValue));assert.equal(p.data.fields.bytes.bytesValue,'AAEC');assert.equal(p.data.fields.ref.referenceValue,root+'/people/p1');
 assert.equal((await call(root+'/userAccounts/u1','owner')).status,404);
 // Positive control before revocation, then the SAME token is denied.
 assert.equal((await call(root+'/people/p1',token)).status,200);
 const clientRevoke=await call(commit,token,{writes:[{update:{name:packet.authority.name,fields:{enabled:{booleanValue:false}}},updateMask:{fieldPaths:['enabled']}}]});assert.notEqual(clientRevoke.status,200);
 const revoked=await revokeRecoveryAuthorityLab(revokeArgs);assert.equal(revoked.recoveryAuthorityRevoked,true);assert.equal(revoked.writes,1);assert.equal(revoked.activationAllowed,false);
 for(const path of ['people/p1','recoveryAuthorityLab/current','recoveryCheckpointLab/current','recoveryTicketsLab/0'])assert.equal((await call(root+'/'+path,token)).status,403,path);
 const clientEnable=await call(commit,token,{writes:[{update:{name:packet.authority.name,fields:{enabled:{booleanValue:true}}},updateMask:{fieldPaths:['enabled']}}]});assert.equal(clientEnable.status,403);
 const resumed=await revokeRecoveryAuthorityLab(revokeArgs);assert.equal(resumed.replayed,true);assert.equal(resumed.writes,0);
 const finalAudit=await audit('REVOKED');assert.equal(finalAudit.targetInventoryVerified,true);assert.equal(finalAudit.observedDocuments,22);
 console.log('RECOVERY_AUTHORITY_REVOCATION_PASS '+JSON.stringify({verified:revoked.inventoryVerified,oldSessionDenied:true,idempotent:resumed.replayed,activation:false}));
 console.log('RECOVERY_REST_RESUME_PASS '+JSON.stringify({documents:n,authorityDeferred:packet.authorityDeferred,operationalActivation:false}));
 // Independent partial recovery emergency test. No full restore repeated.
 await env.clearFirestore();
 assert.equal((await call(commit,'owner',{writes:[packet.authority,packet.checkpoint,...packet.tickets].map(update=>({update,currentDocument:{exists:false}}))})).status,200);
 assert.equal((await call(commit,token,buildRecoveryRestCommitLab(packet,0))).status,200);
 const stopArgs={db,archiveSha:packet.archiveSha,planSha:packet.planSha,reason:'DATA_MISMATCH',confirmed:true};
 await assert.rejects(emergencyStopRecoveryLab({...stopArgs,planSha:'b'.repeat(64)}),/STOP_BINDING/);
 assert.equal((await call(root+'/recoveryCheckpointLab/current',token)).data.fields.next.integerValue,'1');
 // Stop does not require the archive, complete inventory or valid cursor.
 const stopped=await emergencyStopRecoveryLab(stopArgs);assert.equal(stopped.stopped,true);assert.equal(stopped.writes,2);assert.equal(stopped.activationAllowed,false);
 assert.equal((await call(commit,token,buildRecoveryRestCommitLab(packet,1))).status,403);
 assert.equal((await call(root+'/recoveryCheckpointLab/current',token)).status,403);
 const firstDoc=packet.tickets[0].fields.target.referenceValue;
 assert.equal((await call(firstDoc,'owner')).status,200);
 assert.equal((await call(root+'/recoveryCheckpointLab/current','owner')).data.fields.next.integerValue,'1');
 assert.equal((await call(root+'/recoveryEmergencyStopLab/current','owner')).status,200);
 assert.equal((await emergencyStopRecoveryLab(stopArgs)).writes,0);
 await assert.rejects(emergencyStopRecoveryLab({...stopArgs,reason:'OPERATOR_STOP'}),/MARKER_CONFLICT/);
 await assert.rejects(revokeRecoveryAuthorityLab(revokeArgs),/INVENTORY_BLOCKED/);
 console.log('RECOVERY_EMERGENCY_STOP_PASS '+JSON.stringify({partialCursor:1,oldSessionDenied:true,dataPreserved:true,idempotent:true,activation:false}));
 }finally{await db.terminate();await deleteApp(app);await env.cleanup();}
});
