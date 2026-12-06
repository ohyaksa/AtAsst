/* Guarded integration. No automatic writes or canonical finalization. */
import {createDraftUIBridge} from './attendance-ui-bridge.mjs';
import {bindingFromSource} from './attendance-mode-store.mjs';
import {compareSavedModes,assessFinalization,resolvePriorityPreview} from './attendance-comparison.mjs';
export function createAttendanceRuntime({store,source,today,capture,restore,isPending,clearPending,authorized,notify=()=>{},operationId}){
 let epoch=0,locked=false,date=null;
 const bridge=createDraftUIBridge({store,source,capture,restore:(n,b)=>{restore(n,b);clearPending(n);},notify:()=>notify(current()),...(operationId?{operationId}:{})});
 function current(){const s=bridge.current();return {...s,busy:locked||s.busy,date,dayChanged:date!==null&&today().date!==date};}
 function clear(){epoch++;locked=false;date=null;bridge.clear();notify(current());}
 function assert(ok,code){if(!ok)throw Error(code);}
 async function run(fn){assert(authorized()&&!locked&&!bridge.current().busy,'ATTENDANCE_BUSY_OR_UNAUTHORIZED');const e=epoch;locked=true;notify(current());try{return await fn(()=>{assert(e===epoch&&authorized(),'STALE_RUNTIME');});}finally{if(e===epoch){locked=false;notify(current());}}}
 async function connect(n,{discard=false}={}){return run(async guard=>{assert([1,2,3].includes(n),'INVALID_MODE');const day=today();assert(day.state==='ONE','TODAY_MEETING_NOT_UNIQUE');assert(!bridge.dirty(),'UNSAVED_CONNECTED_INPUT');assert(!isPending(n)||discard,'LOCAL_INPUT_REQUIRES_CONFIRMATION');await bridge.openToday(day.date,day.types[0],n);guard();date=day.date;return current();});}
 async function save(n){return run(async guard=>{assert(date===today().date,'MEETING_DAY_CHANGED');const x=await bridge.save(n);guard();return x;});}
 async function reload(n,{discard=false}={}){return run(async guard=>{assert(bridge.current().mode===n,'MODE_NOT_CONNECTED');assert(date===today().date,'MEETING_DAY_CHANGED');await bridge.reload({discard});guard();});}
 async function compare(modes){return run(async guard=>{assert(!bridge.dirty()&&!modes.some(isPending),'UNSAVED_INPUT');const day=today();assert(day.state==='ONE','TODAY_MEETING_NOT_UNIQUE');const raw=source(),binding=bindingFromSource(raw.source,raw.sourceSha);const selected=await store.resolveToday(day.date,day.types[0],binding);guard();const c=await store.connect(selected.meetingId,selected.revisionId,binding);guard();const records={};for(const n of modes){records[n]=await store.load(c,n);guard();}assert(today().date===day.date,'MEETING_DAY_CHANGED');const result=compareSavedModes(modes,records,raw.source);return {...result,priority:resolvePriorityPreview(modes,records,raw.source),finalization:assessFinalization(result),date:day.date,previewOnly:true};});}
 return Object.freeze({clear,current,dirty:()=>bridge.dirty(),connect,save,reload,compare});
}
