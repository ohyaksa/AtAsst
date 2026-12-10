import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertSucceeds,assertFails} from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import {firstRegistrationPhoneReadRules} from '../first-registration/phone-read-rules-candidate.mjs';
import {createFirstRegistrationPhoneReader} from '../../atasst-first-registration-phone-candidate.mjs';
const project='demo-atasst-draft-010';
test('initial phone inventory read grants are limited, protected, and no writes',async()=>{
 if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.ATASST_DRAFT_CONFIRM!==project)throw Error('DEMO_ONLY');
 const rules=firstRegistrationPhoneReadRules(readFileSync(new URL('./firestore.published-baseline-1207-034.rules',import.meta.url),'utf8'));
 const env=await initializeTestEnvironment({projectId:project,firestore:{host:'127.0.0.1',port:8080,rules}});
 try{
  await env.clearFirestore();
  const sha='a'.repeat(64),raw={schema:'atasst-private-source-v1',sha256:sha,payload_json:'fixture'};
  await env.withSecurityRulesDisabled(async c=>{const d=c.firestore(),b=sdk.writeBatch(d);for(const [uid,role,status,link] of [['m','MASTER_ADMIN','ACTIVE','m'],['a','ADMIN','ACTIVE','a'],['s','MASTER_ADMIN','SUSPENDED','s'],['w','MASTER_ADMIN','ACTIVE','other']]){b.set(sdk.doc(d,'userAccounts',uid),{role,account_status:status,person_id:'p-'+uid});b.set(sdk.doc(d,'people','p-'+uid),{person_id:'p-'+uid,display_name:'합성 '+uid,is_active:true,user_account_uid:link});}b.set(sdk.doc(d,'sourceImportState','current'),{sha256:sha,revision:2});b.set(sdk.doc(d,'sourceImportBatches',sha),raw);await b.commit();});
  const db=(uid,provider='google.com')=>env.authenticatedContext(uid,{firebase:{sign_in_provider:provider}}).firestore(),master=db('m'),list=(d,p,n=151)=>sdk.getDocsFromServer(sdk.query(sdk.collection(d,p),sdk.limit(n)));
  const get=(d,p)=>sdk.getDocFromServer(sdk.doc(d,...p.split('/')));
  assert.equal((await assertSucceeds(list(master,'people'))).size,4);
  assert.equal((await assertSucceeds(list(master,'userAccounts'))).size,4);
  await assertFails(list(master,'people',152));await assertFails(sdk.getDocsFromServer(sdk.collection(master,'userAccounts')));
  for(const d of [db('a'),db('s'),db('w'),db('m','password'),env.unauthenticatedContext().firestore()]){await assertFails(list(d,'people'));await assertFails(list(d,'userAccounts'));await assertFails(get(d,'publicTalkState/current'));}
  const roots=['people','sourceImportBatches','sourceImportState','userAccounts'];let active=true;
  const reader=createFirstRegistrationPhoneReader({db:master,sdk,session:()=>({uid:'m',same:()=>active}),checkRole:async()=>get(master,'userAccounts/m'),readSource:async()=>{const p=(await get(master,'sourceImportState/current')).data();return {...p,raw:(await get(master,'sourceImportBatches/'+p.sha256)).data(),data:{}};},observedRoots:roots,enabled:true});
  const result=await reader.read();assert.equal(result.existingAccounts.length,4);assert.equal(result.scope,'OBSERVED_ROOTS_AND_LIVE_GUARDS_ONLY');
  await assertFails(sdk.setDoc(sdk.doc(master,'groups','g1'),{name:'x'}));await assertFails(sdk.setDoc(sdk.doc(master,'publicTalkState','current'),{x:true}));await assertFails(sdk.updateDoc(sdk.doc(master,'userAccounts','m'),{role:'ADMIN'}));await assertFails(sdk.setDoc(sdk.doc(master,'phonePreparationAuthority','current'),{actorUid:'m'}));
  await env.withSecurityRulesDisabled(async c=>sdk.setDoc(sdk.doc(c.firestore(),'publicTalkState','current'),{fixture:true}));
  await assertFails(list(master,'people'));await assertFails(list(master,'userAccounts'));
  await assert.rejects(reader.read(),/FIRST_PHONE_ALREADY_INITIALIZED/);
  active=false;await assert.rejects(reader.read(),/FIRST_PHONE_UNAUTHORIZED/);
 }finally{await env.cleanup();}
});
