// Integrated registered-source candidate. Emulator only. Not the deployed Rules.
// Reuse attendance/ADMIN lifecycle predicates; constrain broad lab reference
// grants so they cannot bypass the separately tested ordinary-data policy.
import {adminMode3Rules} from './admin-mode3-rules.mjs';
const once=(s,a,b)=>{if(s.split(a).length!==2)throw Error('REGISTERED_OPERATION_ANCHOR '+a);return s.replace(a,()=>b)};
export function registeredOperationRules(){
 let s=adminMode3Rules();
 const oldSource="master() && sourceIdle() && resource.data.revision is int && request.resource.data.revision == resource.data.revision + 1 && sourceTalkCoupled(request.resource.data) && (nextPointer(request.resource.data) || existingRestore(resource.data,request.resource.data))";
 s=once(s,oldSource,"ppMaster() && resource.data.revision is int && request.resource.data.revision == resource.data.revision + 1 && nextPointer(request.resource.data) && ((!exists(ppCursor()) && !existsAfter(ppRoot())) || (get(ppCursor()).data.ready==true && sourceIdle() && exists(talkPointerPath()) && sourceTalkCoupled(request.resource.data)))");
 s=once(s,"master() && sourceIdle() && nextPointer(request.resource.data) && request.resource.data.revision == 1","ppMaster() && !exists(ppCursor()) && !existsAfter(ppRoot()) && nextPointer(request.resource.data) && request.resource.data.revision == 1");
 // No ordinary restore event. Dedicated maintenance publication retains
 // its independent, typed, receipt-bound historical batch reuse.
 s=once(s,"master() && sourceIdle() && event==string(getAfter(statePath()).data.revision) && restoreShape(get(statePath()).data,getAfter(statePath()).data,request.resource.data) && exists(batchPath(request.resource.data.sha256))","false");
 const kinds="(e.schema=='atasst-weekend-commit-v1' || (e.schema=='atasst-reference-rebind-v1' && b.sha256==a.sha256 && ns.sha256!=os.sha256))";
 s=once(s,kinds,"(get(ppCursor()).data.ready==true && ((e.schema=='atasst-weekend-commit-v1' && ns==os && b.sha256!=a.sha256) || (e.schema=='atasst-reference-rebind-v1' && b.sha256==a.sha256 && ns.sha256!=os.sha256)))");
 // Historical membership correction must not also publish a source change.
 s=once(s,"getAfter(audit(c)).data.created_at==request.time && gateIdle();","getAfter(audit(c)).data.created_at==request.time && gateIdle() && get(/databases/$(db)/documents/phonePreparationState/bootstrap).data.ready==true && getAfter(/databases/$(db)/documents/sourceImportState/current).data==get(/databases/$(db)/documents/sourceImportState/current).data;");
 // Initial-only and recovery-only branches should not evaluate on ordinary
 // reads/writes. The dedicated predicates are retained, not replaced.
 s=once(s,"mfNormalWrite() && (mfSourceTransition(","mfNormalWrite() && (!exists(ppCursor()) && !exists(ppRoot()) && mfSourceTransition(");
 s=once(s,"mfNormalWrite() && (mfBatch(","mfNormalWrite() && (!exists(ppCursor()) && !exists(ppRoot()) && mfBatch(");
 s=s.replace(/allow get: if (raTargetRead|rpRead|rpTyped)\(/g,'allow get: if !mfNormalRead() && $1(');
 let routed=0;s=s.replace(/allow (create|update|create,update): if (raTargetWrite|rpSource|rpTalk|rpBatch|rpPublishing|rpEpoch|rpIssue)\(/g,(_,verbs,fn)=>{routed++;return 'allow '+verbs+': if !mfNormalRead() && '+fn+'(';});
 if(routed!==11)throw Error('REGISTERED_OPERATION_RECOVERY_ROUTE '+routed);
 return s;
}
