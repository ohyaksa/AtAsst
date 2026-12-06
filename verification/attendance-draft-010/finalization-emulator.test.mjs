import {test,before,after} from 'node:test';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertFails} from '@firebase/rules-unit-testing';import * as sdk from 'firebase/firestore';
import {createFinalizationCandidate} from '../../server/attendance-finalization.mjs';
import {createFirestoreFinalizationRepository} from '../../server/firestore-finalization-repository.mjs';
import {bindingFromSource,createObservationStore} from '../../attendance-mode-store.mjs';
const source={schema:'atasst-private-source-v1',people:[{person_id:'p1'},{person_id:'p2'}],seats:[{seat_id:'s1',kind:'left'}]},payload=JSON.stringify(source),hash=createHash('sha256').update(payload).digest('hex'),mp='attendanceMeetings/m',rp=mp+'/attendanceRevisions/r',obs=(n,s='')=>rp+'/modeObservations/mode'+n+s;
const meta={source_sha256:hash,revision:1,operation_id:'op1',updated_by:'master'};
const fixture=()=>new Map([['userAccounts/master',{role:'MASTER_ADMIN',account_status:'ACTIVE',person_id:'owner'}],['people/owner',{is_active:true,user_account_uid:'master'}],[mp,{meeting_id:'m',meeting_date:'2026-12-06',meeting_type:'WEEKEND',active_revision_id:'r',latest_finalized_revision_id:'old'}],[rp,{meeting_id:'m',revision_id:'r',revision_no:2,state:'OPEN',version:4,source_sha256:hash,roster_ids:['p1','p2'],seat_ids:['s1'],selected_modes:[1,2,3]}],['sourceImportState/current',{sha256:hash}],['sourceImportBatches/'+hash,{schema:source.schema,sha256:hash,payload_json:payload}],[obs(1),{...meta,counts:[0,1,0,0,0,1]}],[obs(2),{...meta,counts:[0,0],guest_counts:Array(12).fill(0)}],[obs(3),{...meta,counts:[0,0],guest_counts:Array(12).fill(0)}],[obs(2,'/items/p1'),{...meta,person_id:'p1',status:'IN_PERSON',position_id:null}],[obs(2,'/items/p2'),{...meta,person_id:'p2',status:'ZOOM',position_id:null}],[obs(3,'/items/p1'),{...meta,person_id:'p1',status:'IN_PERSON',position_id:'s1'}],[obs(3,'/items/p2'),{...meta,person_id:'p2',status:'ZOOM',position_id:null}],[obs(3,'/seatLocks/s1'),{person_id:'p1',position_id:'s1',source_sha256:hash}]]);

const project='demo-atasst-draft-010';let env;
before(async()=>{if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.ATASST_DRAFT_CONFIRM!==project)throw Error('DEMO_ONLY');env=await initializeTestEnvironment({projectId:project,firestore:{host:'127.0.0.1',port:8080,rules:readFileSync(new URL('./firestore.integration.rules',import.meta.url),'utf8')}});});
after(async()=>env?.cleanup());
const request={token:'test-token',meetingId:'m',revisionId:'r',expectedVersion:4};
function candidate(d){
 // Test-only facade adapts modular Emulator SDK to the Admin SDK interface; transaction is real.
 const wrap=s=>({exists:s.exists(),data:()=>s.data()});
 const adminFacade={doc:p=>sdk.doc(d,p),runTransaction:fn=>sdk.runTransaction(d,raw=>fn({get:async ref=>wrap(await raw.get(ref)),getAll:async(...refs)=>Promise.all(refs.map(async ref=>wrap(await raw.get(ref)))),update:(ref,p)=>raw.update(ref,p)}))};
 return createFinalizationCandidate({repository:createFirestoreFinalizationRepository(adminFacade),verifyToken:async t=>t==='test-token'?{uid:'master',firebase:{sign_in_provider:'google.com'}}:null,clock:()=>new Date('2026-12-06T01:00:00Z'),allowFreeze:true});
}
test('real emulator transaction rejects stale preview, freezes verified observations, and denies subsequent client writes',{timeout:45000},async()=>{
 await env.withSecurityRulesDisabled(async ctx=>{const d=ctx.firestore(),batch=sdk.writeBatch(d);for(const [p,v] of fixture())batch.set(sdk.doc(d,p),v);await batch.commit();});
 const client=env.authenticatedContext('master',{firebase:{sign_in_provider:'google.com'}}).firestore(),store=createObservationStore({db:client,sdk,getUid:()=> 'master',sessionValid:x=>x==='master'}),binding=bindingFromSource(source,hash),c=await store.connect('m','r',binding);
 let preview;await env.withSecurityRulesDisabled(async ctx=>{preview=await candidate(ctx.firestore()).preview(request);});assert.equal(preview.totals.total,2);
 await store.save(c,2,{personId:'p2',value:'ABSENT',expectedRevision:1,operationId:'late-change'});
 await env.withSecurityRulesDisabled(async ctx=>{const d=ctx.firestore(),api=candidate(d);await assert.rejects(api.freeze({...request,attemptId:'attempt1',expectedDigest:preview.digest}),/STALE_FINALIZATION_SNAPSHOT/);assert.equal((await sdk.getDocFromServer(sdk.doc(d,rp))).data().state,'OPEN');const next=await api.preview(request);assert(next.discrepancies.length>0);await assert.rejects(api.freeze({...request,attemptId:'attempt1',expectedDigest:next.digest}),/DISCREPANCIES_REQUIRE_REVIEW/);const frozen=await api.freeze({...request,attemptId:'attempt1',expectedDigest:next.digest,acceptDiscrepancies:true});assert.equal(frozen.official,false);const rev=(await sdk.getDocFromServer(sdk.doc(d,rp))).data();assert.equal(rev.state,'FINALIZING');assert.equal(rev.version,5);assert.equal(rev.finalization_candidate.digest,next.digest);assert.equal((await sdk.getDocFromServer(sdk.doc(d,mp))).data().latest_finalized_revision_id,'old');});
 await assertFails(sdk.setDoc(sdk.doc(client,obs(2,'/items/p2')),{...meta,person_id:'p2',status:'ZOOM',position_id:null,revision:3,operation_id:'late-after-freeze',updated_at:sdk.serverTimestamp()}));
 await assert.rejects(store.save(c,2,{personId:'p2',value:'ZOOM',expectedRevision:2,operationId:'late-after-freeze'}));
});
