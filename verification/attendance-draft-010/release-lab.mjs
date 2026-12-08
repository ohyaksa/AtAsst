// Start an ephemeral lab using the integrated candidate Rules and a synthetic roster.
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {combinedRules} from './combined-rules.mjs';
import {attendanceMembershipAuthorityRulesCandidate} from './attendance-membership-authority-rules-candidate.mjs';
import {phonePreparationRules} from './phone-preparation-rules.mjs';
const phoneCheck=process.argv[2]==='--phone-check';
const phone=phoneCheck||process.argv[2]==='--phone-preparation';
const projected=process.argv[2]==='--spark-projected-check';
const combinations=process.argv[2]==='--spark-combinations'||projected;
const spark=process.argv[2]==='--spark-check'||combinations;
const dir=await mkdtemp(join(tmpdir(),'atasst-release-'));
try{
 await writeFile(join(dir,'firestore.rules'),phone?phonePreparationRules():spark?attendanceMembershipAuthorityRulesCandidate():combinedRules());
 const config=JSON.parse(await (await import('node:fs/promises')).readFile(new URL('./firebase.json',import.meta.url),'utf8'));
 config.firestore.rules='firestore.rules';
 await writeFile(join(dir,'firebase.json'),JSON.stringify(config));
 const bin=fileURLToPath(new URL('./node_modules/firebase-tools/lib/bin/firebase.js',import.meta.url));
 const result=spawnSync(process.execPath,[bin,'emulators:exec','--config',join(dir,'firebase.json'),'--only','firestore,auth','--project','demo-atasst-draft-010',phoneCheck?'node seed-release-lab.mjs && node ../browser-102/release-check.mjs':spark?(combinations?'node seed-release-lab.mjs && node ../browser-102/lifecycle-combinations-check.mjs':'node seed-release-lab.mjs && node ../browser-102/lifecycle-check.mjs'):process.argv[2]==='--check'?'node seed-release-lab.mjs && node ../browser-102/release-check.mjs && ATASST_REFERENCE_EXCEL_LAB=1 node ../browser-102/release-check.mjs':'node seed-release-lab.mjs && node local-server.mjs'],{
  cwd:fileURLToPath(new URL('.',import.meta.url)),stdio:'inherit',env:{...process.env,ATASST_PHONE_PREP:phone?'1':'0',ATASST_DRAFT_CONFIRM:'demo-atasst-draft-010',ATASST_LIFECYCLE_LAB:spark?'1':'0',ATASST_COMBINATION_FIXTURE:combinations?'1':'0',ATASST_PROJECTED_FIXTURE:projected?'1':'0'}});
 process.exitCode=result.status??1;
}finally{await rm(dir,{recursive:true,force:true});}
