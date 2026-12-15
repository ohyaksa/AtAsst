import test from 'node:test';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {auditRecoveryUidDependenciesLab} from '../../server/recovery-uid-dependency-candidate.mjs';
const old='synthetic-old-master',next='synthetic-new-master',schema='atasst-firestore-archive-lab-v1';
const value=x=>Array.isArray(x)?x:typeof x==='boolean'?['bool',x]:['string',x];
const doc=(path,v)=>({path,value:['map',Object.keys(v).sort().map(k=>[k,value(v[k])])]});
const rows=[
 doc('people/p1',{person_id:'p1',user_account_uid:old,is_active:true}),
 doc('userAccounts/'+old,{person_id:'p1',role:'MASTER_ADMIN',account_status:'ACTIVE'}),
 doc('phonePreparationReviewers/'+old,{personId:'p1',enabled:true}),
 doc('phonePreparationAuthority/current',{actorUid:old,reviewerUid:old}),
 doc('attendanceMeetings/m1/attendanceRevisions/r1',{state:'CLOSED',updated_by:old}),
 doc('sourceImportBatches/b1',{payload_json:JSON.stringify({old,other:next}),created_by:old}),
 doc('people/p2',{other:['map',[[old,['reference','userAccounts/'+old]]]]}),
 doc('unknown/x',{opaque:['bytes','AAEC'],note:'prefix-'+old})
];
function parsed(input=rows){const documents=[...input].sort((a,b)=>a.path<b.path?-1:1),counts={};for(const d of documents){const k=d.path.split('/')[0];counts[k]=(counts[k]??0)+1;}
 const manifest={schema,source_project:'demo-atasst-draft-010',document_count:documents.length,collection_counts:counts,scope:'firestore-documents-only',auth_credentials_included:false},payload_json=JSON.stringify({manifest,documents});
 return {verified:true,specVersion:'3.2',operationalRestoreAllowed:false,manifest,archive:{schema,sha256:createHash('sha256').update(payload_json).digest('hex'),payload_json}};}
const opts={parsed:parsed(),targetProject:'demo-atasst-recovery-authority',archivedUid:old,targetUid:next,confirmed:true};
test('classify current link, active authority, historical evidence and unknown/opaque UID dependencies without rewriting',async()=>{
 const original=opts.parsed.archive.payload_json,a=await auditRecoveryUidDependenciesLab(opts);
 assert.equal(a.mappingKind,'NEW_UID_REVIEW_REQUIRED');
 assert.deepEqual(a.counts,{CURRENT_PERSON_LINK:1,AUTHORITY_REVIEW:2,WORKFLOW_AUTHORITY_REVIEW:2,HISTORICAL_EVIDENCE_REVIEW:2,UNCLASSIFIED_REVIEW:4});
 assert.equal(a.newUidOccurrences,1);assert.equal(a.opaqueValues,1);assert.equal(a.requiresWorkflowReview,true);assert.equal(a.requiresUnclassifiedReview,true);
 assert.equal(a.activationAllowed,false);assert.equal(a.historicalUidRewriteAllowed,false);assert.equal(a.dependencyClosureVerified,false);assert.equal(a.writes,0);
 assert.equal(opts.parsed.archive.payload_json,original);assert.ok(!JSON.stringify(a).includes(old));assert.ok(!JSON.stringify(a).includes(next));
 const retained=await auditRecoveryUidDependenciesLab({...opts,targetUid:old});assert.equal(retained.mappingKind,'RETAIN_UID');assert.equal(retained.newUidOccurrences,0);
 console.log('RECOVERY_UID_IMPACT_PASS '+JSON.stringify({counts:a.counts,closure:a.dependencyClosureVerified,activation:a.activationAllowed}));
});
test('reject corrupt archive, wrong target, stale session and UID collision',async()=>{
 const bad=parsed();bad.archive.payload_json+=' ';
 await assert.rejects(auditRecoveryUidDependenciesLab({...opts,parsed:bad}));
 await assert.rejects(auditRecoveryUidDependenciesLab({...opts,targetProject:'atasst-auth-test-2026'}),/DEMO_ONLY/);
 await assert.rejects(auditRecoveryUidDependenciesLab({...opts,stillCurrent:()=>false}),/SESSION/);
 await assert.rejects(auditRecoveryUidDependenciesLab({...opts,parsed:parsed([...rows,doc('userAccounts/'+next,{person_id:'p2',role:'ADMIN',account_status:'ACTIVE'})])}),/UID_COLLISION/);
});
