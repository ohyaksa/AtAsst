import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {initializeApp,deleteApp} from 'firebase-admin/app';
import {getFirestore,Timestamp} from 'firebase-admin/firestore';
import {createInitialMembershipApplyLab} from '../../server/initial-membership-apply-lab.mjs';
import {publishManifestLab} from '../../server/manifest-publisher-lab.mjs';
import {createHash} from 'node:crypto';
import {prepareInitialMembershipLab} from '../../server/initial-membership-preflight-lab.mjs';
const project='demo-atasst-draft-010',day='2027-01-10',hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
let app,db,req,evidence;
const signed=e=>({...e,digest:hash({people:e.people,groups:e.groups,memberships:e.memberships})});
before(async()=>{
 if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.ATASST_DRAFT_CONFIRM!==project)throw Error('DEMO_ONLY');
 app=initializeApp({projectId:project},'initial-membership-preflight');db=getFirestore(app);
 const people=Array.from({length:150},(_,i)=>({person_id:'p'+i,display_name:'Synthetic '+i,gender:'남자',group_id:'g1',group_name:'Synthetic group'}));
 const source={schema:'atasst-private-source-v1',people,seats:Array.from({length:300},(_,i)=>({seat_id:'s'+i,kind:['left','center','right'][i%3],label:'S'+i,source_row:1+Math.floor(i/100),source_col:1+i%100,source_col_span:1})),vehicles:[],appointments:[],meeting_dates:[{date:day,meeting_type:'WEEKEND'}]};
 const payload_json=JSON.stringify(source),sha256=createHash('sha256').update(payload_json).digest('hex');
 evidence=signed({people:people.map(p=>({person_id:p.person_id,display_name:p.display_name,is_active:true})),groups:[{group_id:'g1',group_name:'Synthetic group',active_state:'ACTIVE'}],memberships:people.map(p=>({membership_id:'m-'+p.person_id,person_id:p.person_id,group_id:'g1',valid_from:'2020-01-01',valid_to:null,evidence_sha256:'a'.repeat(64)}))});
 const b=db.batch();b.create(db.doc('sourceImportState/current'),{sha256,revision:1});b.create(db.doc('sourceImportBatches/'+sha256),{schema:source.schema,sha256,payload_json});b.create(db.doc('people/p0'),{person_id:'p0',display_name:'Synthetic 0',is_active:true,user_account_uid:'master'});b.create(db.doc('userAccounts/master'),{role:'MASTER_ADMIN',account_status:'ACTIVE',person_id:'p0'});await b.commit();
 req={db,projectId:project,actorUid:'master',expectedSourceSha:sha256,expectedSourceRevision:1,referenceDay:day,meetingType:'WEEKEND',confirmedInventory:true,evidence};
});
after(async()=>{await db?.terminate();if(app)await deleteApp(app);});
test('150-person and 300-seat first registration plan is read-only, requires staged apply and never activates',async()=>{
 const x=await prepareInitialMembershipLab(req);
 assert.equal(x.counts.newPeople,149);assert.equal(x.counts.memberships,150);assert.equal(x.counts.accounts,1);assert.equal(x.plannedCreates,752);assert.equal(x.requiresStagedApply,true);assert.equal(x.actualWrites,0);assert.equal(x.activationAllowed,false);
 assert.deepEqual((await db.listCollections()).map(c=>c.id).sort(),['people','sourceImportBatches','sourceImportState','userAccounts']);
 assert.equal((await db.collection('people').get()).size,1);
});
test('reject missing evidence, changed digest, unverified date, overlap, mismatched current group, orphan projection and broken links',async()=>{
 await assert.rejects(prepareInitialMembershipLab({...req,confirmedInventory:false}),/CONFIRMATION_REQUIRED/);
 await assert.rejects(prepareInitialMembershipLab({...req,evidence:{...evidence,digest:'0'.repeat(64)}}),/EVIDENCE_DIGEST/);
 const missing=signed({...evidence,memberships:evidence.memberships.slice(1)});
 await assert.rejects(prepareInitialMembershipLab({...req,evidence:missing}),/INVENTORY_LIMIT|CURRENT_MEMBERSHIP_UNRESOLVED/);
 const overlap=signed({...evidence,memberships:[...evidence.memberships,{...evidence.memberships[0],membership_id:'overlap',valid_from:'2021-01-01'}]});
 await assert.rejects(prepareInitialMembershipLab({...req,evidence:overlap}),/OVERLAPPING_HISTORY/);
 const mismatch=signed({...evidence,groups:[{...evidence.groups[0],group_name:'Different'}]});
 await assert.rejects(prepareInitialMembershipLab({...req,evidence:mismatch}),/CURRENT_MEMBERSHIP_UNRESOLVED/);
 const orphan=db.doc('attendanceParticipants/phantom/groupMemberships/orphan');await orphan.create({fixture:true});try{await assert.rejects(prepareInitialMembershipLab(req),/ORPHAN_PROJECTION_REVIEW/);}finally{await orphan.delete();}
 await db.doc('people/p0').update({user_account_uid:'other'});try{await assert.rejects(prepareInitialMembershipLab(req),/ACCOUNT_LINK_MISMATCH/);}finally{await db.doc('people/p0').update({user_account_uid:'master'});}
 assert.equal((await db.doc('sparkMembershipEpoch/current').get()).exists,false);
});

