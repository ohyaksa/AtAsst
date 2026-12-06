// Assemble both existing candidate rule scopes for one isolated Emulator database.
import {readFileSync} from 'node:fs';
export function combinedRules(){
 const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
 const scope=name=>{
  const file=read(name),start=file.indexOf('match /databases/'),end=file.lastIndexOf('}');
  if(start<0||end<start)throw Error('INVALID_RULE_SCOPE');
  let body=file.slice(start,end);
  // Older accounts lack the cutoff and forced-change fields. Apply both checks to
  // all grant paths in this combined, isolated ruleset when present.
  const predicate="account.get('must_change_password', account.role == 'ADMIN') == false && ((account.role != 'ADMIN' && account.get('auth_not_before', null) == null) || (account.auth_not_before is int && account.auth_not_before > 0 && request.auth.token.auth_time is int && request.auth.token.auth_time > account.auth_not_before))";
  const anchor=name.includes('membership')?'return safe(a.person_id)':'return request.auth != null && request.auth.uid == uid';
  if(!body.includes(anchor))throw Error('AUTH_PREDICATE_NOT_FOUND');
  const variable=name.includes('membership')?'a':'account';
  body=body.replace(anchor,anchor+' && '+predicate.replaceAll('account.',variable+'.'));
  return body;
 };
 return "rules_version = '2';\nservice cloud.firestore {\n"+scope('./firestore.integration.rules')+'\n'+scope('./firestore.membership-admin-lab.rules')+'\n}';
}
