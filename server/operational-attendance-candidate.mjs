// Non-deployed, opt-in production-shaped composition for attendance only.
// No Firebase SDK initialization, no cloud function export, no credentials.
// The trusted deployment owner must separately authorize the project, data
// mapping, role policy and exact route set. No browser can set these options.
import {createOperationalTokenVerifier} from './operational-token-verifier.mjs';
import {createHttpsCandidateHandler} from './https-candidate-handler.mjs';
import {createFirestoreFinalizationRepository} from './firestore-finalization-repository.mjs';
import {createFinalizationCandidate} from './attendance-finalization.mjs';
import {createReopenExecutor} from './attendance-reopen-executor.mjs';
import {createMeetingProvisioner} from './meeting-provisioner.mjs';
import {createSeatCycle} from './seat-cycle.mjs';
import {createRestrictedCanonicalReader,readCanonicalInventory,verifyRestrictedReopenInventory} from './canonical-inventory.mjs';
import {readMeetingMemberships} from './membership-reader.mjs';
const PROJECT='atasst-auth-test-2026';
const ATTENDANCE_PATHS=new Set(['/attendance/provision','/attendance/preview','/attendance/freeze','/attendance/complete','/attendance/inspect','/attendance/recover','/attendance/rotate','/reopen/start','/reopen/copy','/reopen/activate']);
export function createOperationalAttendanceCandidate({enabled=false,projectId,db,auth,clientOrigin,endpointOrigin,allowedPaths=[],mappingVerified=false,policyApproved=false,clock=()=>new Date()}={}){
 if(enabled!==true)return createHttpsCandidateHandler();
 if(mappingVerified!==true||policyApproved!==true)throw Error('OPERATIONAL_APPROVAL_REQUIRED');
 if(projectId!==PROJECT||db?.projectId!==PROJECT||db?.databaseId!=='(default)')throw Error('FIRESTORE_PROJECT_MISMATCH');
 if(!Array.isArray(allowedPaths)||!allowedPaths.length||allowedPaths.some(x=>!ATTENDANCE_PATHS.has(x)))throw Error('ATTENDANCE_ROUTE_SCOPE_REQUIRED');
 const verifyToken=createOperationalTokenVerifier({auth,projectId,enabled:true,clock});
 const repository=createFirestoreFinalizationRepository(db);
 const canonicalReader=createRestrictedCanonicalReader(readMeetingMemberships);
 const runtime=Object.freeze({
  provisioner:createMeetingProvisioner({repository,verifyToken,clock,enabled:true}),
  finalization:createFinalizationCandidate({repository,verifyToken,clock,readCanonicalInputs:canonicalReader,allowFreeze:true,allowRecovery:true,allowClose:true,allowInitialMaterialization:true,allowCorrectionMaterialization:true,modeSummaryV2:true,strictObservationInventory:true}),
  reopen:createReopenExecutor({pinHistoricalSource:true,repository,verifyToken,clock,readClosedItems:(tx,c)=>readCanonicalInventory(tx,{...c,max:150}),verifyLegacyInventory:(tx,c)=>verifyRestrictedReopenInventory(tx,{...c,allowV2:true}),enabled:true,allowActivate:true,strictObservationInventory:true}),
  rotateSeats:createSeatCycle({repository,verifyToken,clock})
 });
 // Deliberately no admin registration/recovery or source-management routes.
 // Those require separate authority and a real password evidence adapter.
 return createHttpsCandidateHandler({runtime,verifyToken,clientOrigin,endpointOrigin,allowedPaths,enabled:true});
}
