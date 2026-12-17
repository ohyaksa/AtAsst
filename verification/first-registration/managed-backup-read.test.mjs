import test from 'node:test';import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(new URL('../attendance-draft-010/package.json',import.meta.url));
const {initializeTestEnvironment,assertFails}=require('@firebase/rules-unit-testing'),sdk=require('firebase/firestore');
import {managedBackupReadPlan,managedBackupReadRules} from './managed-backup-read-rules.mjs';
import {managedBackupFenceRules} from './managed-backup-fence-rules.mjs';
import {createManagedBackupFenceCandidate} from '../../atasst-managed-backup-fence-candidate.mjs';
const project='demo-atasst-draft-010';
test('backup read grants are exact paths, bounded lists, no new writes or recursive wildcard',()=>{
 const plan=managedBackupReadPlan(),a=managedBackupFenceRules(),b=managedBackupReadRules();
 const writes=s=>[...s.matchAll(/\ballow\s+([a-z,\s]+):\s*if\s+([^;]+);/g)].filter(m=>m[1].split(',').some(v=>['create','update','delete','write'].includes(v.trim()))).map(m=>m[0]);
 assert.deepEqual(writes(b),writes(a));
 assert.equal(plan.length,69);assert.equal(plan.filter(x=>x.path==='sourceImportState/current')[0].list,false);
 assert.ok(plan.some(x=>x.path==='demoAdminGroupPolicies/*'&&x.list));
 assert.ok(plan.every(x=>!x.path.includes('**')));
 assert.equal((b.match(/=\*\*/g)||[]).length,(a.match(/=\*\*/g)||[]).length);
 console.log('BACKUP_EXACT_READ_PATHS '+plan.length);
});
test('only active owning MASTER reads known paths; unknown path and group wildcard denied; lock release revokes added access',async()=>{
 if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.ATASST_DRAFT_CONFIRM!==project)throw Error('DEMO_ONLY');
 const env=await initializeTestEnvironment({projectId:project,firestore:{host:'127.0.0.1',port:8080,rules:managedBackupReadRules()}});
 try{
 await env.withSecurityRulesDisabled(async c=>{const d=c.firestore(),batch=sdk.writeBatch(d),set=(p,v)=>batch.set(sdk.doc(d,p),v);
 for(const [u,p,role,status] of [['u1','p1','MASTER_ADMIN','ACTIVE'],['u2','p2','MASTER_ADMIN','ACTIVE'],['u3','p3','ADMIN','ACTIVE']]){set('userAccounts/'+u,{person_id:p,role,account_status:status});set('people/'+p,{person_id:p,display_name:'synthetic',is_active:true,user_account_uid:u});}
 set('sparkSourceActivity/current',{schema:'spark-source-activity-v1',version:0,active_meeting_id:null,active_revision_id:null});
 set('phonePreparationState/bootstrap',{job:'fixture',ready:true,next:1});
 set('demoAdminGroupPolicies/g1',{attendance_read:'ALLOW'});set('demoAdminPersonalPolicies/u3',{attendance_read:'UNSET'});
 set('attendanceParticipants/missing/groupMemberships/m1',{person_id:'missing',group_id:'g1'});
 set('excelReferenceLab/current/sourceSegments/s1',{body:'synthetic'});
 set('unexpected/x/groupMemberships/m1',{private:'outside managed scope'});
 set('unexpected/x',{private:'outside managed scope'});
 set('sourceImportState/unmanaged',{private:'outside singleton contract'});await batch.commit();});
 const db=u=>env.authenticatedContext(u,{firebase:{sign_in_provider:'google.com'},auth_time:Math.floor(Date.now()/1000)}).firestore();
 const d=db('u1'),other=db('u2'),admin=db('u3'),guest=env.unauthenticatedContext().firestore();
 const client=createManagedBackupFenceCandidate({db:d,sdk,session:()=>({uid:'u1',same:()=>true}),enabled:true});
 const get=(d,p)=>sdk.getDocFromServer(sdk.doc(d,p)),list=(d,p,n=100)=>sdk.getDocsFromServer(sdk.query(sdk.collection(d,p),sdk.limit(n)));
 await assertFails(list(d,'demoAdminGroupPolicies'));
 const lock=await client.acquire('backup-read',{confirmed:true});
 assert.equal((await list(d,'demoAdminGroupPolicies')).size,1);assert.equal((await list(d,'demoAdminPersonalPolicies')).size,1);
 assert.equal((await list(d,'people')).size,3);assert.equal((await list(d,'attendanceParticipants/missing/groupMemberships')).size,1);
 assert.equal((await list(d,'excelReferenceLab/current/sourceSegments')).size,1);
 await assertFails(list(d,'people',101));
 await assertFails(sdk.getDocsFromServer(sdk.collection(d,'demoAdminGroupPolicies')));
 for(const actor of [other,admin,guest])await assertFails(list(actor,'demoAdminGroupPolicies'));
 await assertFails(get(d,'unexpected/x'));await assertFails(get(d,'unexpected/x/groupMemberships/m1'));await assertFails(get(d,'sourceImportState/unmanaged'));
 await assertFails(sdk.getDocsFromServer(sdk.query(sdk.collectionGroup(d,'groupMemberships'),sdk.limit(100))));
 await assertFails(sdk.updateDoc(sdk.doc(d,'demoAdminGroupPolicies/g1'),{attendance_read:'DENY'}));
 // Revocation is checked by Rules on each page, not only when acquiring.
 await env.withSecurityRulesDisabled(c=>sdk.updateDoc(sdk.doc(c.firestore(),'userAccounts/u1'),{account_status:'SUSPENDED'}));
 await assertFails(list(d,'demoAdminGroupPolicies'));
 await env.withSecurityRulesDisabled(c=>sdk.updateDoc(sdk.doc(c.firestore(),'userAccounts/u1'),{account_status:'ACTIVE'}));
 await client.release({...lock,confirmed:true});
 await assertFails(list(d,'demoAdminGroupPolicies'));
 console.log('BACKUP_READ_OWNER_ONLY_PASS; GLOBAL_GROUP_QUERY_DENIED_BY_DESIGN');
 }finally{await env.cleanup();}
});
