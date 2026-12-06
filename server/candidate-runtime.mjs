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
export function createCandidateRuntime({db,auth,projectId,expectedProjectId,clock,readClosedItems,readCanonicalInputs,verifyLegacyInventory,readNameMatches,readAuthState,mode='DISABLED'}){
 if(mode!=='DEMO_ONLY'||typeof projectId!=='string'||projectId!=='demo-atasst-draft-010'||expectedProjectId!==projectId||db?.projectId!==projectId||auth?.app?.options?.projectId!==projectId)throw Error('DEMO_RUNTIME_ONLY');
 if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.FIREBASE_AUTH_EMULATOR_HOST!=='127.0.0.1:9099'||process.env.ATASST_DRAFT_CONFIRM!==projectId)throw Error('DEMO_EMULATORS_REQUIRED');
 if(typeof auth.verifyIdToken!=='function')throw Error('AUTH_VERIFIER_REQUIRED');
 const repository=createFirestoreFinalizationRepository(db),verifyToken=token=>auth.verifyIdToken(token,true);
 const finalization=createFinalizationCandidate({repository,verifyToken,clock,readCanonicalInputs,allowFreeze:true,allowRecovery:true,allowClose:typeof readCanonicalInputs==='function'});
 const reopen=createReopenExecutor({repository,verifyToken,clock,readClosedItems,verifyLegacyInventory,enabled:true,allowActivate:typeof verifyLegacyInventory==='function'});
 const admin=createAdminStatusCandidate({repository,verifyToken,clock,enabled:true});
 const enrollment=createAdminEnrollmentCandidate({project:projectId,repository,verifyToken,clock,authReader:auth,readNameMatches,enabled:true});
 const provisioner=createMeetingProvisioner({repository,verifyToken,clock,enabled:true});
 const recoveryReview=createAdminRecoveryReview({repository,verifyToken,clock,readAuthState,enabled:typeof readAuthState==='function'});
 return Object.freeze({finalization,reopen,admin,enrollment,provisioner,recoveryReview});
}
