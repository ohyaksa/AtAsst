import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {buildHistoricalManifestCandidate as build,verifyPinnedHistoricalManifestCandidate as verify} from '../../attendance-historical-manifest-candidate.mjs';
const date='2026-12-07',meetingType='WEEKEND',schema='atasst-private-source-v1';
function fixture(n=80){
 const source={schema,people:Array.from({length:n},(_,i)=>({person_id:'p'+i,display_name:'합성 '+i,gender:'남자',group_id:'g2',group_name:'Current group'})),seats:Array.from({length:300},(_,i)=>({seat_id:'s'+i,kind:['left','center','right'][i%3],label:'S'+i,source_row:1+Math.floor(i/100),source_col:1+i%100,source_col_span:1})),vehicles:[],appointments:[],meeting_dates:[{date,meeting_type:meetingType}]};
 const payload_json=JSON.stringify(source),batch={schema,payload_json,sha256:createHash('sha256').update(payload_json).digest('hex')};
 const groupDocs=['g1','g2'].map(id=>({id,data:{group_id:id}}));
 const membershipDocs=source.people.flatMap(p=>[
  {id:p.person_id+'-old',data:{membership_id:p.person_id+'-old',person_id:p.person_id,group_id:'g1',valid_from:'2026-01-01',valid_to:'2026-12-08',revision:1}},
  {id:p.person_id+'-new',data:{membership_id:p.person_id+'-new',person_id:p.person_id,group_id:'g2',valid_from:'2026-12-08',valid_to:null,revision:1}}
 ]);
 return {batch,meetingDate:date,meetingType,membershipDocs,groupDocs,inventoryComplete:true};
}
test('80/100/150 roster and 300 seats preserve source order and date-specific group, not current source group',async()=>{
 for(const n of [80,100,150]){const f=fixture(n),x=await build(f);assert.equal(x.manifest.roster_ids.length,n);assert.equal(x.manifest.seat_ids.length,300);assert.equal(x.manifest.memberships.length,n);assert(x.manifest.memberships.every(h=>h.group_id==='g1'));assert.equal(x.official,false);assert.equal(x.authorityVerified,false);assert(Object.isFrozen(x.manifest.memberships[0]));}
});
test('missing and overlapping memberships are blocked',async()=>{
 const f=fixture(3);await assert.rejects(build({...f,membershipDocs:f.membershipDocs.slice(1)}),/MEMBERSHIP_AT_MEETING_UNRESOLVED/);
 const duplicate={id:'extra',data:{...f.membershipDocs[0].data,membership_id:'extra'}};
 await assert.rejects(build({...f,membershipDocs:[...f.membershipDocs,duplicate]}),/MEMBERSHIP_AT_MEETING_UNRESOLVED/);
});
test('bad document keys, unknown groups, revision and incomplete inventory fail closed',async()=>{
 const f=fixture(3);
 await assert.rejects(build({...f,inventoryComplete:false}),/HISTORY_INVENTORY_REQUIRED/);
 await assert.rejects(build({...f,groupDocs:f.groupDocs.slice(1)}),/INVALID_MEMBERSHIP_REFERENCE/);
 for(const patch of [{membership_id:'wrong'},{revision:-1},{valid_to:'2026-02-30'},{valid_from:'2027-01-01'}]){
  const a=f.membershipDocs.map((d,i)=>i===0?{...d,data:{...d.data,...patch}}:d);await assert.rejects(build({...f,membershipDocs:a}));
 }
});
test('KST midnight timestamp normalization and exclusive transfer boundary',async()=>{
 const f=fixture(2),stamp=d=>({nanoseconds:0,toMillis:()=>Date.parse(d+'T00:00:00+09:00')});
 const membershipDocs=f.membershipDocs.map(d=>({...d,data:{...d.data,valid_from:stamp(d.data.valid_from),valid_to:d.data.valid_to===null?null:stamp(d.data.valid_to)}}));
 assert.equal((await build({...f,membershipDocs})).manifest.memberships[0].valid_from,'2026-01-01');
 const a=membershipDocs.map((d,i)=>i===0?{...d,data:{...d.data,valid_to:stamp(date)}}:i===1?{...d,data:{...d.data,valid_from:stamp(date)}}:d);
 assert.equal((await build({...f,membershipDocs:a})).manifest.memberships[0].group_id,'g2');
 const b=membershipDocs.map((d,i)=>i===0?{...d,data:{...d.data,valid_from:{nanoseconds:1,toMillis:()=>Date.parse('2026-01-01T00:00:00+09:00')}}}:d);
 await assert.rejects(build({...f,membershipDocs:b}),/INVALID_MEMBERSHIP_DATE/);
});
test('pinned historical manifest retains previous group after later corrections; tampering fails',async()=>{
 const f=fixture(3),x=await build(f),req={...f,manifest:x.manifest,pinnedSha:x.manifestSha};
 const later=f.membershipDocs.map(d=>({...d,data:{...d.data,group_id:'g2'}}));
 assert.equal((await build({...f,membershipDocs:later})).manifest.memberships[0].group_id,'g2');
 assert.equal((await verify(req)).manifest.memberships[0].group_id,'g1');
 const altered=JSON.parse(JSON.stringify(x.manifest));altered.memberships[0].group_id='g2';
 await assert.rejects(verify({...req,manifest:altered}),/PINNED_MANIFEST_DIGEST_MISMATCH/);
 await assert.rejects(verify({...req,manifest:{...x.manifest,roster_ids:x.manifest.roster_ids.slice(1)}}),/PINNED_MANIFEST_MISMATCH/);
});
test('incorrect source digest and wrong/ambiguous meeting date rejected; no authority asserted',async()=>{
 const f=fixture(2);await assert.rejects(build({...f,batch:{...f.batch,payload_json:f.batch.payload_json+' '}}));
 await assert.rejects(build({...f,meetingType:'OTHER'}),/SCHEDULE_MISSING_OR_AMBIGUOUS/);
 const x=await build(f);await assert.rejects(verify({...f,manifest:x.manifest,pinnedSha:'0'.repeat(64)}),/PINNED_MANIFEST_DIGEST_MISMATCH/);
 assert.equal((await verify({...f,manifest:x.manifest,pinnedSha:x.manifestSha})).authorityVerified,false);
});
