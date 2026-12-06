import {test} from 'node:test';import assert from 'node:assert/strict';import {bindingFromSource,createObservationStore} from '../../attendance-mode-store.mjs';
test('watch suppresses identical verified events but rechecks after offline and real changes',()=>{const source={people:[{person_id:'p'}],seats:[]},sourceSha='a'.repeat(64),binding=bindingFromSource(source,sourceSha),callbacks=[],stops=[];let changes=0,offline=0,errors=0;
 const sdk={doc:(_,...p)=>p.join('/'),collection:(_,...p)=>p.join('/'),onSnapshot:(ref,_o,cb,err)=>{callbacks.push({ref,cb,err});return ()=>stops.push(ref);}};
 const store=createObservationStore({db:{},sdk,getUid:()=> 'm',sessionValid:x=>x==='m'}),ctx={uid:'m',meetingId:'m1',revisionId:'r1',binding};
 const snap=(v,cache=false,pending=false)=>({exists:()=>v!=null,data:()=>v,metadata:{fromCache:cache,hasPendingWrites:pending}});
 const query=(docs=[],cache=false,pending=false)=>({docs:docs.map(([id,data])=>({id,data:()=>data})),metadata:{fromCache:cache,hasPendingWrites:pending}});
 const m={meeting_id:'m1',active_revision_id:'r1',pending_revision_id:null},r={meeting_id:'m1',state:'OPEN',source_sha256:sourceSha,roster_ids:['p'],seat_ids:[]},p={sha256:sourceSha},row={revision:1,operation_id:'op',status:'ZOOM'};
 const stop=store.watch(ctx,2,{onChange:()=>changes++,onOffline:()=>offline++,onError:()=>errors++});assert.equal(callbacks.length,5);
 [snap(m),snap(r),snap(p),snap(null),query()].forEach((x,i)=>callbacks[i].cb(x));assert.equal(changes,1);
 [snap(m),snap(r),snap(p),snap(null),query()].forEach((x,i)=>callbacks[i].cb(x));assert.equal(changes,1);
 callbacks[4].cb(query([['p',row]]));assert.equal(changes,2);callbacks[4].cb(query([['p',row]]));assert.equal(changes,2);
 callbacks[4].cb(query([['p',row]],true));assert.equal(offline,1);callbacks[4].cb(query([['p',row]]));assert.equal(changes,3);
 callbacks[4].cb(query([['p',row]],false,true));assert.equal(offline,2);callbacks[4].cb(query([['p',row]]));assert.equal(changes,4);
 callbacks[1].cb(snap({...r,state:'CLOSED'}));assert.equal(errors,1);assert.equal(stops.length,5);callbacks[4].cb(query());assert.equal(changes,4);stop();assert.equal(stops.length,5);
});

test('an earlier watcher load finishing after save cannot restore the preceding revision', async()=>{
 const {createDraftUIBridge}=await import('../../attendance-ui-bridge.mjs');
 const source={people:[{person_id:'p'}],seats:[]},sourceSha='a'.repeat(64);
 const record=(inPerson,revision)=>({mode:1,values:new Map(),revisions:new Map(),counts:[inPerson,0,0,0,0,0],countRevision:revision});
 let saved=record(0,1),local,watcher,finishRead,delay=false;
 const bridge=createDraftUIBridge({
  source:()=>({source,sourceSha}),capture:()=>local,restore:(_,data)=>{local=data;},
  store:{connect:async(_m,_r,binding)=>({binding}),
   watch:(_c,_n,handlers)=>{watcher=handlers;return ()=>{};},
   load:async()=>{if(!delay)return saved;delay=false;return new Promise(resolve=>{finishRead=resolve;});},
   save:async()=>{saved=record(1,2);}
  }
 });
 await bridge.open('m','r',1);
 delay=true;watcher.onChange();
 local=record(1,1);await bridge.save(1);
 finishRead(record(0,1));
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(local.countRevision,2);assert.equal(local.counts[0],1);
});

test('offline peer invalidates its in-flight read until a fresh verified notification',async()=>{
 const {createAttendanceRuntime}=await import('../../attendance-runtime.mjs');
 const watchers=new Map(),local=new Map();
 const record=(mode,status)=>({mode,countRevision:1,counts:[0,0],values:new Map([['p',status]]),revisions:new Map([['p',1]])});
 let release,delay=false;
 const store={
  resolveToday:async()=>({meetingId:'m',revisionId:'r'}),
  connect:async(meetingId,revisionId,binding)=>({meetingId,revisionId,binding}),
  load:async(_,mode)=>{
   if(mode===3&&delay){delay=false;return new Promise(resolve=>{release=resolve;});}
   return record(mode,'ZOOM');
  },
  watch:(_,mode,handlers)=>{watchers.set(mode,handlers);return ()=>{};}
 };
 const runtime=createAttendanceRuntime({store,source:()=>({source:{people:[{person_id:'p'}],seats:[]},sourceSha:'a'.repeat(64)}),
  today:()=>({state:'ONE',date:'2026-12-06',types:['A']}),capture:n=>local.get(n),restore:(n,r)=>local.set(n,r),
  authorized:()=>true,linkedModes:()=>[2,3],isPending:()=>false,clearPending:()=>{}});
 await runtime.connect(2);
 delay=true;watchers.get(3).onChange();watchers.get(3).onOffline();
 release(record(3,'ABSENT'));await new Promise(resolve=>setImmediate(resolve));
 assert.equal(runtime.current().peerState,'OFFLINE');assert.equal(runtime.current().projectionReady,false);
 assert.equal(local.get(3).values.get('p'),'ZOOM');
 watchers.get(3).onChange();await new Promise(resolve=>setImmediate(resolve));
 assert.equal(runtime.current().projectionReady,true);runtime.clear();
});
