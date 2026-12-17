import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {initializeTestEnvironment,assertFails} from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import {sparkCloseRulesCandidate} from './spark-close-rules-candidate.mjs';
import {createSparkCloseCandidate} from '../../attendance-spark-close-candidate.mjs';
import {createLockedReviewCandidate} from '../../attendance-locked-review-candidate.mjs';
import {createLockProofCandidate} from '../../attendance-lock-proof-candidate.mjs';
import {buildHistoricalManifestCandidate} from '../../attendance-historical-manifest-candidate.mjs';
import {createClosedStatsReader} from '../../closed-stats-ui.mjs';
import {projectSparkClosed} from '../../attendance-spark-statistics-candidate.mjs';
const project='demo-atasst-draft-010',day='2026-12-07',m='meeting-'+day,r='rev-1',mp='attendanceMeetings/'+m,rp=mp+'/attendanceRevisions/'+r,op='lock-first';
let env;
const db=(uid='master',auth_time=1001,provider='google.com')=>env.authenticatedContext(uid,{auth_time,firebase:{sign_in_provider:provider}}).firestore();
const args=(u='master',d=db(u),enabled=true)=>({db:d,sdk,getUid:()=>u,sessionValid:x=>x===u,enabled});
const api=(u='master',enabled=true)=>createSparkCloseCandidate(args(u,db(u),enabled));
const req=(u='close-first')=>({meetingId:m,revisionId:r,version:1,lockOperationId:op,closeOperationId:u,acknowledgeAll:true});
const proofReq={meetingId:m,revisionId:r,version:1,operationId:op};
const get=async(d,p)=>(await sdk.getDocFromServer(sdk.doc(d,p))).data();
const patch=(u='master',operation='close-first')=>({state:'CLOSED',version:2,official_contract:'spark-locked-v1',closed_at:sdk.serverTimestamp(),closed_by:u,close_operation_id:operation,review_decision:'ACKNOWLEDGE_ALL_LOCKED_EVIDENCE'});
async function seed({n=3,modes=[1,2,3],missing=false,anchor=true,disagree=false,marker=true,guest=0}={}){
 await env.clearFirestore();
 const source={schema:'atasst-private-source-v1',people:Array.from({length:n},(_,i)=>({person_id:'p'+i,display_name:'Synthetic '+i,gender:'남자',group_id:'g-new',group_name:'new'})),seats:Array.from({length:300},(_,i)=>({seat_id:'s'+i,kind:['left','center','right'][i%3],label:'S'+i,source_row:1+Math.floor(i/100),source_col:1+i%100,source_col_span:1})),vehicles:[],appointments:[],meeting_dates:[{date:day,meeting_type:'WEEKEND'}]};
 const payload_json=JSON.stringify(source),sha=createHash('sha256').update(payload_json).digest('hex'),batch={schema:source.schema,sha256:sha,payload_json};
 const h=await buildHistoricalManifestCandidate({batch,meetingDate:day,meetingType:'WEEKEND',inventoryComplete:true,groupDocs:[{id:'g-old',data:{group_id:'g-old'}}],membershipDocs:source.people.map(p=>({id:p.person_id+'-h',data:{membership_id:p.person_id+'-h',person_id:p.person_id,group_id:'g-old',valid_from:'2020-01-01',valid_to:null,revision:1}}))});
 const a={schema:'spark-approved-day-lab-v1',date:day,day_start:sdk.Timestamp.fromMillis(Date.parse(day+'T00:00:00+09:00')),source_revision:1,manifest_sha256:h.manifestSha,manifest:h.manifest};
 await env.withSecurityRulesDisabled(async c=>{
  const d=c.firestore(),rows=[],add=(p,v)=>rows.push([p,v]),stamp=sdk.Timestamp.fromMillis(Date.now());
  for(const [uid,role,status] of [['master','MASTER_ADMIN','ACTIVE'],['other','MASTER_ADMIN','ACTIVE'],['admin','ADMIN','ACTIVE'],['suspended','MASTER_ADMIN','SUSPENDED']]){
   add('userAccounts/'+uid,{role,account_status:status,person_id:'owner-'+uid,auth_not_before:1000});add('people/owner-'+uid,{is_active:true,user_account_uid:uid});
  }
  add('sourceImportState/current',{sha256:sha,revision:1});add('sourceImportBatches/'+sha,batch);
  if(anchor)add('sparkDayManifests/'+day,a);
  add(mp,{meeting_id:m,meeting_date:day,meeting_type:'WEEKEND',active_revision_id:r,pending_revision_id:null,latest_finalized_revision_id:null});
  add('attendanceMeetingDays/'+day,{date:day,meeting_type:'WEEKEND',source_sha256:sha,meeting_id:m,revision_id:r});
  add(rp,{meeting_id:m,revision_id:r,revision_no:1,state:'LOCKED_REVIEW',version:1,item_document_count:0,source_sha256:sha,roster_ids:h.manifest.roster_ids,seat_ids:h.manifest.seat_ids,selected_modes:modes,lock_operation_id:op,locked_by:'master',locked_at:stamp,...(marker?{lock_contract:'spark-lock-v1',approved_manifest_sha256:h.manifestSha,approved_manifest_day:day}:{})});
  const meta={source_sha256:sha,revision:1,operation_id:'saved',updated_by:'master',updated_at:stamp};
  for(const mode of modes){
   const p=rp+'/modeObservations/mode'+mode,counts=[0,0,0,0,0,0];for(let i=0;i<n;i++)counts[1+i%3]++;counts[4]+=guest;if(disagree)counts[1]++;
   add(p,{...meta,counts:mode===1?counts:[guest,0],...(mode!==1?{guest_counts:[guest,...Array(11).fill(0)]}:{})});
   if(mode!==1)for(let i=0;i<n;i++){
    if(missing&&i===n-1)continue;
    const status=disagree&&mode===2&&i===0?'ZOOM':'IN_PERSON',position_id=mode===3?'s'+i:null;
    add(p+'/items/p'+i,{...meta,person_id:'p'+i,status,position_id});
    if(mode===3)add(p+'/seatLocks/s'+i,{source_sha256:sha,position_id:'s'+i,person_id:'p'+i,updated_by:'master',updated_at:stamp});
   }
  }
  for(let i=0;i<rows.length;i+=400){const b=sdk.writeBatch(d);for(const [p,v] of rows.slice(i,i+400))b.set(sdk.doc(d,p),v);await b.commit();}
 });
 return {sha,a};
}
before(async()=>{if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.ATASST_DRAFT_CONFIRM!==project)throw Error('DEMO_ONLY');env=await initializeTestEnvironment({projectId:project,firestore:{host:'127.0.0.1',port:8080,rules:sparkCloseRulesCandidate()}});});
after(async()=>env?.cleanup());
async function finish(){const p=createLockProofCandidate({...args(),attemptScoped:true});let x=await p.inspect(proofReq);while(!x.observationProofComplete)x=await p.advance({...proofReq,expectedIndex:x.nextIndex});return x;}
async function direct(d,change=patch(),pointer={latest_finalized_revision_id:r}){const b=sdk.writeBatch(d);b.update(sdk.doc(d,rp),change);b.update(sdk.doc(d,mp),pointer);return b.commit();}
test('close requires completed proof, protected anchor, and explicit acknowledgement',async()=>{
 await seed({modes:[1]});await assert.rejects(api('master',false).close(req()),/CLOSE_NOT_AUTHORIZED/);
 await assert.rejects(api().close({...req(),acknowledgeAll:false}),/CLOSE_CONFIRMATION_REQUIRED/);
 await assertFails(direct(db()));await assert.rejects(api().readClosed(req()),/NOT_OFFICIAL_CLOSED/);
 await finish();await assertFails(direct(db(),{...patch(),review_decision:'MATCH'}));
 await seed({anchor:false,modes:[1]});await finish();await assertFails(direct(db()));
});
test('initial closure must update both revision and latest pointer atomically; no arbitrary totals',async()=>{
 await seed({modes:[1]});await finish();const d=db();
 await assertFails(sdk.updateDoc(sdk.doc(d,rp),patch()));await assertFails(sdk.updateDoc(sdk.doc(d,mp),{latest_finalized_revision_id:r}));
 for(const change of [{...patch(),finalized_summary:{total:999}},{...patch(),roster_ids:[]},{...patch(),version:99}])await assertFails(direct(d,change));
 await assertFails(direct(d,patch(),{latest_finalized_revision_id:r,active_revision_id:'other'}));
 const x=await api().close(req());assert.equal(x.official,true);assert.equal(x.totals.total,3);assert.equal(x.regular,null);assert.equal(x.rows,null);
 assert.equal((await get(d,rp)).finalized_summary,undefined);
});
test('non-master, stale or suspended actors cannot close, even with valid proof',async()=>{
 await seed({modes:[1]});await finish();
 for(const [uid,t,p] of [['admin',1001,'password'],['suspended',1001,'google.com'],['master',1000,'google.com'],['master',1001,'password']])await assertFails(direct(db(uid,t,p),patch(uid)));
 assert.equal((await get(db(),rp)).state,'LOCKED_REVIEW');
});
test('all seven modes close from immutable original, preserve group and guest semantics',{timeout:120000},async()=>{
 for(const modes of [[1],[2],[3],[1,2],[1,3],[2,3],[1,2,3]]){
  await seed({modes,guest:2});await finish();const x=await api().close(req());
  assert.equal(x.official,true);assert.equal(x.preferredMode,Math.max(...modes));assert.equal(x.totals.total,5);
  if(x.preferredMode===1){assert.equal(x.rows,null);assert.equal(x.regular,null);assert.equal(x.guest,null);}
  else{assert.equal(x.regular.total,3);assert.equal(x.guest.inPerson,2);assert.equal(x.rows.length,3);assert(x.rows.every(row=>row.group_id_at_meeting==='g-old'));}
  assert.deepEqual(await api().readClosed(req()),x);
 }
});
test('disagreements stay visible and only explicit all-evidence acknowledgement permits close',async()=>{
 await seed({disagree:true});await finish();await assert.rejects(api().close({...req(),acknowledgeAll:false}),/CLOSE_CONFIRMATION_REQUIRED/);
 const x=await api().close(req());assert.equal(x.preferredMode,3);assert.equal(x.totals.total,3);assert(x.discrepancies.some(z=>z.state==='MISMATCH'));
 assert.equal((await get(db(),rp)).review_decision,'ACKNOWLEDGE_ALL_LOCKED_EVIDENCE');
});
test('80-person missing row cannot finish proof or close; prior evidence stays review-only',{timeout:120000},async()=>{
 await seed({n:80,missing:true});await assert.rejects(finish());await assertFails(direct(db()));
 await assert.rejects(api().close(req()),/CLOSE_REVIEW_INCOMPLETE/);
 assert.equal((await get(db(),mp)).latest_finalized_revision_id,null);
});
test('100-person three-mode close, readback, immutable evidence and replay',{timeout:120000},async()=>{
 await seed({n:100});await finish();const d=db(),x=await api().close(req());assert.equal(x.totals.total,100);assert.equal(x.rows.length,100);assert.deepEqual(await api().close(req()),x);
 await assertFails(sdk.updateDoc(sdk.doc(d,rp+'/modeObservations/mode1'),{counts:[0,999,0,0,0,0]}));await assertFails(sdk.deleteDoc(sdk.doc(d,rp+'/modeObservations/mode3/seatLocks/s0')));
 await assertFails(sdk.updateDoc(sdk.doc(d,rp+'/reviewProof/'+op),{next_index:0}));await assertFails(sdk.updateDoc(sdk.doc(d,rp),{state:'OPEN'}));await assertFails(sdk.updateDoc(sdk.doc(d,mp),{latest_finalized_revision_id:null}));
});
test('competing closures elect one winner; legacy CLOSED not writable',async()=>{
 await seed({modes:[1]});await finish();const results=await Promise.allSettled([api().close(req('a')),api('other').close(req('b'))]);assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
 const d=db(),v=await get(d,rp);assert.equal(v.state,'CLOSED');
 await env.withSecurityRulesDisabled(async c=>{const x=c.firestore();await sdk.setDoc(sdk.doc(x,'attendanceMeetings/legacy'),{meeting_id:'legacy',active_revision_id:'rev-1',latest_finalized_revision_id:'rev-1'});await sdk.setDoc(sdk.doc(x,'attendanceMeetings/legacy/attendanceRevisions/rev-1'),{state:'CLOSED',meeting_id:'legacy',revision_id:'rev-1',revision_no:1,finalized_summary:{schema_version:1}});});
 await assertFails(sdk.updateDoc(sdk.doc(d,'attendanceMeetings/legacy/attendanceRevisions/rev-1'),{state:'OPEN'}));await assertFails(sdk.updateDoc(sdk.doc(d,'attendanceMeetings/legacy'),{latest_finalized_revision_id:null}));
});

