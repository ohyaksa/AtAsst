// Whole-seat permutations only. Source manifest, every old lock and each CAS are read before any mutation.
import {readPlan} from './attendance-finalization.mjs';
const validId=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
const check=(ok,code)=>{if(!ok)throw Error(code);};
export function createSeatCycle({repository,verifyToken,clock=()=>new Date()}){
 return async function rotate({token,meetingId,revisionId,expectedVersion,operationId,moves}){
  const actor=await verifyToken(token);
  check(actor?.firebase?.sign_in_provider==='google.com'&&[actor.uid,meetingId,revisionId,operationId].every(validId),'MASTER_OR_CONTEXT_REQUIRED');
  check(Array.isArray(moves)&&moves.length>=2&&moves.length<=150,'INVALID_SEAT_CYCLE');
  const byPerson=new Set(),from=new Set(),to=new Set();
  const intent=moves.map(m=>{
   check([m.personId,m.fromSeat,m.toSeat].every(validId)&&m.fromSeat!==m.toSeat&&Number.isSafeInteger(m.revision)&&m.revision>=1,'INVALID_SEAT_MOVE');
   byPerson.add(m.personId);from.add(m.fromSeat);to.add(m.toSeat);
   return [m.personId,m.fromSeat,m.toSeat,m.revision];
  }).sort((a,b)=>a[0].localeCompare(b[0],'en'));
  check([byPerson,from,to].every(set=>set.size===moves.length)&&[...from].every(s=>to.has(s)),'CLOSED_PERMUTATION_REQUIRED');
  const now=clock(),uid=actor.uid;
  return repository.transaction(async tx=>{
   const {rp,v,candidate}=await readPlan(tx,{uid,authTime:actor.auth_time,meetingId,revisionId,expectedVersion,now,strictObservationInventory:true});
   const mode=candidate.snapshot.evidence.find(e=>e.mode===3);
   check(mode,'MODE3_NOT_SELECTED');
   const receipt=rp+'/seatCycleReceipts/'+operationId,old=await tx.get(receipt),serialized=JSON.stringify(intent);
   if(old){check(old.actor===uid&&old.intent===serialized,'OPERATION_ID_CONFLICT');return {saved:moves.length,replayed:true};}
   const observations=new Map(mode.items.map(row=>[row.person_id,row.observation]));
   for(const m of moves){
    const o=observations.get(m.personId);
    check(o?.position_id===m.fromSeat&&o.status==='IN_PERSON'&&o.revision===m.revision,'STALE_SEAT_MOVE');
   }
   const path=rp+'/modeObservations/mode3';
   for(const m of moves){
    tx.update(path+'/items/'+m.personId,{position_id:m.toSeat,revision:m.revision+1,operation_id:operationId,updated_by:uid,updated_at:now});
    tx.update(path+'/seatLocks/'+m.toSeat,{person_id:m.personId,position_id:m.toSeat,source_sha256:v.source_sha256,updated_by:uid,updated_at:now});
   }
   tx.create(receipt,{actor:uid,intent:serialized,at:now});
   return {saved:moves.length,replayed:false};
  });
 };
}
