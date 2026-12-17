// Read-only conservative UID impact audit for verified demo archive.
 // Never rewrites immutable evidence, creates users or grants privileges.
import {inspectTypedArchive} from '../atasst-operational-archive-xlsx-candidate.mjs';
import {classifyFirstMasterMapping} from './first-master-recovery-review-candidate.mjs';
const check=(v,c)=>{if(!v)throw Error(c)},id=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(s);
const liveRoots=new Set(['phonePreparationAuthority','phonePreparationPlans','phonePreparationState','phonePreparationDays','phonePreparationDayReviews','registeredDayPending','maintenanceFence','maintenanceJobs','maintenanceRosterState','membershipBootstrapLab','appointmentEditRequestsLab']);
const authorityRoots=new Set(['userAccounts','phonePreparationReviewers','demoAdminPersonalPolicies','demoAdminGroupPolicies']);
const historicalRoots=new Set(['attendanceMeetings','attendanceMeetingDays','attendanceParticipants','personGroupMemberships','personMembershipControls','membershipCorrectionAudits','sourceImportBatches','sourceImportState','publicTalkState','publicTalkVersionBatches','publicTalkCommitEvents','sourceRestoreEvents','maintenanceRosterReceipts','sparkManifestVersions','sparkDayManifests','sparkDayManifestPointers','typedAppointmentDaysLab','attendanceAppointmentPinsLab']);
const historyFields=new Set(['created_by','updated_by','created_by_uid','updated_by_uid','actor_uid','actor','actorUid','reviewerUid','approved_by','finalized_by','closed_by','reopened_by']);
function classify(root,depth,field,kind){
 if(root==='people'&&depth===1&&field==='user_account_uid'&&kind==='EXACT_VALUE')return 'CURRENT_PERSON_LINK';
 if(authorityRoots.has(root))return 'AUTHORITY_REVIEW';
 if(liveRoots.has(root))return 'WORKFLOW_AUTHORITY_REVIEW';
 if(historicalRoots.has(root)&&historyFields.has(field)&&kind==='EXACT_VALUE')return 'HISTORICAL_EVIDENCE_REVIEW';
 return 'UNCLASSIFIED_REVIEW';
}
export async function auditRecoveryUidDependenciesLab({parsed,targetProject,archivedUid,targetUid,confirmed=false,stillCurrent=()=>true}={}){
 check(confirmed===true&&targetProject==='demo-atasst-recovery-authority'&&id(archivedUid)&&id(targetUid)&&parsed?.verified===true&&parsed.operationalRestoreAllowed===false,'RECOVERY_UID_AUDIT_DEMO_ONLY');
 const guard=()=>check(stillCurrent(),'RECOVERY_UID_AUDIT_SESSION');guard();
 const {manifest,documents}=await inspectTypedArchive(parsed.archive);guard();
 check(manifest.source_project!==targetProject&&JSON.stringify(manifest)===JSON.stringify(parsed.manifest),'RECOVERY_UID_AUDIT_SOURCE');
 const mapping=classifyFirstMasterMapping({documents,archivedUid,targetUid});
 const counts={CURRENT_PERSON_LINK:0,AUTHORITY_REVIEW:0,WORKFLOW_AUTHORITY_REVIEW:0,HISTORICAL_EVIDENCE_REVIEW:0,UNCLASSIFIED_REVIEW:0};
 const byRoot=new Map();let hits=0,newUidHits=0,opaqueValues=0;
 const hit=(root,category)=>{check(++hits<=100000,'RECOVERY_UID_AUDIT_LIMIT');counts[category]++;const v=byRoot.get(root)??{root,occurrences:0,reviewRequired:0};v.occurrences++;v.reviewRequired++;byRoot.set(root,v);};
 // A substring is intentionally ambiguous, never silently rewritten. This
 // covers raw JSON, composite keys and references; arbitrary binary or
 // hashed/encoded UID representations cannot be proven by lexical scanning.
 for(const d of documents){
  guard();const root=d.path.split('/')[0];
  const inspect=(s,kind,field,depth)=>{
   if(typeof s!=='string')return;
   if(targetUid!==archivedUid&&s.includes(targetUid))newUidHits++;
   if(s.includes(archivedUid))hit(root,classify(root,depth,field,kind==='VALUE'&&s===archivedUid?'EXACT_VALUE':kind));
  };
  inspect(d.path,'PATH','',0);
  function walk(v,depth,field){
   check(depth<=40,'RECOVERY_UID_AUDIT_DEPTH');
   if(v[0]==='string')inspect(v[1],'VALUE',field,depth);
   else if(v[0]==='reference')inspect(v[1],'REFERENCE',field,depth);
   else if(v[0]==='bytes')opaqueValues++;
   else if(v[0]==='map')for(const [k,x] of v[1]){inspect(k,'KEY',k,depth+1);walk(x,depth+1,k);}
   else if(v[0]==='array')for(const x of v[1])walk(x,depth+1,field);
  }
  walk(d.value,0,'');
 }
 guard();
 return {schema:'atasst-recovery-uid-dependencies-lab-v1',archiveSha:parsed.archive.sha256,mappingKind:mapping.mappingKind,documentCount:documents.length,counts,roots:[...byRoot.values()].sort((a,b)=>a.root.localeCompare(b.root)),newUidOccurrences:newUidHits,opaqueValues,
  lexicalAuditOnly:true,dependencyClosureVerified:false,requiresWorkflowReview:counts.WORKFLOW_AUTHORITY_REVIEW>0,requiresUnclassifiedReview:counts.UNCLASSIFIED_REVIEW>0||newUidHits>0||opaqueValues>0,
  historicalUidRewriteAllowed:false,accountRecoveryVerified:false,activationAllowed:false,operationalRestoreAllowed:false,writes:0};
}
