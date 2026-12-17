// Local packaging only. Does not contact Firebase or deploy. This must be
// run only after the exact site and OAuth client are verified by the owner.
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
export const PROJECT='atasst-auth-test-2026';
export function prepareHostingConfig({site,clientId}={}){
 if(typeof site!=='string'||!/^[a-z0-9][a-z0-9-]{2,61}[a-z0-9]$/.test(site)||site===PROJECT||!site.startsWith('atasst-rules-'))throw Error('DEDICATED_SITE_REQUIRED');
 if(typeof clientId!=='string'||!/^[0-9]+-[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(clientId))throw Error('DEDICATED_OAUTH_CLIENT_REQUIRED');
 return {site,clientId,origin:'https://'+site+'.web.app'};
}
export async function buildPackage({site,clientId,outDir}){
 const c=prepareHostingConfig({site,clientId});
 const src=fileURLToPath(new URL('../operator-rules-diagnostic/',import.meta.url));
 const headers=JSON.parse(await readFile(join(src,'hosting-headers.review.json'),'utf8'));
 const names=['index.html','app.mjs','readonly-rules.mjs','style.css'];
 if(JSON.stringify(headers.publicFiles)!==JSON.stringify(names))throw Error('FILE_ALLOWLIST_CHANGED');
 const files=await Promise.all(names.map(async name=>[name,await readFile(join(src,name),'utf8')]));
 const app=files.find(([name])=>name==='app.mjs');
 const anchor="const approvedOrigin='',clientId='';";
 if(app[1].split(anchor).length!==2)throw Error('CONFIG_ANCHOR_CHANGED');
 app[1]=app[1].replace(anchor,()=> 'const approvedOrigin='+JSON.stringify(c.origin)+',clientId='+JSON.stringify(c.clientId)+';');
 if(typeof outDir!=='string'||!outDir.trim())throw Error('OUTPUT_REQUIRED');
 const out=resolve(outDir);await mkdir(out,{recursive:false});await mkdir(join(out,'public'));
 for(const [name,content] of files)await writeFile(join(out,'public',name),content,{flag:'wx'});
 const config={hosting:{site:c.site,public:'public',headers:[{source:'**',headers:headers.headers}]}};
 await writeFile(join(out,'firebase.json'),JSON.stringify(config,null,2)+'\n',{flag:'wx'});
 return {project:PROJECT,site:c.site,origin:c.origin,publicFiles:names,deployPerformed:false,ownershipVerified:false,iamVerified:false};
}
