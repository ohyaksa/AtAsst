/* UI bridge; callers must explicitly connect a pre-provisioned OPEN meeting. */
import {bindingFromSource,planChanges} from './attendance-mode-store.mjs';
export function createDraftUIBridge({store,source,capture,restore,operationId=()=>crypto.randomUUID()}){
 let session=null,baseline=null,busy=false,blocked=false,epoch=0;
 function clear(){epoch++;session=null;baseline=null;blocked=false;busy=false;}
 function current(){return {connected:!!session,mode:baseline?.mode??null,busy,blocked};}
 function guard(e){if(e!==epoch)throw Error('STALE_UI_SESSION');}
 async function open(meetingId,revisionId,n){
  if(busy)throw Error('UI_BUSY');const e=++epoch;busy=true;session=null;baseline=null;blocked=false;
  try{const {source:raw,sourceSha}=source(),binding=bindingFromSource(raw,sourceSha);
   const c=await store.connect(meetingId,revisionId,binding);guard(e);const b=await store.load(c,n);guard(e);restore(n,b);session=c;baseline=b;return current();
  }finally{if(e===epoch)busy=false;}
 }
 async function save(n){
  if(busy||blocked||!session||baseline?.mode!==n)throw Error('DRAFT_NOT_READY');
  const e=epoch,c=session,b=baseline;busy=true;let saved=0;
  try{const changes=planChanges(b,capture(n),c.binding);
   for(const change of changes){guard(e);await store.save(c,n,{...change,operationId:operationId()});guard(e);saved++;}
   // Re-read after all writes. Never mark a partial or ambiguous commit as complete.
   const next=await store.load(c,n);guard(e);baseline=next;restore(n,next);return {saved};
  }catch(err){if(e===epoch)blocked=true;throw Object.assign(new Error(err.message),{code:err.code??'SAVE_FAILED',saved});}
  finally{if(e===epoch)busy=false;}
 }
 return Object.freeze({clear,current,open,save});
}
