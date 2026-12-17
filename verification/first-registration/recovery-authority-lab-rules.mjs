// Standalone recovery-only target, NOT composed with operational rules.
// Trusted bootstrap is a synthetic privileged fixture, not a browser ability.
import {managedBackupReadPlan} from './managed-backup-read-rules.mjs';
import {classifyManagedRecoveryPath} from '../../atasst-managed-recovery-plan-candidate.mjs';
export function recoveryAuthorityPaths(){
 const all=managedBackupReadPlan().map(x=>x.path),paths=all.filter(p=>['DATA_CREATE_ONLY','POINTER_CREATE_ONLY'].includes(classifyManagedRecoveryPath(p)));
 if(new Set(paths).size!==paths.length||paths.some(p=>p.split('/').length%2!==0||p.split('/').some((x,i)=>!(/^[A-Za-z0-9_-]+$/.test(x)||i%2===1&&x==='*'))))throw Error('RECOVERY_PATH_SCOPE');
 return paths;
}
function exactGrants(){
 return recoveryAuthorityPaths().map(p=>{
  const segments=p.split('/');
  const match=segments.map((x,i)=>x==='*'?'{r'+i+'}':x).join('/');
  const target=segments.map((x,i)=>x==='*'?'$(r'+i+')':x).join('/');
  return '  match /'+match+' {allow create: if createExact(/databases/$(database)/documents/'+target+');allow get: if readbackReady();}';
 }).join('\n');
}
export function recoveryAuthorityLabRules(){return `rules_version = '2';
service cloud.firestore {
 match /databases/{database}/documents {
  function authorityPath(){return /databases/$(database)/documents/recoveryAuthorityLab/current;}
  function checkpointPath(){return /databases/$(database)/documents/recoveryCheckpointLab/current;}
  function ticketPath(n){return /databases/$(database)/documents/recoveryTicketsLab/$(string(n));}
  function authority(){return get(authorityPath()).data;}
  function checkpoint(){return get(checkpointPath()).data;}
  function sha(s){return s is string && s.matches('^[a-f0-9]{64}$');}
  function authorized(a){return request.auth!=null && request.auth.uid==a.ownerUid &&
    request.auth.token.firebase.sign_in_provider=='google.com' &&
    request.auth.token.auth_time is int && request.auth.token.auth_time>=a.minAuthTime &&
    a.schema=='atasst-recovery-authority-lab-v1' && a.enabled==true &&
    a.sourceProject!=a.targetProject && a.targetProject=='demo-atasst-recovery-authority' &&
    sha(a.archiveSha) && sha(a.planSha) && a.total is int && a.total>0 && a.total<=10000 &&
    a.expiresAt is timestamp && request.time<a.expiresAt;}
  function bound(c,a){return c.schema=='atasst-recovery-authority-cursor-lab-v1' &&
    c.archiveSha==a.archiveSha && c.planSha==a.planSha && c.next is int && c.next>=0 && c.next<=a.total &&
    c.phase==(c.next==a.total?'DATA_VERIFIED_AUTHORITY_PENDING':'RESTORING');}
  function readbackReady(){
   let a=authority();let c=checkpoint();
   return authorized(a) && bound(c,a) && c.next==a.total;
  }
  function ticketOK(t,c,a){return t.schema=='atasst-recovery-ticket-lab-v1' && t.index==c.next &&
    t.archiveSha==a.archiveSha && t.planSha==a.planSha && t.payload is map && t.target is path;}
  function nextCursor(c,a,n){return bound(c,a) && c.next<a.total && bound(n,a) &&
    n.diff(c).affectedKeys().hasOnly(['next','phase']) && n.next==c.next+1;}
  function createExact(target){
   let a=authority();let c=checkpoint();let t=get(ticketPath(c.next)).data;
   return authorized(a) && bound(c,a) && c.next<a.total && ticketOK(t,c,a) &&
    t.target==target && request.resource.data==t.payload &&
    nextCursor(c,a,getAfter(checkpointPath()).data);}
  function advance(c,n){
   let a=authority();let t=get(ticketPath(c.next)).data;
   return authorized(a) && nextCursor(c,a,n) && ticketOK(t,c,a) &&
    !exists(t.target) && getAfter(t.target).data==t.payload;}
  match /recoveryAuthorityLab/current {allow get: if authorized(resource.data);}
  match /recoveryCheckpointLab/current {allow get: if authorized(authority());allow update: if advance(resource.data,request.resource.data);}
  match /recoveryTicketsLab/{i} {allow get: if authorized(authority()) && i==string(checkpoint().next) && checkpoint().next<authority().total;}
  // Derived exact business create paths only. No recursive write grant.
 ${exactGrants()}
  match /{document=**} {allow read,write: if false;}
 }
}`;}
