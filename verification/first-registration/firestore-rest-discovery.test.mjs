import test from 'node:test';import assert from 'node:assert/strict';import {createRequire} from 'node:module';
const require=createRequire(new URL('../attendance-draft-010/package.json',import.meta.url));
const {initializeTestEnvironment}=require('@firebase/rules-unit-testing'),sdk=require('firebase/firestore');
const {createMockUserToken}=require('@firebase/util');
const project='demo-atasst-draft-010',root='http://127.0.0.1:8080/v1/projects/'+project+'/databases/(default)/documents';
// Capability probe only. Never forward real Firebase ID tokens or contact
// production. Test actual discovery, missing ancestor and unauthorized denial.
const rules=`rules_version = '2'; service cloud.firestore {match /databases/{db}/documents {
 function master(){return request.auth!=null && request.auth.uid=='synthetic-master' && request.auth.token.firebase.sign_in_provider=='google.com';}
 match /{path=**}{allow get,list: if master();allow create,update,delete: if false;}
}}`;
const token=uid=>createMockUserToken({sub:uid,user_id:uid,firebase:{sign_in_provider:'google.com'}},project);
async function rest(uid,path,options={}){
 const result=await fetch(root+path,{...options,headers:{Authorization:'Bearer '+token(uid),'Content-Type':'application/json'}});
 const body=await result.json().catch(()=>null);
 return {status:result.status,body};
}
test('smartphone Firebase ID-token REST discovery capability (synthetic only)',async()=>{
 if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.ATASST_DRAFT_CONFIRM!==project)throw Error('DEMO_ONLY');
 const env=await initializeTestEnvironment({projectId:project,firestore:{host:'127.0.0.1',port:8080,rules}});
 try{
  await env.withSecurityRulesDisabled(async c=>{const db=c.firestore(),batch=sdk.writeBatch(db);batch.set(sdk.doc(db,'known/a'),{name:'synthetic'});batch.set(sdk.doc(db,'unlisted/missing/children/b'),{count:1});await batch.commit();});
  const known=await rest('synthetic-master','/known/a'),guest=await rest('synthetic-guest','/known/a');
  assert.equal(known.status,200,'REST_ID_TOKEN_BASELINE');assert.ok([401,403].includes(guest.status),'REST_GUEST_BASELINE');
  const list=(uid,parent,body)=>rest(uid,parent+':listCollectionIds',{method:'POST',body:JSON.stringify(body)});
  const top=await list('synthetic-master','',{pageSize:1}),topGuest=await list('synthetic-guest','',{pageSize:1});
  console.log('Root discovery HTTP:',top.status,'guest:',topGuest.status);
  assert.equal(top.status,200,'REST_ROOT_DISCOVERY_UNAVAILABLE');
  assert.ok([401,403].includes(topGuest.status),'REST_ROOT_DISCOVERY_GUEST_NOT_DENIED');
  const ids=[],pages=new Set();let page=top;
  for(let n=0;n<10;n++){assert.equal(page.status,200);ids.push(...(page.body.collectionIds??[]));const next=page.body.nextPageToken;if(!next)break;assert.ok(!pages.has(next));pages.add(next);page=await list('synthetic-master','',{pageSize:1,pageToken:next});}
  assert.deepEqual(ids.sort(),['known','unlisted'],'REST_DISCOVERY_INCOMPLETE');
  const missing=await rest('synthetic-master','/unlisted?pageSize=10&showMissing=true');
  console.log('Missing-parent listing HTTP:',missing.status);
  assert.equal(missing.status,200,'REST_MISSING_PARENT_UNAVAILABLE');
  const rows=missing.body.documents??[];assert.equal(rows.length,1);assert.ok(rows[0].name.endsWith('/unlisted/missing')&&!rows[0].fields&&!rows[0].createTime&&!rows[0].updateTime,'REST_ORPHAN_PARENT_MISSING');
  const nested=await list('synthetic-master','/unlisted/missing',{pageSize:10});assert.equal(nested.status,200);assert.deepEqual(nested.body.collectionIds,['children']);
  const child=await rest('synthetic-master','/unlisted/missing/children?showMissing=true');assert.equal(child.status,200);assert.equal(child.body.documents[0].fields.count.integerValue,'1');
  const readTime=known.body.updateTime;
  const at=await list('synthetic-master','',{pageSize:10,readTime}),atDocs=await rest('synthetic-master','/known?showMissing=true&readTime='+encodeURIComponent(readTime));
  console.log('Fixed readTime HTTP:',at.status,atDocs.status);
  assert.equal(at.status,200,'REST_DISCOVERY_READTIME_UNAVAILABLE');assert.equal(atDocs.status,200,'REST_DOCUMENT_READTIME_UNAVAILABLE');assert.ok(atDocs.body.documents.some(x=>x.name.endsWith('/known/a')));
  console.log('SYNTHETIC_REST_DISCOVERY_SUPPORTED; production authorization and quotas remain unverified');
 }finally{await env.cleanup();}
});
