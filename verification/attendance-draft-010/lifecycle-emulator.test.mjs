import {test,before,after} from 'node:test';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertFails} from '@firebase/rules-unit-testing';import * as sdk from 'firebase/firestore';
import {createMeetingProvisioner} from '../../server/meeting-provisioner.mjs';
import {createFinalizationCandidate} from '../../server/attendance-finalization.mjs';
import {createReopenExecutor} from '../../server/attendance-reopen-executor.mjs';
import {createClosedStatsReader} from '../../closed-stats-ui.mjs';
import {bindingFromSource,createObservationStore} from '../../attendance-mode-store.mjs';
const project='demo-atasst-draft-010',day='2026-12-06',type='공개 강연',mid='meeting-'+day,rid='rev-1',newId='rev-2',mp='attendanceMeetings/'+mid,rp=mp+'/attendanceRevisions/'+rid,np=mp+'/attendanceRevisions/'+newId,dp='attendanceMeetingDays/'+day;
const source={schema:'atasst-private-source-v1',people:[{person_id:'p1',display_name:'Synthetic p1'},{person_id:'p2',display_name:'Synthetic p2'}],seats:[{seat_id:'s1',kind:'left'}],meeting_dates:[{date:day,meeting_type:type}]},payload=JSON.stringify(source),hash=createHash('sha256').update(payload).digest('hex'),binding=bindingFromSource(source,hash);
const clock=()=>new Date('2026-12-06T01:00:00Z'),verifyToken=async t=>t==='demo-token'?{uid:'master',firebase:{sign_in_provider:'google.com'}}:null;
const request={token:'demo-token',meetingDate:day,meetingType:type,selectedModes:[1,2,3],expectedSourceSha:hash,expectedSourceRevision:1};
const range={from:'2026-12-01',to:'2026-12-31'};
let env;before(async()=>{if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.ATASST_DRAFT_CONFIRM!==project)throw Error('DEMO_ONLY');env=await initializeTestEnvironment({projectId:project,firestore:{host:'127.0.0.1',port:8080,rules:readFileSync(new URL('./firestore.integration.rules',import.meta.url),'utf8')}});});after(async()=>env?.cleanup());
function repo(d){return {transaction:fn=>sdk.runTransaction(d,raw=>{const reads=new Map();const get=async p=>{const snap=await raw.get(sdk.doc(d,p)),v=snap.exists()?snap.data():null;reads.set(p,v);return v;};return fn({get,getMany:ps=>Promise.all(ps.map(get)),create:(p,v)=>{assert(reads.has(p)&&reads.get(p)===null,'create requires absent read');raw.set(sdk.doc(d,p),v);},update:(p,v)=>raw.update(sdk.doc(d,p),v)});})};}
const person=(id,status,space,seat)=>({participant_key:'person_'+id,participant_type:'PERSON',person_id:id,guest_attendance_id:null,guest_category:null,display_name:'Synthetic '+id,attendance_status:status,space,seat_id:seat,group_id_at_meeting:'g1',membership_id_at_meeting:'mem_'+id,snapshot_state:'RESOLVED'});
const originals=new Map([['userAccounts/master',{role:'MASTER_ADMIN',account_status:'ACTIVE',person_id:'owner'}],['people/owner',{is_active:true,user_account_uid:'master'}],['sourceImportState/current',{sha256:hash,revision:1}],['sourceImportBatches/'+hash,{schema:source.schema,sha256:hash,payload_json:payload}]]);
const canonicalPaths=base=>['p1','p2'].map(id=>base+'/items/person_'+id);
const readCanonicalInputs=async(tx,{revisionId})=>({items:(await tx.getMany(canonicalPaths(mp+'/attendanceRevisions/'+revisionId))).filter(Boolean),inventoryVerified:true,memberships:await tx.getMany(['testMemberships/mem_p1','testMemberships/mem_p2']),groups:[await tx.get('testGroups/g1')]});
async function privileged(fn){return env.withSecurityRulesDisabled(ctx=>fn(ctx.firestore()));}
const read=async(d,path)=>(await sdk.getDocFromServer(sdk.doc(d,path))).data();
async function fixtureCanonical(d,base,second){const batch=sdk.writeBatch(d);if(second!==null){batch.set(sdk.doc(d,base+'/items/person_p1'),person('p1','IN_PERSON','AUDIENCE','s1'));batch.set(sdk.doc(d,base+'/items/person_p2'),person('p2',second,null,null));}for(const id of ['p1','p2'])batch.set(sdk.doc(d,'testMemberships','mem_'+id),{person_id:id,membership_id:'mem_'+id,group_id:'g1',valid_from:'2026-01-01',valid_to:null});batch.set(sdk.doc(d,'testGroups/g1'),{group_id:'g1'});await batch.commit();}
test('provision to three-mode save, freeze, CLOSED, reopen, correction and new official statistics',{timeout:90000},async()=>{
 console.log('LIFECYCLE seed original collections only');
 await privileged(async d=>{const b=sdk.writeBatch(d);for(const [p,v] of originals)b.set(sdk.doc(d,p),v);await b.commit();const api=createMeetingProvisioner({repository:repo(d),verifyToken,clock,enabled:true});assert.equal((await api.preview(request)).state,'READY');assert.equal((await api.create(request)).state,'CREATED');assert.equal((await api.create(request)).state,'EXISTS');});
 const client=env.authenticatedContext('master',{firebase:{sign_in_provider:'google.com'}}).firestore(),store=createObservationStore({db:client,sdk,getUid:()=> 'master',sessionValid:x=>x==='master'}),stats=createClosedStatsReader({db:client,sdk,authorized:()=>true});
 assert.equal((await stats.period(range)).meetingCount,0);assert.deepEqual(await store.resolveToday(day,type,binding),{meetingId:mid,revisionId:rid});let c=await store.connect(mid,rid,binding);
 const save=(n,change,operationId,expectedRevision=0)=>store.save(c,n,{...change,operationId,expectedRevision});
 console.log('LIFECYCLE save independent observations');
 await save(1,{counts:[0,1,0,0,0,1]},'first-m1');await save(2,{counts:[0,0],guestCounts:Array(12).fill(0)},'first-g2');await save(3,{counts:[0,0],guestCounts:Array(12).fill(0)},'first-g3');
 await save(2,{personId:'p1',value:'IN_PERSON'},'first-p1m2');await save(2,{personId:'p2',value:'ZOOM'},'first-p2m2');await save(3,{personId:'p1',value:'s1'},'first-p1m3');await save(3,{personId:'p2',value:'ZOOM'},'first-p2m3');
 const finalizer=d=>createFinalizationCandidate({repository:repo(d),verifyToken,clock,allowFreeze:true,allowClose:true,allowInitialMaterialization:true,readCanonicalInputs});
 console.log('LIFECYCLE first finalization');
 await privileged(async d=>{await fixtureCanonical(d,rp,null);assert.equal((await sdk.getDocFromServer(sdk.doc(d,rp+'/items/person_p1'))).exists(),false);const api=finalizer(d),req={token:'demo-token',meetingId:mid,revisionId:rid,expectedVersion:0},p=await api.preview(req);assert.equal(p.totals.total,2);assert.equal(p.discrepancies.length,0);await api.freeze({...req,attemptId:'f1',expectedDigest:p.digest});await api.complete({...req,expectedVersion:1,attemptId:'f1',expectedDigest:p.digest});assert.deepEqual(await read(d,rp+'/items/person_p1'),person('p1','IN_PERSON','AUDIENCE','s1'));assert.deepEqual(await read(d,rp+'/items/person_p2'),person('p2','ZOOM',null,null));});
 assert.equal((await stats.period(range)).total,2);assert.equal((await stats.group({meetingId:mid,revisionId:rid,groupId:'g1'})).zoom.length,1);
 let old;console.log('LIFECYCLE reopen and exact copy');
 await privileged(async d=>{old=await read(d,rp);const api=createReopenExecutor({repository:repo(d),verifyToken,clock,enabled:true,allowActivate:true,readClosedItems:async tx=>tx.getMany(canonicalPaths(rp)),
 // Synthetic test only: explicitly verify canonical item lists and legacy occupancy absence.
 // Production inventory verifier remains unimplemented.
 verifyLegacyInventory:async(tx)=>{const rows=await tx.getMany([...canonicalPaths(rp),...canonicalPaths(np),mp+'/seatOccupancies/s1']);return rows.slice(0,4).every(Boolean)&&rows[4]===null;}});
 const req={token:'demo-token',meetingId:mid,sourceRevisionId:rid,targetRevisionId:newId,jobId:'reopen1',expectedVersion:2,reason:'synthetic correction'};await api.start(req);await api.copy({token:'demo-token',jobId:'reopen1',expectedIndex:0});await api.copy({token:'demo-token',jobId:'reopen1',expectedIndex:1});const x=await api.activate({token:'demo-token',jobId:'reopen1'});assert.equal(x.state,'OPEN');assert.equal(x.copiedObservations,8);assert.deepEqual(await read(d,rp),old);});
 assert.equal((await stats.period(range)).total,2);assert.deepEqual(await store.resolveToday(day,type,binding),{meetingId:mid,revisionId:newId});c=await store.connect(mid,newId,binding);
 assert.equal((await store.load(c,3)).values.get('p1'),'s1');
 console.log('LIFECYCLE correction and second close');
 await save(1,{counts:[0,1,0,0,0,0]},'second-m1',1);await save(2,{personId:'p2',value:'ABSENT'},'second-p2m2',1);await save(3,{personId:'p2',value:'ABSENT'},'second-p2m3',1);
 await privileged(async d=>{const api=finalizer(d),req={token:'demo-token',meetingId:mid,revisionId:newId,expectedVersion:1},p=await api.preview(req);assert.equal(p.totals.total,1);await api.freeze({...req,attemptId:'f2',expectedDigest:p.digest});await assert.rejects(api.complete({...req,expectedVersion:2,attemptId:'f2',expectedDigest:p.digest}),/CANONICAL_PERSON_MISMATCH/);await fixtureCanonical(d,np,'ABSENT');await api.complete({...req,expectedVersion:2,attemptId:'f2',expectedDigest:p.digest});assert.deepEqual(await read(d,rp),old);for(const [path,value] of originals)assert.deepEqual(await read(d,path),value);assert.equal((await read(d,dp)).revision_id,newId);});
 const report=await stats.period(range);assert.equal(report.meetingCount,1);assert.equal(report.total,1);assert.equal((await stats.group({meetingId:mid,revisionId:newId,groupId:'g1'})).absent.length,1);await assert.rejects(stats.group({meetingId:mid,revisionId:rid,groupId:'g1'}),/REPORT_CHANGED_RETRY/);
 await assertFails(sdk.updateDoc(sdk.doc(client,np),{state:'OPEN'}));
});
