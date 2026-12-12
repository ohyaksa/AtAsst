// Standalone recovery-only target, NOT composed with operational rules.
// Trusted bootstrap is a synthetic privileged fixture, not a browser ability.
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
  // Two representative business paths only. No recursive write grant.
  match /people/{id} {allow create: if createExact(/databases/$(database)/documents/people/$(id));}
  match /sourceImportBatches/{id} {allow create: if createExact(/databases/$(database)/documents/sourceImportBatches/$(id));}
  match /{document=**} {allow read,write: if false;}
 }
}`;}
