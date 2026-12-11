// Distinct capability probe: known-path listDocuments(showMissing=true).
// Do not repeat failed root listCollectionIds. No real token or live project.
import test from 'node:test';import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {managedBackupReadRules} from './managed-backup-read-rules.mjs';
import {createManagedBackupFenceCandidate} from '../../atasst-managed-backup-fence-candidate.mjs';
const require=createRequire(new URL('../attendance-draft-010/package.json',import.meta.url));
const {initializeTestEnvironment}=require('@firebase/rules-unit-testing'),sdk=require('firebase/firestore'),{createMockUserToken}=require('@firebase/util');
const project='demo-atasst-draft-010',root='http://127.0.0.1:8080/v1/projects/'+project+'/databases/(default)/documents';
test('known-path REST missing-parent capability with actual backup owner Rules',async()=>{
 if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.ATASST_DRAFT_CONFIRM!==project)throw Error('DEMO_ONLY');
 const env=await initializeTestEnvironment({projectId:project,firestore:{host:'127.0.0.1',port:8080,rules:managedBackupReadRules()}});
 const auth=u=>({sub:u,user_id:u,auth_time:Math.floor(Date.now()/1000),firebase:{sign_in_provider:'google.com'}});
 const list=async(u,path,token=null,missing=true)=>{
  const params=new URLSearchParams({pageSize:'1',showMissing:String(missing)});if(token)params.set('pageToken',token);
  const res=await fetch(root+'/'+path+'?'+params,{headers:u?{Authorization:'Bearer '+createMockUserToken(auth(u),project)}:{}});
  return {status:res.status,body:await res.json()};
 };
 try{
 await env.withSecurityRulesDisabled(async c=>{const d=c.firestore(),b=sdk.writeBatch(d),set=(p,v)=>b.set(sdk.doc(d,p),v);
 for(const [u,p] of [['u1','p1'],['u2','p2']]){set('userAccounts/'+u,{person_id:p,role:'MASTER_ADMIN',account_status:'ACTIVE'});set('people/'+p,{person_id:p,display_name:'synthetic',is_active:true,user_account_uid:u});}
 set('sparkSourceActivity/current',{schema:'spark-source-activity-v1',version:0,active_meeting_id:null,active_revision_id:null});
 set('phonePreparationState/bootstrap',{job:'fixture',ready:true,next:1});
 set('attendanceParticipants/a',{display_name:'synthetic',is_active:true});
 set('attendanceParticipants/missing/groupMemberships/m1',{person_id:'missing',group_id:'g1'});
 set('attendanceMeetings/missing/attendanceRevisions/absent/items/p1',{synthetic:true});
 set('unexpected/x/groupMemberships/m1',{private:'outside managed scope'});await b.commit();});
 const d=env.authenticatedContext('u1',auth('u1')).firestore();
 const fence=createManagedBackupFenceCandidate({db:d,sdk,session:()=>({uid:'u1',same:()=>true}),enabled:true});
 const lock=await fence.acquire('backup-missing',{confirmed:true});
 const baseline=await list('u1','attendanceParticipants',null,false);
 const first=await list('u1','attendanceParticipants'),foreign=await list('u2','attendanceParticipants'),guest=await list(null,'attendanceParticipants');
 console.log('BACKUP_MISSING_CAPABILITY '+JSON.stringify({baseline:baseline.status,missing:first.status,foreign:foreign.status,guest:guest.status}));
 assert.ok([401,403].includes(foreign.status));assert.ok([401,403].includes(guest.status));
 assert.equal(baseline.status,200,'BACKUP_REST_KNOWN_LIST_BASELINE');
 assert.equal(first.status,200,'BACKUP_REST_SHOW_MISSING_UNAVAILABLE');
 async function all(path,start=null){const docs=[],seen=new Set();let p=start??await list('u1',path);
  for(let i=0;i<20;i++){assert.equal(p.status,200,'BACKUP_REST_PAGE_DENIED');docs.push(...(p.body.documents??[]));const n=p.body.nextPageToken;if(!n)return docs;assert.ok(!seen.has(n),'BACKUP_REST_CURSOR_REPEAT');seen.add(n);p=await list('u1',path,n);}throw Error('BACKUP_REST_PAGE_CAP');
 }
 const roots=await all('attendanceParticipants',first),name=p=>root.slice(root.indexOf('/v1/')+4)+'/'+p;
 assert.equal(roots.length,2);const missing=roots.find(x=>x.name===name('attendanceParticipants/missing'));
 assert.ok(missing&&!missing.fields&&!missing.createTime&&!missing.updateTime,'BACKUP_REST_MISSING_PARENT_NOT_RETURNED');
 const children=await all('attendanceParticipants/missing/groupMemberships');assert.equal(children.length,1);
 assert.equal(children[0].fields.person_id.stringValue,'missing');
 const meetings=await all('attendanceMeetings');assert.ok(meetings.some(x=>x.name===name('attendanceMeetings/missing')&&!x.fields));
 const revisions=await all('attendanceMeetings/missing/attendanceRevisions');assert.ok(revisions.some(x=>x.name===name('attendanceMeetings/missing/attendanceRevisions/absent')&&!x.fields));
 const items=await all('attendanceMeetings/missing/attendanceRevisions/absent/items');assert.equal(items.length,1);
 assert.ok([401,403].includes((await list('u1','unexpected/x/groupMemberships')).status));
 await fence.release({...lock,confirmed:true});
 assert.ok([401,403].includes((await list('u1','attendanceMeetings/missing/attendanceRevisions/absent/items')).status));
 console.log('BACKUP_KNOWN_PATH_MISSING_PARENT_PASS; PRODUCTION_UNVERIFIED');
 }finally{await env.cleanup();}
});
