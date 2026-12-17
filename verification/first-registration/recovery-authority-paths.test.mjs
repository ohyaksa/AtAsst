import test from 'node:test';import assert from 'node:assert/strict';import {createRequire} from 'node:module';
import {recoveryAuthorityLabRules,recoveryAuthorityPaths} from './recovery-authority-lab-rules.mjs';
import {managedBackupReadPlan} from './managed-backup-read-rules.mjs';
import {classifyManagedRecoveryPath} from '../../atasst-managed-recovery-plan-candidate.mjs';
const require=createRequire(new URL('../attendance-draft-010/package.json',import.meta.url));
const {initializeTestEnvironment,assertFails}=require('@firebase/rules-unit-testing'),sdk=require('firebase/firestore');
const project='demo-atasst-recovery-authority',all=managedBackupReadPlan().map(x=>x.path),allowed=recoveryAuthorityPaths();
const excluded=all.filter(p=>!allowed.includes(p));
const concrete=(p,n)=>p.split('/').map((s,i)=>s==='*'?'synthetic'+n+'_'+i:s).join('/');
test('registry-driven scope covers every ordinary path and excludes authority/fence roots',()=>{
 assert.equal(all.length,69);
 assert.equal(allowed.length+excluded.length,all.length);
 assert.ok(excluded.every(p=>['AUTHORITY_REVIEW_ONLY','FENCE_EVIDENCE_ONLY'].includes(classifyManagedRecoveryPath(p))));
 for(const root of ['userAccounts','phonePreparationReviewers','demoAdminGroupPolicies','demoAdminPersonalPolicies','maintenanceFence'])assert.ok(excluded.some(p=>p.split('/')[0]===root),root);
 assert.ok(allowed.some(p=>p==='attendanceMeetings/*/attendanceRevisions/*/modeObservations/*/items/*'));
 assert.equal((recoveryAuthorityLabRules().match(/allow create: if createExact/g)||[]).length,allowed.length);
 console.log('RECOVERY_PATH_SCOPE '+JSON.stringify({registry:all.length,ordinary:allowed.length,deferred:excluded.length}));
});
test('exact write through every permitted pattern, reject deliberately sealed excluded targets',async()=>{
 if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.ATASST_DRAFT_CONFIRM!==project)throw Error('DEMO_ONLY');
 const env=await initializeTestEnvironment({projectId:project,firestore:{host:'127.0.0.1',port:8080,rules:recoveryAuthorityLabRules()}});
 try{
 await env.clearFirestore();
 const now=Math.floor(Date.now()/1000),owner=env.authenticatedContext('owner',{firebase:{sign_in_provider:'google.com'},auth_time:now}).firestore(),h='a'.repeat(64),p='b'.repeat(64);
 const aPath='recoveryAuthorityLab/current',cPath='recoveryCheckpointLab/current';
 const records=allowed.map((path,i)=>({path:concrete(path,i),payload:{synthetic:true,index:i}}));
 assert.equal(new Set(records.map(x=>x.path)).size,records.length);
 const forbidden=[...excluded.map((path,i)=>concrete(path,1000+i)),'unexpected/x','people/p/unknown/x'];
 const total=records.length+1,auth={schema:'atasst-recovery-authority-lab-v1',ownerUid:'owner',sourceProject:'demo-atasst-source',targetProject:project,archiveSha:h,planSha:p,minAuthTime:now-60,enabled:true,total,expiresAt:sdk.Timestamp.fromMillis(Date.now()+240000)};
 const cursor=n=>({schema:'atasst-recovery-authority-cursor-lab-v1',archiveSha:h,planSha:p,next:n,phase:n===total?'DATA_VERIFIED_AUTHORITY_PENDING':'RESTORING'});
 const ref=(d,path)=>sdk.doc(d,path),seed=fn=>env.withSecurityRulesDisabled(c=>fn(c.firestore()));
 const ticket=(d,i,row)=>({schema:'atasst-recovery-ticket-lab-v1',index:i,archiveSha:h,planSha:p,target:ref(d,row.path),payload:row.payload});
 await seed(async d=>{const b=sdk.writeBatch(d);b.set(ref(d,aPath),auth);b.set(ref(d,cPath),cursor(0));for(const [i,r] of records.entries())b.set(ref(d,'recoveryTicketsLab/'+i),ticket(d,i,r));await b.commit();});
 const commit=(r,n)=>{const b=sdk.writeBatch(owner);b.set(ref(owner,r.path),r.payload);b.update(ref(owner,cPath),cursor(n));return b.commit();};
 for(const [i,r] of records.entries())await commit(r,i+1);
 assert.equal((await sdk.getDocFromServer(ref(owner,cPath))).data().next,records.length);
 // Even a maliciously prepared privileged ticket cannot grant writes outside
 // ordinary scope. Test each excluded path against the same next cursor.
 for(const path of forbidden){const r={path,payload:{synthetic:true,index:records.length}};await seed(d=>sdk.setDoc(ref(d,'recoveryTicketsLab/'+records.length),ticket(d,records.length,r)));await assertFails(commit(r,total));}
 assert.equal((await sdk.getDocFromServer(ref(owner,cPath))).data().next,records.length);
 await seed(async d=>{for(const r of records)assert.deepEqual((await sdk.getDocFromServer(ref(d,r.path))).data(),r.payload);for(const path of forbidden)assert.equal((await sdk.getDocFromServer(ref(d,path))).exists(),false);});
 console.log('RECOVERY_ALL_PATHS_LAB_PASS '+JSON.stringify({ordinary:records.length,forbidden:forbidden.length,operationalActivation:false}));
 }finally{await env.cleanup();}
});
