import {test} from 'node:test';import assert from 'node:assert/strict';import {summarizeMode,compareSavedModes,assessFinalization,periodSummary,GUEST_CATEGORIES,resolvePriorityPreview} from '../../attendance-comparison.mjs';
const source={people:[{person_id:'p1'},{person_id:'p2'}],seats:[{seat_id:'s1',kind:'left'}]};
const one={mode:1,counts:[0,1,0,0,0,1],countRevision:1},two={mode:2,values:new Map([['p1','IN_PERSON'],['p2','ZOOM']]),counts:[0,0],countRevision:1},three={mode:3,values:new Map([['p1','s1'],['p2','ZOOM']])};
test('mode1 and mode2 matching saved numbers',()=>assert.equal(compareSavedModes([1,2],{1:one,2:two},source).state,'MATCH'));
test('mismatch in total is never accepted',()=>assert.equal(compareSavedModes([1,2],{1:one,2:{...two,counts:[1,0]}},source).state,'MISMATCH'));
test('unselected people remain pending',()=>assert.equal(compareSavedModes([1,2],{1:one,2:{...two,values:new Map()}},source).state,'PENDING'));
test('mode1 zero without saved revision pending',()=>assert.equal(compareSavedModes([1],{1:{...one,countRevision:0}},source).state,'PENDING'));
test('mode3 regular-only scope never invents zero guests',()=>{const x=compareSavedModes([1,2,3],{1:one,2:two,3:three},source);assert.equal(x.state,'PENDING');assert.equal(x.summaries[3].guest,null);assert.equal(x.summaries[3].zones.left,1);assert(x.checks.some(c=>c.label==='성원별 불일치 건수'&&c.state==='MATCH'));});
test('mode2 vs mode3 identity difference detected',()=>assert.equal(compareSavedModes([2,3],{2:{...two,values:new Map([['p1','ZOOM'],['p2','IN_PERSON']])},3:three},source).state,'MISMATCH'));
test('duplicate seat and foreign IDs rejected',()=>{assert.throws(()=>summarizeMode(3,{...three,values:new Map([['p1','s1'],['p2','s1']])},source));assert.throws(()=>summarizeMode(2,{...two,values:new Map([['unknown','ZOOM']])},source));});
test('finalization preview blocked by absent trusted contract',()=>{const x=assessFinalization(compareSavedModes([1,2],{1:one,2:two},source));assert(!x.eligibleForTrustedFinalizer);assert(!x.official);assert.equal(x.blockers.length,4);});
test('six original guest categories preserved',()=>assert.equal(GUEST_CATEGORIES.length,6));
test('latest CLOSED per meeting, OPEN does not replace, all and regular separate',()=>{const r=(n,state,inPerson)=>({meeting_id:'m',meeting_date:'2026-12-06',revision_no:n,state,summary:{all:{inPerson,zoom:2,absent:1},regular:{inPerson:3,zoom:1,absent:1}}});const rows=[r(1,'CLOSED',4),r(2,'CLOSED',5),r(3,'OPEN',9)];assert.deepEqual(periodSummary(rows,'2026-12-01','2026-12-31'),{meetingCount:1,inPerson:5,zoom:2,total:7,absent:1});assert.equal(periodSummary(rows,'2026-12-01','2026-12-31','regular').total,4);});
test('missing regular summary never approximated',()=>assert.throws(()=>periodSummary([{meeting_id:'m',meeting_date:'2026-12-06',revision_no:1,state:'CLOSED',summary:{}}],'2026-12-01','2026-12-31','regular')));

test('zero guest aggregate must be explicitly saved',()=>assert.equal(compareSavedModes([2],{2:{...two,countRevision:0}},source).state,'PENDING'));

test('priority 3 > 2 > 1 preserves independent conflicts',()=>{const b={...two,values:new Map([['p1','ZOOM'],['p2','IN_PERSON']])};const result=resolvePriorityPreview([1,2,3],{1:one,2:b,3:three},source);assert.deepEqual(result.priority,[3,2,1]);assert.deepEqual(result.people.get('p1'),{status:'IN_PERSON',sourceMode:3,seatId:'s1'});assert.equal(result.people.get('p2').status,'ZOOM');assert.equal(result.conflicts.length,2);assert(result.blockers.includes('INDEPENDENT_RECORD_CONFLICT'));assert(result.blockers.includes('MODE3_GUEST_CONTRACT_PENDING'));assert(!result.official);assert.equal(b.values.get('p1'),'ZOOM');});
test('mode2 fallback without inventing seats',()=>{const b={...two,values:new Map([['p1','IN_PERSON'],['p2','IN_PERSON']])},c={...three,values:new Map([['p1','s1']])};const p=resolvePriorityPreview([2,3],{2:b,3:c},source);assert.deepEqual(p.people.get('p2'),{status:'IN_PERSON',sourceMode:2,seatId:null});assert.deepEqual(p.pendingSeats,['p2']);assert(p.blockers.includes('SEAT_ASSIGNMENT_PENDING'));});
test('mode1 alone uses saved aggregate without inventing identity',()=>{const p=resolvePriorityPreview([1],{1:one},source);assert.deepEqual(p.totals,{inPerson:1,zoom:1,total:2});assert.equal(p.people.size,0);assert.equal(p.guest,null);assert(!p.official);});
test('no aggregate fills missing identity or unsaved guest data',()=>{const b={...two,countRevision:0,values:new Map([['p1','IN_PERSON']])};const p=resolvePriorityPreview([1,2],{1:one,2:b},source);assert.equal(p.totals,null);assert.deepEqual(p.unselected,['p2']);assert(p.blockers.includes('GUEST_TOTAL_UNCONFIRMED'));});