async function seedLegacy(){
 await env.withSecurityRulesDisabled(async c=>{
  const d=c.firestore(),m='legacy-report',r='rev-old',p='attendanceMeetings/'+m;
  const all={item_count:3,in_person_count:1,zoom_count:1,absent_count:1,unconfirmed_count:0,audience_count:1,platform_count:0,other_space_count:0,audience_seat_assigned_count:1,audience_seat_unassigned_count:0};
  const regular={...all,item_count:2,zoom_count:0};
  const b=sdk.writeBatch(d);b.set(sdk.doc(d,p),{meeting_id:m,meeting_date:'2026-12-06',meeting_type:'WEEKEND',active_revision_id:'new-open',latest_finalized_revision_id:r});
  b.set(sdk.doc(d,p+'/attendanceRevisions/'+r),{meeting_id:m,revision_id:r,revision_no:1,state:'CLOSED',finalized_summary:{schema_version:1,all,regular}});
  for(const row of [{participant_key:'person_old1',participant_type:'PERSON',person_id:'old1',display_name:'Synthetic legacy 1',attendance_status:'IN_PERSON',snapshot_state:'RESOLVED',group_id_at_meeting:'g-old'},{participant_key:'person_old2',participant_type:'PERSON',person_id:'old2',display_name:'Synthetic legacy 2',attendance_status:'ABSENT',snapshot_state:'RESOLVED',group_id_at_meeting:'g-old'},{participant_key:'guest_old',participant_type:'GUEST',attendance_status:'ZOOM'}])b.set(sdk.doc(d,p+'/attendanceRevisions/'+r+'/items/'+row.participant_key),row);
  await b.commit();
 });
}
const range={from:'2026-12-01',to:'2026-12-31'};
const stats=(enabled=true)=>createClosedStatsReader({db:db(),sdk,authorized:()=>true,sparkReader:enabled?api():null});
test('mixed legacy and locked CLOSED monthly reports retain all/regular counts and historical names',async()=>{
 await seed({modes:[1,2,3],guest:2});await finish();await api().close(req());await seedLegacy();
 const reader=stats(),a=await reader.period(range),b=await reader.period({...range,view:'regular'});
 assert.equal(a.meetingCount,2);assert.equal(a.total,7);assert.equal(b.total,4);assert.equal(a.weekend,2);
 const g=await reader.group({meetingId:m,revisionId:r,groupId:'g-old'});assert.equal(g.inPerson.length,3);assert(g.inPerson.some(x=>x.name==='Synthetic 0'));
 const old=await reader.group({meetingId:'legacy-report',revisionId:'rev-old',groupId:'g-old'});assert.equal(old.absent.length,1);assert.equal(old.inPerson.length,1);
 assert.equal((await get(db(),rp)).finalized_summary,undefined);
 await assert.rejects(stats(false).period(range),/SPARK_STATS_NOT_ENABLED/);
});
test('mode1 locked report preserves uncollected regular totals; group report unavailable',async()=>{
 await seed({modes:[1],guest:2});await finish();await api().close(req());await seedLegacy();
 const reader=stats();assert.equal((await reader.period(range)).total,7);assert.equal((await reader.period({...range,view:'regular'})).total,null);
 await assert.rejects(reader.group({meetingId:m,revisionId:r,groupId:'g-old'}),/GROUP_MEMBERSHIP_NOT_COLLECTED/);
});
test('statistics projection rejects a changed pointer, unverified evidence or missing member',async()=>{
 await seed({modes:[3]});await finish();const e=await api().close(req()),d=db(),meet=await get(d,mp),v=await get(d,rp);
 assert.throws(()=>projectSparkClosed({...meet,latest_finalized_revision_id:'other'},v,e),/SPARK_CLOSED_REQUIRED/);
 assert.throws(()=>projectSparkClosed(meet,v,{...e,official:false}),/SPARK_READBACK_MISMATCH/);
 assert.throws(()=>projectSparkClosed(meet,v,{...e,rows:e.rows.slice(1)}),/SPARK_PERSON_ROWS_REQUIRED/);
 assert.throws(()=>projectSparkClosed(meet,v,{...e,regular:{...e.regular,inPerson:99}}),/SPARK_REGULAR_COUNT_MISMATCH/);
});
