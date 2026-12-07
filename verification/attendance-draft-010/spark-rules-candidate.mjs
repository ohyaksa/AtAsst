// Verification-only rules experiment. Never deploy this generated text.
import {readFileSync} from 'node:fs';
const replaceOnce=(s,a,b)=>{
 if(s.indexOf(a)<0||s.indexOf(a)!==s.lastIndexOf(a))throw Error('SPARK_RULES_BASELINE_CHANGED');
 return s.replace(a,b);
};
export function sparkRulesCandidate(){
 let text=readFileSync(new URL('./firestore.integration.rules',import.meta.url),'utf8');
 // Maintain legacy MASTER access when cutoff is absent; enforce it when present.
 const actor="account.role == 'MASTER_ADMIN' && account.account_status == 'ACTIVE' && validPerson(account.person_id, uid)";
 const session="(account.get('must_change_password',null)==null || account.get('must_change_password',null)==false) && (account.get('auth_not_before',null)==null || (account.auth_not_before is int && account.auth_not_before>0 && request.auth.token.get('auth_time',0) is int && request.auth.token.get('auth_time',0)>account.auth_not_before))";
 text=replaceOnce(text,actor,actor+' && '+session);
 // The existing rules compare SHA fields, but do not verify the payload bytes.
 // Add content-address verification only to new batch creation; do not alter old reads.
 const payload='request.resource.data.payload_json.size() <= 262143 && request.resource.data.created_by';
 text=replaceOnce(text,payload,'request.resource.data.payload_json.size() <= 262143 && hashing.sha256(request.resource.data.payload_json.utf8()).toHexString().lower() == digest && request.resource.data.created_by');
 return text;
}