test('six category details aggregate exactly and mode3 guest priority',()=>{const g=[1,0,0,1,2,0,0,0,0,0,0,0],a={...three,counts:[3,1],guestCounts:g,countRevision:1};const b={...two,counts:[0,0],guestCounts:Array(12).fill(0)};const result=resolvePriorityPreview([2,3],{2:b,3:a},source);assert.equal(result.guestSource,3);assert.equal(result.guest.categories.length,6);assert.equal(result.totals.total,6);assert.equal(result.guest.categories[2].inPerson,2);assert.throws(()=>summarizeMode(3,{...a,counts:[2,1]},source),/GUEST_TOTAL_MISMATCH/);assert.equal(compareSavedModes([2,3],{2:b,3:a},source).state,'MISMATCH');});

test('mode3 zero explicitly saved enables full zone comparison; missing guest aggregate never means zero',()=>{const a={...three,counts:[0,0],guestCounts:Array(12).fill(0),countRevision:1};const r=compareSavedModes([1,2,3],{1:one,2:two,3:a},source);assert.equal(r.state,'MATCH');assert(r.checks.filter(x=>x.label.startsWith('구역 ')).every(x=>x.state==='MATCH'));assert.equal(summarizeMode(3,three,source).ready,false);});

test('mode3 combined guest and seat edits plan valid aggregate plus releases before claims',async()=>{
 const {planChanges,bindingFromSource}=await import('../../attendance-mode-store.mjs');
 const b=bindingFromSource({people:[{person_id:'p1'},{person_id:'p2'}],seats:[{seat_id:'s1'}]},'a'.repeat(64));
 const old={mode:3,counts:[0,0],guestCounts:null,countRevision:0,values:new Map([['p1','s1']]),revisions:new Map([['p1',1]])};
 const next={mode:3,counts:[1,0],guestCounts:[1,0,...Array(10).fill(0)],values:new Map([['p1','ZOOM'],['p2','s1']])};
 const changes=planChanges(old,next,b);assert.equal(changes.length,3);assert.equal(changes[0].personId,undefined);assert.equal(changes[1].personId,'p1');assert.equal(changes[2].personId,'p2');
});

test('mode3 releases occupied destinations in dependency order and detects cycles before writes', async()=>{
 const {planChanges,bindingFromSource}=await import('../../attendance-mode-store.mjs');
 const binding=bindingFromSource({people:['a','b','c'].map(person_id=>({person_id})),seats:['s1','s2','s3','s4'].map(seat_id=>({seat_id}))},'a'.repeat(64));
 const before={mode:3,values:new Map([['a','s1'],['b','s2'],['c','s3']]),revisions:new Map([['a',1],['b',2],['c',3]])};
 const after=values=>({mode:3,values:new Map(values)});
 const moves=planChanges(before,after([['a','s2'],['b','s3'],['c','s4']]),binding);
 assert.deepEqual(moves.map(m=>[m.personId,m.expectedRevision]),[['c',3],['b',2],['a',1]]);
 const swap=after([['a','s2'],['b','s1'],['c','ZOOM']]);
 assert.throws(()=>planChanges(before,swap,binding),/SEAT_MOVE_CYCLE/);
 assert.deepEqual(planChanges(before,swap,binding,true),[{personId:'c',expectedRevision:3,value:'ZOOM'},
  {moves:[{personId:'a',fromSeat:'s1',toSeat:'s2',revision:1},{personId:'b',fromSeat:'s2',toSeat:'s1',revision:2}]}]);
});

test('all seven mode selections use one attendance total and preserve individual observations',()=>{
 const records={1:one,2:two,3:{...three,counts:[0,0],guestCounts:Array(12).fill(0),countRevision:1}};
 for(const modes of [[1],[2],[3],[1,2],[1,3],[2,3],[1,2,3]]){
  assert.equal(compareSavedModes(modes,records,source).state,modes.length===1?'SINGLE':'MATCH');
  assert.deepEqual(resolvePriorityPreview(modes,records,source).totals,{inPerson:1,zoom:1,total:2});
 }
});
