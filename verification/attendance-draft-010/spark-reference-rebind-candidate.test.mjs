import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {initializeTestEnvironment,assertFails} from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import '../../real-source-103.js';import '../../source-intake-105.js';
import {emptyTalkState} from '../../public-talk-db-candidate.mjs';
import {planUnifiedWeekend} from '../../atasst-final-excel-candidate.mjs';
import {talkBatchCandidate,createSparkWeekendCommitCandidate} from '../../atasst-spark-weekend-commit-candidate.mjs';
import {sparkReferenceRebindRulesCandidate} from './spark-reference-rebind-rules-candidate.mjs';
const project='demo-atasst-draft-010',day='2027-01-10',sp='sourceImportState/current',tp='publicTalkState/current',gp='sparkSourceActivity/current',a=globalThis.AtSourceIntake105;
let env;const db=(u='master',auth_time=1001,provider='google.com')=>env.authenticatedContext(u,{auth_time,firebase:{sign_in_provider:provider}}).firestore();
const get=async(d,p)=>(await sdk.getDocFromServer(sdk.doc(d,p))).data();
const api=(u='master',d=db(u),enabled=true)=>createSparkWeekendCommitCandidate({db:d,sdk,getUid:()=>u,sessionValid:x=>x===u,enabled});
before(async()=>{if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.ATASST_DRAFT_CONFIRM!==project)throw Error('DEMO_ONLY');env=await initializeTestEnvironment({projectId:project,firestore:{host:'127.0.0.1',port:8080,rules:sparkReferenceRebindRulesCandidate()}});});
after(async()=>env?.cleanup());
async function seed({busy=false}={}){
 await env.clearFirestore();
 const source=a.canonical({schema:'atasst-private-source-v1',source_note:'seed',people:[{person_id:'p1',display_name:'Synthetic',gender:'남자',group_id:'g',group_name:'G',source_group_history:{},source_attendee_type:''}],vehicles:[],seats:['left','center','right'].map((kind,i)=>({seat_id:'s'+i,kind,label:'S'+i,source_row:1,source_col:i+1,source_col_span:1})),appointments:[],meeting_dates:[],source_files:[]});
 const raw=await a.envelope(source),topics=Array.from({length:194},(_,i)=>({number:i+1,title:i>=162?'(사용하지 않음)':'Synthetic '+(i+1),active:i<162})),talkState=emptyTalkState(topics),tb=await talkBatchCandidate(talkState),activity={schema:'spark-source-activity-v1',version:0,active_meeting_id:busy?'busy':null,active_revision_id:busy?'rev-1':null};
 await env.withSecurityRulesDisabled(async c=>{const d=c.firestore(),b=sdk.writeBatch(d),add=(p,v)=>b.set(sdk.doc(d,p),v);
  for(const [u,role] of [['master','MASTER_ADMIN'],['other','MASTER_ADMIN'],['admin','ADMIN']]){add('userAccounts/'+u,{role,account_status:'ACTIVE',person_id:'owner-'+u,auth_not_before:1000});add('people/owner-'+u,{is_active:true,user_account_uid:u});}
  add(sp,{sha256:raw.sha256,revision:1});add('sourceImportBatches/'+raw.sha256,raw);
  add(tp,{schema:'atasst-public-talk-pointer-v1',sha256:tb.sha256,revision:0,catalog_sha256:tb.catalog_sha256,source_sha256:raw.sha256,source_revision:1});add('publicTalkVersionBatches/'+tb.sha256,tb);add('publicTalkCatalogAnchor/current',{schema:'atasst-public-talk-catalog-anchor-v1',sha256:tb.catalog_sha256});
  add(gp,activity);add('attendanceMeetings/historical/attendanceRevisions/rev-1',{state:'CLOSED',source_sha256:raw.sha256,unchanged:true});
  await b.commit();});
 const sourceState={data:source,sha256:raw.sha256,revision:1},opts={sourceState,talkState,talkRevision:0,activity:{...activity,active_meeting_id:null,active_revision_id:null},selectSpeaker:()=>({kind:'NEW',id:'e1',confirmNew:true}),decide:()=>true};
 const candidate={part:'program_weekend',import_schema:'atasst-excel-design-v2',program_rows:[{date:day,name:'Synthetic',assignment_text:'사회자'}],public_talk_rows:[{date:day,congregation:'Synthetic Congregation',speaker_name:'Synthetic Speaker',topic_number:1,title:'Synthetic 1'}]};
 return {source,raw,tb,talkState,opts,candidate,plan:await planUnifiedWeekend({...opts,candidate,operationId:'weekend-1'})};
}
test('atomic source and talk pointer commit with immutable receipt, raw snapshots and CLOSED preserved',async()=>{
 const f=await seed(),d=db(),x=await api('master',d).commit(f.plan,{confirmed:true});
 assert.equal(x.sourceRevision,2);assert.equal(x.talkRevision,1);assert.equal((await get(d,sp)).sha256,x.sourceSha);assert.equal((await get(d,tp)).sha256,x.talkSha);
 const event=await get(d,'publicTalkCommitEvents/1');assert.equal(event.previous_source_sha256,f.raw.sha256);assert.equal(event.previous_talk_sha256,f.tb.sha256);assert.equal(event.talk_sha256,x.talkSha);
 assert.equal((await get(d,'sourceImportBatches/'+f.raw.sha256)).payload_json,f.raw.payload_json);assert.equal((await get(d,'publicTalkVersionBatches/'+f.tb.sha256)).payload_json,f.tb.payload_json);
 assert((await api('master',d).commit(f.plan,{confirmed:true})).replayed);
 await assertFails(sdk.updateDoc(sdk.doc(d,'publicTalkCommitEvents/1'),{operation_id:'edited'}));await assertFails(sdk.deleteDoc(sdk.doc(d,'publicTalkVersionBatches/'+x.talkSha)));
 await env.withSecurityRulesDisabled(async c=>assert.equal((await get(c.firestore(),'attendanceMeetings/historical/attendanceRevisions/rev-1')).unchanged,true));
});
test('active meeting, wrong role, disabled client and stale session denied',async()=>{
 const f=await seed({busy:true});await assert.rejects(api().commit(f.plan,{confirmed:true}));
 const f2=await seed();await assert.rejects(api('master',db(),false).commit(f2.plan,{confirmed:true}));await assert.rejects(api('admin',db('admin',1001,'password')).commit(f2.plan,{confirmed:true}));await assert.rejects(api('master',db('master',1000)).commit(f2.plan,{confirmed:true}));
 assert.equal((await get(db(),sp)).revision,1);assert.equal((await get(db(),tp)).revision,0);
});
test('direct pointer-only and raw tampering denied; unrelated source mutation blocked',async()=>{
 const f=await seed(),d=db();
 await assertFails(sdk.updateDoc(sdk.doc(d,tp),{revision:1,updated_by:'master',updated_at:sdk.serverTimestamp()}));
 const next=await talkBatchCandidate(f.plan.talkState);await assertFails(sdk.setDoc(sdk.doc(d,'publicTalkVersionBatches/'+next.sha256),{...next,payload_json:'{}',created_by:'master',created_at:sdk.serverTimestamp()}));
 const source=JSON.parse(f.plan.raw.payload_json);source.people[0].display_name='Altered';await assert.rejects(api().commit({...f.plan,raw:await a.envelope(source)},{confirmed:true}),/UNRELATED_SOURCE_FIELDS/);
 assert.equal((await get(d,sp)).revision,1);assert.equal((await get(d,tp)).revision,0);
});
test('concurrent competing weekend imports yield exactly one atomic winner',async()=>{
 const f=await seed(),candidate={...f.candidate,public_talk_rows:[{...f.candidate.public_talk_rows[0],topic_number:2,title:'Synthetic 2'}]},p2=await planUnifiedWeekend({...f.opts,candidate,operationId:'weekend-2'});
 const result=await Promise.allSettled([api().commit(f.plan,{confirmed:true}),api('other').commit(p2,{confirmed:true})]);
 assert.equal(result.filter(x=>x.status==='fulfilled').length,1);
 const d=db(),e=await get(d,'publicTalkCommitEvents/1'),p=await get(d,sp),t=await get(d,tp);assert.equal(e.source_sha256,p.sha256);assert.equal(e.talk_sha256,t.sha256);assert.equal(t.revision,1);
});

