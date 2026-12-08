/* Guarded UI bridge. Only confirmed server state is restored. No private roster or draft data is written to browser storage. */
import {bindingFromSource,planChanges} from './attendance-mode-store.mjs';
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const sameMap=(a,b)=>a.size===b.size&&[...a].every(([k,v])=>b.get(k)===v&&b.has(k));
function sameBaseline(a,b){return a.mode===b.mode&&a.countRevision===b.countRevision&&eq(a.counts,b.counts)&&eq(a.guestCounts??null,b.guestCounts??null)&&sameMap(a.values,b.values)&&sameMap(a.revisions,b.revisions);}
function dirtyState(b,u){
 if(!b||!u||b.mode!==u.mode)return true;
 return ((b.mode!==3||b.guestCounts!=null||u.guestCounts!=null)&&!eq(b.counts,u.counts))||!eq(b.guestCounts??null,u.guestCounts??null)||(b.mode!==1&&!sameMap(b.values,u.values));
}
export function createDraftUIBridge({store,source,capture,restore,operationId=()=>crypto.randomUUID(),notify=()=>{}}){
 let session=null,baseline=null,busy=false,blocked=false,offline=false,remotePending=false,epoch=0,unsubscribe=null,refreshing=false,queued=false;
 function stop(){if(unsubscribe){unsubscribe();unsubscribe=null;}}
 function clear(){epoch++;stop();session=null;baseline=null;blocked=false;offline=false;remotePending=false;busy=false;refreshing=false;queued=false;}
 function dirty(){if(!baseline)return false;try{return dirtyState(baseline,capture(baseline.mode));}catch{return true;}}
 function current(){return {connected:!!session,mode:baseline?.mode??null,busy,blocked,offline,remotePending,dirty:dirty()};}
 function emit(){notify(current());}
 function guard(e){if(e!==epoch)throw Error('STALE_UI_SESSION');}
 function start(c,n,e){
  if(typeof store.watch!=='function')return;
  unsubscribe=store.watch(c,n,{
   onChange:()=>{if(e!==epoch)return;offline=false;queued=true;void reconcile(e);},
   onOffline:()=>{if(e!==epoch)return;offline=true;emit();},
   onError:()=>{if(e!==epoch)return;blocked=true;offline=true;emit();}
  });
 }
 async function reconcile(e){
  if(e!==epoch||busy||refreshing||!queued||!session||!baseline||blocked)return;
  queued=false;refreshing=true;const c=session,n=baseline.mode,prior=baseline;
  try{
   const next=await store.load(c,n);guard(e);
   if(busy||baseline!==prior){queued=true;return;}
   if(blocked||offline)return;
   if(sameBaseline(baseline,next)){remotePending=false;}
   else if(dirty()){remotePending=true;} // preserve all unsaved local edits; explicit save still uses CAS.
   else{baseline=next;restore(n,next);remotePending=false;}
  }catch(err){if(e===epoch){offline=true;if(['REVISION_NOT_OPEN','SOURCE_BINDING_MISMATCH','STALE_SESSION','permission-denied','STALE_ACTIVE_REVISION','SOURCE_POINTER_CHANGED'].includes(err.code??err.message))blocked=true;}}
  finally{if(e===epoch){refreshing=false;emit();if(queued&&!busy&&!blocked)void reconcile(e);}}
 }
 async function openInternal(meetingId,revisionId,n,prepared=null){
  if(busy)throw Error('UI_BUSY');if(dirty())throw Error('UNSAVED_INPUT');
  clear();const e=epoch;busy=true;
  try{const {source:raw,sourceSha}=source(),binding=bindingFromSource(raw,sourceSha,[n]);
   if(prepared&&(!eq(prepared.binding,binding)||prepared.meetingId!==meetingId||prepared.revisionId!==revisionId))throw Error('SOURCE_BINDING_MISMATCH');
   const c=prepared??await store.connect(meetingId,revisionId,binding);guard(e);const b=await store.load(c,n);guard(e);restore(n,b);session=c;baseline=b;return current();
  }finally{if(e===epoch){busy=false;if(session)start(session,n,e);emit();}}
 }
 async function open(meetingId,revisionId,n){return openInternal(meetingId,revisionId,n);}
 async function openToday(date,type,n){
  if(busy||dirty())throw Error('UNSAVED_INPUT_OR_BUSY');
  const e=epoch;busy=true;let selected,prepared=null;
  try{const {source:raw,sourceSha}=source(),binding=bindingFromSource(raw,sourceSha,[n]);if(typeof store.connectToday==='function'){prepared=await store.connectToday(date,type,binding);selected=prepared;}else selected=await store.resolveToday(date,type,binding);guard(e);}
  finally{if(e===epoch)busy=false;}
  guard(e);return openInternal(selected.meetingId,selected.revisionId,n,prepared);
 }
 // Explicit reload/discard required; failures leave local data in place until a verified server read succeeds.
 async function reload({discard=false}={}){
  if(busy||!session||!baseline)throw Error('DRAFT_NOT_READY');
  if(dirty()&&!discard)throw Error('UNSAVED_INPUT');
  stop();const e=++epoch,c=session,n=baseline.mode;busy=true;refreshing=false;queued=false;
  try{const next=await store.load(c,n);guard(e);baseline=next;restore(n,next);blocked=false;offline=false;remotePending=false;}
  catch(err){if(e===epoch){blocked=true;offline=true;}throw err;}
  finally{if(e===epoch){busy=false;if(!blocked)start(c,n,e);emit();}}
 }
 async function save(n){
  if(busy||blocked||offline||!session||baseline?.mode!==n)throw Error('DRAFT_NOT_READY');
  const e=epoch,c=session,b=baseline;
  const initial=capture(n),changes=planChanges(b,initial,c.binding,typeof store.saveSeatCycle==='function');
  busy=true;let saved=0;emit();
  try{
   if(n===2&&typeof store.saveMode2Chunk==='function'){
    for(let i=0;i<changes.length;i+=10){guard(e);const chunk=changes.slice(i,i+10).map(x=>({...x,operationId:operationId()}));const count=await store.saveMode2Chunk(c,chunk);guard(e);if(count!==chunk.length)throw Error('COMMIT_UNKNOWN');saved+=count;}
   }else for(const change of changes){guard(e);
    if(change.moves)saved+=await store.saveSeatCycle(c,change.moves,operationId());
    else{await store.save(c,n,{...change,operationId:operationId()});saved++;}
    guard(e);}
   const next=await store.load(c,n);guard(e);
   // Caller locks UI during save. Additional unexpected changes are not overwritten.
   if(dirtyState({...initial,values:initial.values??new Map()},capture(n)))throw Error('LOCAL_CHANGED_DURING_SAVE');
   baseline=next;restore(n,next);remotePending=false;return {saved};
  }catch(err){if(e===epoch)blocked=true;throw Object.assign(new Error(err.message),{code:err.code??'SAVE_FAILED',saved});}
  finally{if(e===epoch){busy=false;emit();if(queued&&!blocked)void reconcile(e);}}
 }
 return Object.freeze({clear,current,context:()=>session,dirty,open,openToday,save,reload});
}
