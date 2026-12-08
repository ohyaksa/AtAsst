/* Guarded integration. No automatic writes or canonical finalization. */
import {createDraftUIBridge} from './attendance-ui-bridge.mjs';
import {bindingFromSource} from './attendance-mode-store.mjs';
import {compareSavedModes,assessFinalization,resolvePriorityPreview} from './attendance-comparison.mjs';
export function createAttendanceRuntime({store,source,today,capture,restore,isPending,clearPending,authorized,linkedModes=()=>[],notify=()=>{},operationId}){
 let epoch=0,locked=false,date=null,peerEpoch=0,peerReadVersion=0,peerUnavailable=false,peerStop=null,peerMode=null,peerState='DISABLED',peerQueued=false,peerRunning=false,peerVerified=false,serverAttempted=false;
 const bridge=createDraftUIBridge({store,source,capture,restore:(n,b)=>{restore(n,b);clearPending(n);},notify:()=>notify(current()),...(operationId?{operationId}:{})});
 function current(){const s=bridge.current();const dayChanged=date!==null&&today().date!==date;return {...s,busy:locked||s.busy,date,dayChanged,peerMode,peerState,serverAttempted,projectionReady:!!(s.connected&&!s.blocked&&!s.offline&&!dayChanged&&peerVerified&&linked(s.mode)&&['SYNCED','LOCAL_PENDING'].includes(peerState))};}
 function clear(){epoch++;stopPeer();locked=false;date=null;serverAttempted=false;bridge.clear();notify(current());}
 function stopPeer(){peerEpoch++;peerUnavailable=false;if(peerStop)peerStop();peerStop=null;peerMode=null;peerState='DISABLED';peerQueued=false;peerRunning=false;peerVerified=false;}
 function linked(n){const a=linkedModes();return [2,3].includes(n)&&a.includes(2)&&a.includes(3);}
 function peerGuard(e,c,p){return e===peerEpoch&&authorized()&&bridge.context()===c&&date===today().date&&linked(bridge.current().mode)&&peerMode===p;}
 function peerNotice(s){peerState=s;if(['READ_BLOCKED','OFFLINE','CHECKING'].includes(s))peerVerified=false;notify(current());}
 async function refreshPeer(e,c,p){
  if(!peerGuard(e,c,p)||peerUnavailable)return;
  if(peerRunning){peerQueued=true;return;}
  if(isPending(p)){peerNotice('LOCAL_PENDING');return;}
  const readVersion=peerReadVersion;
  peerRunning=true;peerQueued=false;
  try{const record=await store.load(c,p);if(!peerGuard(e,c,p)||readVersion!==peerReadVersion)return;
   if(isPending(p)){peerNotice('LOCAL_PENDING');return;}
   restore(p,record);clearPending(p);peerVerified=true;peerNotice('SYNCED');
  }catch(err){if(peerGuard(e,c,p)&&readVersion===peerReadVersion)peerNotice('READ_BLOCKED');}
  finally{if(e===peerEpoch){peerRunning=false;if(peerQueued)void refreshPeer(e,c,p);}}
 }
 async function startPeer(){
  stopPeer();const n=bridge.current().mode,c=bridge.context();if(!c||!linked(n))return;
  const p=n===2?3:2,e=peerEpoch;peerMode=p;peerState='CHECKING';
  await refreshPeer(e,c,p);
  if(!peerGuard(e,c,p)||typeof store.watch!=='function')return;
  function invalidate(state){
   if(!peerGuard(e,c,p))return;
   peerReadVersion++;
   peerUnavailable=true;
   peerQueued=false;
   peerNotice(state);
  }
  peerStop=store.watch(c,p,{
   onChange:()=>{if(peerGuard(e,c,p)){peerUnavailable=false;void refreshPeer(e,c,p);}},
   onOffline:()=>invalidate('OFFLINE'),
   onError:()=>invalidate('READ_BLOCKED')
  });
 }
 function assert(ok,code){if(!ok)throw Error(code);}
 async function run(fn){assert(authorized()&&!locked&&!bridge.current().busy,'ATTENDANCE_BUSY_OR_UNAUTHORIZED');const e=epoch;locked=true;notify(current());try{return await fn(()=>{assert(e===epoch&&authorized(),'STALE_RUNTIME');});}finally{if(e===epoch){locked=false;notify(current());}}}
 async function connect(n,{discard=false}={}){return run(async guard=>{assert([1,2,3].includes(n),'INVALID_MODE');const day=today();assert(day.state==='ONE','TODAY_MEETING_NOT_UNIQUE');assert(!bridge.dirty(),'UNSAVED_CONNECTED_INPUT');assert(!isPending(n)||discard,'LOCAL_INPUT_REQUIRES_CONFIRMATION');serverAttempted=true;stopPeer();notify(current());await bridge.openToday(day.date,day.types[0],n);guard();date=day.date;await startPeer();guard();return current();});}
 async function save(n){return run(async guard=>{assert(date===today().date,'MEETING_DAY_CHANGED');const x=await bridge.save(n);guard();if(linked(n)){if(peerMode!== (n===2?3:2))await startPeer();else await refreshPeer(peerEpoch,bridge.context(),peerMode);}guard();return x;});}
 async function reload(n,{discard=false}={}){return run(async guard=>{assert(bridge.current().mode===n,'MODE_NOT_CONNECTED');assert(date===today().date,'MEETING_DAY_CHANGED');await bridge.reload({discard});guard();await startPeer();guard();});}
 async function compare(modes){return run(async guard=>{assert(!bridge.dirty()&&!modes.some(isPending),'UNSAVED_INPUT');const day=today();assert(day.state==='ONE','TODAY_MEETING_NOT_UNIQUE');const raw=source(),binding=bindingFromSource(raw.source,raw.sourceSha,modes);let c;if(typeof store.connectToday==='function'){c=await store.connectToday(day.date,day.types[0],binding);guard();}else{const selected=await store.resolveToday(day.date,day.types[0],binding);guard();c=await store.connect(selected.meetingId,selected.revisionId,binding);guard();}const records={};for(const n of modes){records[n]=await store.load(c,n);guard();}assert(today().date===day.date,'MEETING_DAY_CHANGED');const result=compareSavedModes(modes,records,raw.source);return {...result,priority:resolvePriorityPreview(modes,records,raw.source),finalization:assessFinalization(result),date:day.date,previewOnly:true};});}
 return Object.freeze({clear,current,dirty:()=>bridge.dirty(),connect,save,reload,compare});
}
