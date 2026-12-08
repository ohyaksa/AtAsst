/* Local/server adapter composition, not an HTTP endpoint or deployment.
 * No credentials accepted as command parameters. Callers must supply a trusted SDK
 * and verified ID-token function, never client-controlled callbacks.
 */
import {createFirestoreFinalizationRepository} from './firestore-finalization-repository.mjs';
import {createFinalizationCandidate} from './attendance-finalization.mjs';
import {createReopenExecutor} from './attendance-reopen-executor.mjs';
import {createAdminStatusCandidate} from './admin-status-candidate.mjs';
import {createAdminEnrollmentCandidate} from './admin-enrollment-candidate.mjs';
import {createMeetingProvisioner} from './meeting-provisioner.mjs';
import {createAdminRecoveryReview} from './admin-auth-review.mjs';
import {createRestrictedCanonicalReader,readCanonicalInventory,verifyRestrictedReopenInventory} from './canonical-inventory.mjs';
import {readMeetingMemberships} from './membership-reader.mjs';
import {createSourceManagement} from './source-management.mjs';
import {readDemoPasswordEvidence} from './demo-auth-evidence.mjs';
import {createMasterGrants} from './master-grants.mjs';
import {createSeatCycle} from './seat-cycle.mjs';
export function createCandidateRuntime({db,auth,projectId,expectedProjectId,clock,readClosedItems,readCanonicalInputs,verifyLegacyInventory,readNameMatches,readAuthState,managementCandidate=false,restrictedMode3=false,modeSummaryV2=false,readVerifiedMemberships,mode='DISABLED'}){
 if(mode!=='DEMO_ONLY'||typeof projectId!=='string'||projectId!=='demo-atasst-draft-010'||expectedProjectId!==projectId||db?.projectId!==projectId||auth?.app?.options?.projectId!==projectId)throw Error('DEMO_RUNTIME_ONLY');
 if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.FIREBASE_AUTH_EMULATOR_HOST!=='127.0.0.1:9099'||process.env.ATASST_DRAFT_CONFIRM!==projectId)throw Error('DEMO_EMULATORS_REQUIRED');
 if(typeof auth.verifyIdToken!=='function')throw Error('AUTH_VERIFIER_REQUIRED');
 const repository=createFirestoreFinalizationRepository(db),verifyToken=token=>auth.verifyIdToken(token,true);
 if(modeSummaryV2===true&&!readVerifiedMemberships)readVerifiedMemberships=readMeetingMemberships;
 const restricted=restrictedMode3===true||modeSummaryV2===true;
 if(restricted&&(typeof readVerifiedMemberships!=='function'||readCanonicalInputs||readClosedItems||verifyLegacyInventory))throw Error('RESTRICTED_ADAPTER_CONFIGURATION');
 const canonicalReader=restricted?createRestrictedCanonicalReader(readVerifiedMemberships):readCanonicalInputs;
 const closedReader=restricted?(tx,c)=>readCanonicalInventory(tx,{...c,max:150}):readClosedItems;
 const inventoryVerifier=restricted?((tx,c)=>verifyRestrictedReopenInventory(tx,{...c,allowV2:modeSummaryV2===true})):verifyLegacyInventory;
 const finalization=createFinalizationCandidate({repository,verifyToken,clock,readCanonicalInputs:canonicalReader,allowFreeze:true,allowRecovery:true,allowClose:typeof canonicalReader==='function',allowInitialMaterialization:restricted,allowCorrectionMaterialization:restricted,modeSummaryV2,strictObservationInventory:restricted});
 const reopen=createReopenExecutor({pinHistoricalSource:modeSummaryV2===true,repository,verifyToken,clock,readClosedItems:closedReader,verifyLegacyInventory:inventoryVerifier,enabled:true,allowActivate:typeof inventoryVerifier==='function',strictObservationInventory:restricted});
 const admin=createAdminStatusCandidate({repository,verifyToken,clock,enabled:true,enforceSessionCutoff:managementCandidate===true});
 if(managementCandidate===true){
  readAuthState??=readDemoPasswordEvidence;
  readNameMatches??=async(tx,name)=>(await tx.list('people',150)).filter(row=>typeof row.data.display_name==='string'&&row.data.display_name.normalize('NFC').trim()===name).map(row=>row.id);
 }
 const enrollment=createAdminEnrollmentCandidate({project:projectId,repository,verifyToken,clock,authReader:auth,readNameMatches,enabled:true});
 const provisioner=createMeetingProvisioner({repository,verifyToken,clock,enabled:true});
 const recoveryReview=createAdminRecoveryReview({repository,verifyToken,clock,readAuthState,enabled:typeof readAuthState==='function',allowActivation:managementCandidate===true});
 return Object.freeze({...(managementCandidate===true?{sourceManagement:createSourceManagement({repository,verifyToken,clock}),redeemMasterGrant:createMasterGrants({repository,verifyToken,authReader:auth,clock})}:{}),rotateSeats:createSeatCycle({repository,verifyToken,clock}),finalization,reopen,admin,enrollment,provisioner,recoveryReview});
}
