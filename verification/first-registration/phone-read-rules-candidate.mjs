// Isolated read-only grants layered on the exact published baseline.
 // Does NOT grant create/update/delete or designate a reviewer.
export function firstRegistrationPhoneReadRules(baseline){
 const anchor='    match /{document=**} {';
 if(baseline.split(anchor).length!==2)throw Error('FIRST_PHONE_RULES_BASE_CHANGED');
 const paths=['phonePreparationAuthority/current','phonePreparationState/bootstrap','sparkMembershipEpoch/current','sparkSourceActivity/current','publicTalkState/current','publicTalkCatalogAnchor/current','excelReferenceLab/current','membershipBootstrapLab/current'];
 const grants=`
    function firstPhoneRead(){
      return master() &&
        !exists(/databases/$(database)/documents/phonePreparationAuthority/current) &&
        !exists(/databases/$(database)/documents/phonePreparationState/bootstrap) &&
        !exists(/databases/$(database)/documents/sparkMembershipEpoch/current) &&
        !exists(/databases/$(database)/documents/sparkSourceActivity/current) &&
        !exists(/databases/$(database)/documents/publicTalkState/current) &&
        !exists(/databases/$(database)/documents/publicTalkCatalogAnchor/current) &&
        !exists(/databases/$(database)/documents/excelReferenceLab/current) &&
        !exists(/databases/$(database)/documents/membershipBootstrapLab/current);
    }
    match /people/{key} {allow list: if firstPhoneRead() && request.query.limit <= 151;}
    match /userAccounts/{uid} {allow list: if firstPhoneRead() && request.query.limit <= 151;}
`+paths.map(p=>'    match /'+p+' {allow get: if master();}\n').join('');
 return baseline.replace(anchor,grants+anchor);
}
