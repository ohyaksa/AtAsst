import {test} from 'node:test';import assert from 'node:assert/strict';import {summarizeMode,compareSavedModes,assessFinalization,periodSummary,GUEST_CATEGORIES} from '../../attendance-comparison.mjs';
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
