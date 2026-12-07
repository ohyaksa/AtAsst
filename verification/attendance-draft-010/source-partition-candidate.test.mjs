import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {layoutSourcePartition,reconstructSourcePartition,planLegacySourcePartition,verifyLegacySourcePartition} from '../../source-partition-candidate.mjs';
const source={schema:'atasst-private-source-v1',source_note:'Synthetic',future:{retained:true},people:[{person_id:'p1',display_name:'Synthetic',gender:'남자',group_id:'g1',group_name:'G1',future:'keep'}],vehicles:[],seats:['left','center','right'].map((kind,i)=>({seat_id:'s'+i,kind,label:'S'+i,source_row:1,source_col:i+1,source_col_span:1})),meeting_dates:[{date:'2027-02-07',meeting_type:'WEEKEND'},{date:'2027-01-10',meeting_type:'WEEKEND'}],appointments:[{date:'2027-02-07',meeting_type:'WEEKEND',person_id:'p1',assignment_text:'사회자',future:42},{date:'2027-01-10',meeting_type:'WEEKEND',person_id:'p1',assignment_text:'기도'}]};
const payload_json=JSON.stringify(source,null,1),raw={schema:source.schema,payload_json,sha256:createHash('sha256').update(payload_json).digest('hex')};
const opts={raw,pointer:{sha256:raw.sha256,revision:5},inventory:[],confirmed:true};
test('month partition preserves original row order, unknown fields and exact legacy bytes',async()=>{
 const p=await planLegacySourcePartition(opts);
 assert.deepEqual(p.legacyRaw,raw);assert.deepEqual(await reconstructSourcePartition(p),source);
 assert(p.manifest.index.some(x=>x.key==='appointments'&&x.period==='2027-01'));assert(p.manifest.index.some(x=>x.key==='appointments'&&x.period==='2027-02'));
 assert.equal((await verifyLegacySourcePartition(p,[...p.chunks].reverse())).counts.appointments,2);
 assert.equal(p.activationAllowed,false);
});
test('reject missing/duplicate/tampered chunks, stale pointer and nonempty inventory',async()=>{
 const p=await planLegacySourcePartition(opts);
 for(const x of [p.chunks.slice(1),[...p.chunks,p.chunks[0]],[{...p.chunks[0],payload_json:p.chunks[0].payload_json+' '},...p.chunks.slice(1)]])await assert.rejects(verifyLegacySourcePartition(p,x));
 await assert.rejects(planLegacySourcePartition({...opts,pointer:{sha256:'a'.repeat(64),revision:5}}),/POINTER_MISMATCH/);
 await assert.rejects(planLegacySourcePartition({...opts,inventory:[{}]}),/EMPTY_TARGET/);
 await assert.rejects(layoutSourcePartition({...source,meeting_dates:[]}),/APPOINTMENT/);
});
test('twenty years of two weekly meetings and twelve appointments each exceed legacy source and row caps; monthly chunks reconstruct',async()=>{
 const x={...source,meeting_dates:[],appointments:[]};
 for(let i=0;i<1040;i++)for(const offset of [0,3]){
  const date=new Date(Date.parse('2027-01-03T00:00:00Z')+(i*7+offset)*86400000).toISOString().slice(0,10),meeting_type=offset?'MIDWEEK':'WEEKEND';
  x.meeting_dates.push({date,meeting_type});
  for(let j=0;j<12;j++)x.appointments.push({date,meeting_type,person_id:'p1',assignment_text:'Synthetic assignment '+j,source_row:j+1,source_column:1});
 }
 const p=await layoutSourcePartition(x);
 assert.equal(x.appointments.length,24960);assert(Buffer.byteLength(JSON.stringify(x))>262143);
 assert(p.chunks.every(c=>Buffer.byteLength(c.payload_json)<=65536));
 assert.deepEqual(await reconstructSourcePartition(p),x);
});
