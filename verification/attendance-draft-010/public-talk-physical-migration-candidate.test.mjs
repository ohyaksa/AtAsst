import {test} from 'node:test';
import assert from 'node:assert/strict';
import {emptyTalkState,planTalkChange,talkReports} from '../../public-talk-db-candidate.mjs';
import {talkBatchCandidate} from '../../atasst-spark-weekend-commit-candidate.mjs';
import {layoutTalkState,reconstructTalkState,planTalkPhysicalMigration,verifyTalkPhysicalMigration,estimateTalkLayoutCapacity} from '../../public-talk-physical-migration-candidate.mjs';
const topics=Array.from({length:194},(_,i)=>({number:i+1,title:i>=162?'(사용하지 않음)':'Synthetic topic '+(i+1),active:i<162})),day='2027-01-10',src='a'.repeat(64);
async function fixture(){
 const input={date:day,topic_number:1,speaker_name:'Synthetic speaker',congregation:'Synthetic congregation'},dates=[{date:day,meeting_type:'WEEKEND'}];
 let state=planTalkChange(emptyTalkState(topics),input,{meetingDates:dates,operationId:'first',speakerSelection:{kind:'NEW',id:'speaker',confirmNew:true}}).state;
 state=planTalkChange(state,{...input,topic_number:2,status:'HELD'},{meetingDates:dates,expectedRevision:1,confirmed:true,operationId:'second',speakerSelection:{kind:'EXISTING',id:'speaker'}}).state;
 const raw=await talkBatchCandidate(state),pointer={schema:'atasst-public-talk-pointer-v1',sha256:raw.sha256,catalog_sha256:raw.catalog_sha256,revision:2,source_sha256:src,source_revision:4};
 return {state,raw,pointer,sourceRevision:4,sourceSha:src,inventory:[],confirmed:true};
}
test('map exact four approved collections, reconstruct historical revisions and retain exact legacy raw',async()=>{
 const f=await fixture(),plan=await planTalkPhysicalMigration(f),paths=plan.documents.map(x=>x.path);
 for(const p of ['publicTalkTopics/194','externalSpeakers/speaker','publicTalkAssignments/'+day,'publicTalkHistory/'+day+'/versions/1','publicTalkHistory/'+day+'/versions/2'])assert(paths.includes(p));
 assert.deepEqual(reconstructTalkState(plan.documents),f.state);
 assert.deepEqual(plan.legacyRaw,f.raw);
 const verified=await verifyTalkPhysicalMigration(plan,[...plan.documents].reverse());assert.deepEqual(verified.reports,talkReports(f.state));assert.equal(verified.activationAllowed,false);
 assert.deepEqual(verified.counts,{topics:194,speakers:1,assignments:1,history:2});
});
test('reject missing, extra, edited documents or stale source and existing destination',async()=>{
 const f=await fixture(),p=await planTalkPhysicalMigration(f);
 await assert.rejects(planTalkPhysicalMigration({...f,sourceRevision:5}),/POINTER_MISMATCH/);
 await assert.rejects(planTalkPhysicalMigration({...f,inventory:[{path:'existing'}]}),/EMPTY_TARGET/);
 for(const docs of [p.documents.slice(1),[...p.documents,p.documents[0]],[...p.documents,{path:'unknown/extra',data:{}}],p.documents.map(d=>d.path==='publicTalkTopics/1'?{...d,data:{...d.data,row:{...d.data.row,title:'Altered'}}}:d)])await assert.rejects(verifyTalkPhysicalMigration(p,docs));
});
test('twenty-year synthetic weekly history exceeds staging batch cap but normalized rows stay bounded',()=>{
 const state=emptyTalkState(topics);state.speakers.push({speaker_id:'speaker',name:'Synthetic speaker',congregation:'Synthetic congregation'});
 for(let i=0;i<1040;i++){const n=i%162+1,date=new Date(Date.parse(day+'T00:00:00Z')+i*7*86400000).toISOString().slice(0,10),row={date,topic_number:n,title:topics[n-1].title,speaker_kind:'EXTERNAL',speaker_id:'speaker',speaker_name:'Synthetic speaker',congregation:'Synthetic congregation',status:'HELD',revision:1,operation_id:'op-'+i};state.assignments.push(row);state.history.push({...row});}
 const metrics=estimateTalkLayoutCapacity(state);assert.equal(metrics.legacyFits,false);assert.equal(metrics.documentCount,2275);assert(metrics.maxStructuredDocumentBytes<2048);assert.deepEqual(reconstructTalkState(layoutTalkState(state)),state);
});