test('staged create-only registration resumes after interruption, blocks drift, checks inventory and publishes a separate trusted manifest',async()=>{
 const make=()=>createInitialMembershipApplyLab({db,types:{Timestamp},enabled:true}),api=make(),op='synthetic-bootstrap';
 await assert.rejects(api.stage(req,{operationId:op}),/STAGE_CONFIRMATION/);
 let s=await api.stage(req,{operationId:op,confirmed:true});assert.equal(s.state,'STAGED');assert.equal(s.plannedCreates,752);assert.equal(s.totalChunks,8);
 assert.equal((await db.collection('people').get()).size,1);
 await assert.rejects(api.finalize({operationId:op,confirmed:true}),/APPLY_INCOMPLETE/);
 await assert.rejects(api.stage(req,{operationId:'other',confirmed:true}),/STAGE_EXISTS/);
 s=await api.applyNext({operationId:op,expectedIndex:0,confirmed:true});assert.equal(s.nextIndex,1);
 const fresh=make();assert.equal((await fresh.inspect(op)).nextIndex,1);
 await assert.rejects(fresh.applyNext({operationId:op,expectedIndex:0,confirmed:true}),/STALE_CURSOR/);
 await db.doc('people/p0').update({display_name:'Tampered'});
 try{await assert.rejects(fresh.applyNext({operationId:op,expectedIndex:1,confirmed:true}),/BASELINE_CHANGED/);}finally{await db.doc('people/p0').update({display_name:'Synthetic 0'});}
 assert.equal((await fresh.inspect(op)).nextIndex,1);
 const staged=db.doc('membershipBootstrapLab/current/chunks/1'),original=(await staged.get()).data();
 await staged.update({body:'[]'});try{await assert.rejects(fresh.applyNext({operationId:op,expectedIndex:1,confirmed:true}),/CHUNK_INVALID/);}finally{await staged.set(original);}
 const colliding=JSON.parse(original.body)[0],collision=db.doc(colliding.path);
 await collision.create({syntheticCollision:true});try{await assert.rejects(fresh.applyNext({operationId:op,expectedIndex:1,confirmed:true}),/TARGET_COLLISION/);}finally{await collision.delete();}
 while(s.nextIndex<s.totalChunks)s=await fresh.applyNext({operationId:op,expectedIndex:s.nextIndex,confirmed:true});
 assert.equal((await db.doc('sparkMembershipEpoch/current').get()).exists,false);
 const extra=db.doc('groups/extra');await extra.create({fixture:true});
 try{await assert.rejects(fresh.finalize({operationId:op,confirmed:true}),/FINAL_INVENTORY_MISMATCH/);}finally{await extra.delete();}
 const result=await fresh.finalize({operationId:op,confirmed:true});assert.equal(result.state,'APPLIED');assert.equal(result.activationAllowed,false);
 assert.equal((await db.collection('people').get()).size,150);assert.equal((await db.collection('personGroupMemberships').get()).size,150);
 assert.deepEqual((await db.doc('people/p0').get()).data(),{person_id:'p0',display_name:'Synthetic 0',is_active:true,user_account_uid:'master'});
 assert.equal((await db.doc('sparkMembershipEpoch/current').get()).data().version,0);
 assert.equal((await db.doc('sparkDayManifestPointers/'+day).get()).exists,false);
 const published=await publishManifestLab({db,types:{Timestamp},projectId:project,meetingDate:day,meetingType:'WEEKEND',expectedSourceSha:req.expectedSourceSha,expectedSourceRevision:1,confirmed:true,requireMembershipEpoch:true});
 assert.equal(published.manifestSha,result.manifestSha);assert.equal(published.personCount,150);
});