async function committed(){
 const f=await seed(),d=db(),x=await api('master',d).commit(f.plan,{confirmed:true}),raw=await get(d,'sourceImportBatches/'+x.sourceSha);
 return {d,x,raw,talkState:f.plan.talkState,source:JSON.parse(raw.payload_json)};
}
const rebind=(f,raw,op='rebind',restore=false)=>({schema:'atasst-reference-rebind-plan-v1',operationId:op,requiresAtomicCommit:true,restore,...(restore?{reason:'Synthetic restore'}:{}),expected:{source_sha256:f.x.sourceSha,source_revision:f.x.sourceRevision,talk_sha256:f.x.talkSha,talk_revision:f.x.talkRevision,activity_version:0},raw,talkState:f.talkState});
test('independent Excel edit and exact historical restore atomically rebind talk without editing talk history',async()=>{
 const f=await committed(),next=await a.envelope({...f.source,people:f.source.people.map(p=>({...p,display_name:'Renamed current member'}))});
 const plan=rebind(f,next),x=await api().commit(plan,{confirmed:true});assert.equal(x.sourceRevision,3);assert.equal(x.talkRevision,2);assert.equal(x.talkSha,f.x.talkSha);assert.equal((await get(f.d,tp)).source_sha256,next.sha256);assert.equal((await get(f.d,'publicTalkCommitEvents/2')).schema,'atasst-reference-rebind-v1');
 assert((await api().commit(plan,{confirmed:true})).replayed);
 const restored=rebind({...f,x},f.raw,'restore',true),y=await api().commit(restored,{confirmed:true});assert.equal(y.sourceRevision,4);assert.equal(y.talkRevision,3);assert.equal(y.talkSha,f.x.talkSha);
 assert.equal((await get(f.d,tp)).source_sha256,f.raw.sha256);assert.equal((await get(f.d,'sourceRestoreEvents/4')).sha256,f.raw.sha256);assert((await api().commit(restored,{confirmed:true})).replayed);
 assert.equal((await get(f.d,'publicTalkVersionBatches/'+x.talkSha)).payload_json,JSON.stringify(f.talkState));
});
test('legacy source-only transaction denied; removing a linked date or changing talk state in rebind is denied',async()=>{
 const f=await committed(),next=await a.envelope({...f.source,source_note:'new note'}),b=sdk.writeBatch(f.d);
 b.set(sdk.doc(f.d,'sourceImportBatches/'+next.sha256),{...next,created_by:'master',created_at:sdk.serverTimestamp()});b.update(sdk.doc(f.d,sp),{sha256:next.sha256,revision:3,updated_by:'master',updated_at:sdk.serverTimestamp()});await assertFails(b.commit());
 const missing=await a.envelope({...f.source,meeting_dates:[],appointments:[]});
 await assert.rejects(api().commit(rebind(f,missing),{confirmed:true}),/TALK_DATE_MISSING/);
 await assert.rejects(api().commit({...rebind(f,next),talkState:emptyTalkState(f.talkState.topics)},{confirmed:true}),/REFERENCE_TALK_MUTATION_FORBIDDEN/);
 assert.equal((await get(f.d,sp)).revision,2);assert.equal((await get(f.d,tp)).revision,1);
});
test('source rebind and weekend correction racing cannot publish mixed pointers',async()=>{
 const f=await committed(),next=await a.envelope({...f.source,source_note:'new note'}),change=rebind(f,next),weekend=await planUnifiedWeekend({sourceState:{data:f.source,sha256:f.x.sourceSha,revision:f.x.sourceRevision},talkState:f.talkState,talkRevision:f.x.talkRevision,activity:{schema:'spark-source-activity-v1',version:0,active_meeting_id:null,active_revision_id:null},candidate:{part:'program_weekend',import_schema:'atasst-excel-design-v2',program_rows:[],public_talk_rows:[{date:day,congregation:'Synthetic Congregation',speaker_name:'Synthetic Speaker',topic_number:2}]},operationId:'correct',decide:()=>true,selectSpeaker:()=>({kind:'EXISTING',id:'e1'})});
 const results=await Promise.allSettled([api().commit(change,{confirmed:true}),api('other').commit(weekend,{confirmed:true})]);assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
 const p=await get(f.d,sp),q=await get(f.d,tp);assert.equal(q.source_sha256,p.sha256);assert.equal(q.source_revision,p.revision);assert.equal(q.revision,2);
});
