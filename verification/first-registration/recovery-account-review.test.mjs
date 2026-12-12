import test from 'node:test';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';import {createRequire} from 'node:module';
import {managedBackupReadPlan} from './managed-backup-read-rules.mjs';
import {prepareRecoveryTicketPacketLab} from '../../atasst-managed-recovery-ticket-candidate.mjs';
import {reviewRecoveryAccountsLab} from '../../server/recovery-account-review-candidate.mjs';
import {classifyFirstMasterMapping,prepareFirstMasterRecoveryReviewLab} from '../../server/first-master-recovery-review-candidate.mjs';
const require=createRequire(new URL('../attendance-draft-010/package.json',import.meta.url));
const {initializeApp,deleteApp}=require('firebase-admin/app'),{getAuth}=require('firebase-admin/auth'),{getFirestore}=require('firebase-admin/firestore');
const project='demo-atasst-recovery-authority',root='projects/'+project+'/databases/(default)/documents',api='http://127.0.0.1:8080/v1/';
const hash=s=>createHash('sha256').update(s).digest('hex'),schema='atasst-firestore-archive-lab-v1';
const typed=x=>x===null?['null']:typeof x==='number'?['int64',String(x)]:typeof x==='boolean'?['bool',x]:['string',x],row=(path,v)=>({path,value:['map',Object.keys(v).sort().map(k=>[k,typed(v[k])])]});
const source=JSON.stringify({schema:'atasst-private-source-v1'}),sh=hash(source),talk=JSON.stringify({schema:'atasst-public-talk-v1'}),th=hash(talk),cat='a'.repeat(64);
function parsed(masterUid,otherUid){
 const docs=[
 row('sourceImportState/current',{sha256:sh,revision:1}),row('sourceImportBatches/'+sh,{sha256:sh,schema:'atasst-private-source-v1',payload_json:source}),
 row('publicTalkState/current',{sha256:th,revision:1,source_sha256:sh,source_revision:1,catalog_sha256:cat}),row('publicTalkVersionBatches/'+th,{sha256:th,schema:'atasst-public-talk-v1',payload_json:talk,catalog_sha256:cat}),row('publicTalkCatalogAnchor/current',{schema:'atasst-public-talk-catalog-anchor-v1',sha256:cat}),
 row('people/p1',{person_id:'p1',is_active:true,user_account_uid:masterUid}),row('userAccounts/'+masterUid,{role:'MASTER_ADMIN',account_status:'ACTIVE',person_id:'p1'}),
 row('people/p2',{person_id:'p2',is_active:true,user_account_uid:otherUid}),row('userAccounts/'+otherUid,{role:'ADMIN',account_status:'SUSPENDED',person_id:'p2'}),
 row('people/p3',{person_id:'p3',is_active:true,user_account_uid:'missing-old-uid'}),row('userAccounts/missing-old-uid',{role:'ADMIN',account_status:'ACTIVE',person_id:'p3'}),
 row('sparkSourceActivity/current',{schema:'spark-source-activity-v1',active_meeting_id:null,active_revision_id:null,version:0}),
 row('phonePreparationAuthority/current',{job:'job1',count:1}),row('phonePreparationState/bootstrap',{job:'job1',next:1,ready:true}),row('phonePreparationPlans/job1/steps/0',{synthetic:true})
 ].sort((a,b)=>a.path<b.path?-1:1);
 const counts={};for(const d of docs){const k=d.path.split('/')[0];counts[k]=(counts[k]??0)+1;}
 const manifest={schema,source_project:'demo-atasst-draft-010',document_count:docs.length,collection_counts:counts,scope:'firestore-documents-only',auth_credentials_included:false},payload_json=JSON.stringify({manifest,documents:docs});
 return {verified:true,specVersion:'3.2',operationalRestoreAllowed:false,manifest,archive:{schema,sha256:hash(payload_json),payload_json}};
}
test('actual isolated Auth inventory: UID present is not proof, missing/disabled/provider conflict remain pending',async()=>{
 if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.FIREBASE_AUTH_EMULATOR_HOST!=='127.0.0.1:9099'||process.env.ATASST_DRAFT_CONFIRM!==project)throw Error('DEMO_ONLY');
 const app=initializeApp({projectId:project},'recovery-account-review-lab'),db=getFirestore(app),auth=getAuth(app);
 try{
 const email='synthetic-master@example.invalid';
 const res=await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=demo-only-key',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({requestUri:'http://localhost',postBody:new URLSearchParams({providerId:'google.com',id_token:JSON.stringify({sub:email,email,email_verified:true,name:'Synthetic'})}).toString(),returnSecureToken:true})});
 assert.equal(res.status,200);const login=await res.json(),master=login.localId;
 const admin=await auth.createUser({uid:'synthetic-admin',email:'synthetic-admin@example.invalid',password:'test-only-123',disabled:true});
 await auth.createUser({uid:'extra-uid',email:'extra@example.invalid',password:'test-only-123'});
 const now=Math.floor(Date.now()/1000),ticketOptions={planOptions:{parsed:parsed(master,admin.uid),readPlan:managedBackupReadPlan(),targetProject:project},ownerUid:master,minAuthTime:now-60,expiresAt:new Date(Date.now()+240000).toISOString(),confirmed:true};
 const packet=await prepareRecoveryTicketPacketLab(ticketOptions),args={db,auth,ticketOptions,confirmed:true,quiescent:true};
 await assert.rejects(reviewRecoveryAccountsLab(args),/INVENTORY_BLOCKED/);
 const checkpoint={...packet.checkpoint,fields:{...packet.checkpoint.fields,next:{integerValue:String(packet.total)},phase:{stringValue:'DATA_VERIFIED_AUTHORITY_PENDING'}}};
 const seed=[packet.authority,checkpoint,...packet.tickets,...packet.tickets.map(t=>({name:t.fields.target.referenceValue,fields:t.fields.payload.mapValue.fields}))];
 const result=await fetch(api+root+':commit',{method:'POST',headers:{Authorization:'Bearer owner','Content-Type':'application/json'},body:JSON.stringify({writes:seed.map(update=>({update,currentDocument:{exists:false}}))})});
 assert.equal(result.status,200,await result.text());
 const review=await reviewRecoveryAccountsLab(args);
 assert.deepEqual(review.counts,{sameUidProviderPresent:1,missingUid:1,providerMismatch:0,disabled:1,archivedSuspended:1,extraAuth:1,activeMasterMetadata:1});
 assert.equal(review.accountRecoveryVerified,false);assert.equal(review.uidMatchIsIdentityProof,false);assert.equal(review.activationAllowed,false);assert.equal(review.writes,0);
 assert.ok(!JSON.stringify(review).includes(email));assert.ok(!JSON.stringify(review).includes(master));
 const mappingArgs={...args,idToken:login.idToken,archivedUid:master};
 const first=await prepareFirstMasterRecoveryReviewLab(mappingArgs);
 assert.equal(first.mappingKind,'RETAIN_UID');assert.equal(first.targetGoogleLoginVerified,true);
 assert.equal(first.archivedIdentityVerified,false);assert.equal(first.activationAllowed,false);assert.equal(first.writes,0);
 assert.ok(!JSON.stringify(first).includes(master));assert.ok(!JSON.stringify(first).includes(login.idToken));
 await assert.rejects(prepareFirstMasterRecoveryReviewLab({...mappingArgs,archivedUid:admin.uid}),/ARCHIVED_LINK/);
 await assert.rejects(prepareFirstMasterRecoveryReviewLab({...mappingArgs,idToken:'invalid-token'}));
 await assert.rejects(prepareFirstMasterRecoveryReviewLab({...mappingArgs,ticketOptions:{...ticketOptions,minAuthTime:now+60}}),/FRESH_OWNER_LOGIN/);
 const archived=JSON.parse(ticketOptions.planOptions.parsed.archive.payload_json).documents;
 const newMapping=classifyFirstMasterMapping({documents:archived,archivedUid:master,targetUid:'new-master-uid'});
 assert.equal(newMapping.mappingKind,'NEW_UID_REVIEW_REQUIRED');assert.equal(newMapping.currentPersonLinkChangeRequired,true);assert.equal(newMapping.historicalUidRewriteAllowed,false);assert.equal(newMapping.activationAllowed,false);
 assert.throws(()=>classifyFirstMasterMapping({documents:archived,archivedUid:master,targetUid:admin.uid}),/UID_COLLISION/);
 console.log('RECOVERY_FIRST_MASTER_REVIEW_PASS '+JSON.stringify({retained:first.mappingKind,newUid:newMapping.mappingKind,targetLogin:first.targetGoogleLoginVerified,archivedIdentity:first.archivedIdentityVerified,activation:false}));
 // Replace the target's synthetic Google account with a same-UID password
 // account. A matching UID alone must not authorize the MASTER.
 await auth.deleteUser(master);await auth.createUser({uid:master,email:'wrong-provider@example.invalid',password:'test-only-456'});
 const conflict=await reviewRecoveryAccountsLab(args);assert.equal(conflict.counts.providerMismatch,1);assert.equal(conflict.counts.sameUidProviderPresent,0);assert.equal(conflict.activationAllowed,false);
 assert.equal((await db.doc('userAccounts/'+master).get()).exists,false);
 console.log('RECOVERY_ACCOUNT_REVIEW_PASS '+JSON.stringify(review.counts));
 }finally{await db.terminate();await deleteApp(app);}
});
