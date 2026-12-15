// Demo-only typed REST ticket preparation. No privileged credential or
// network access; trusted provisioning of the packet is a separate gate.
import {prepareManagedRecoveryPlanLab,classifyManagedRecoveryPath} from './atasst-managed-recovery-plan-candidate.mjs';
const check=(x,c)=>{if(!x)throw Error(c)},enc=new TextEncoder();
const project='demo-atasst-recovery-authority',root='projects/'+project+'/databases/(default)/documents/';
const pathOK=p=>typeof p==='string'&&p.split('/').length%2===0&&p.split('/').every(s=>s&&s!=='.'&&s!=='..'&&s!=='*'&&!/[\x00-\x1f\x7f]/.test(s));
const size=x=>enc.encode(JSON.stringify(x)).length;
function mapFields(entries,depth){return Object.fromEntries(entries.map(([k,v])=>[k,value(v,depth+1)]));}
function value(v,depth){
 check(depth<=40,'RECOVERY_TICKET_DEPTH');const [tag,a,b]=v;
 switch(tag){
 case 'null':return {nullValue:null};
 case 'bool':return {booleanValue:a};
 case 'string':return {stringValue:a};
 case 'int64':return {integerValue:a};
 // Legacy number archives cannot establish original integer vs double.
 // Safe integers use integer, fractional/special values use double.
 case 'number':{const n=Number(a);return Number.isSafeInteger(n)&&a!=='-0'?{integerValue:a}:{doubleValue:['NaN','Infinity','-Infinity','-0'].includes(a)?a==='-0'?-0:a:n};}
 case 'timestamp':{check(Number(a)>=-62135596800&&Number(a)<=253402300799&&b%1000===0,'RECOVERY_TICKET_TIMESTAMP_PRECISION');return {timestampValue:new Date(Number(a)*1000).toISOString().slice(0,19)+'.'+String(b).padStart(9,'0')+'Z'};}
 case 'geopoint':return {geoPointValue:{latitude:a,longitude:b}};
 case 'reference':check(pathOK(a),'RECOVERY_TICKET_REFERENCE');return {referenceValue:root+a};
 case 'bytes':return {bytesValue:a};
 case 'array':return {arrayValue:{values:a.map(x=>value(x,depth+1))}};
 case 'map':return {mapValue:{fields:mapFields(a,depth)}};
 default:throw Error('RECOVERY_TICKET_TYPE');
 }
}
export async function prepareRecoveryTicketPacketLab({planOptions,ownerUid,minAuthTime,expiresAt,confirmed=false,stillCurrent=()=>true,maxTicketBytes=700*1024}={}){
 check(confirmed===true&&planOptions?.targetProject===project&&typeof ownerUid==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(ownerUid),'RECOVERY_TICKET_DEMO_CONFIRMATION');
 check(Number.isSafeInteger(minAuthTime)&&minAuthTime>=0&&typeof expiresAt==='string'&&Number.isFinite(Date.parse(expiresAt))&&new Date(expiresAt).toISOString()===expiresAt,'RECOVERY_TICKET_TIME');
 check(Number.isSafeInteger(maxTicketBytes)&&maxTicketBytes>=1024&&maxTicketBytes<=700*1024,'RECOVERY_TICKET_LIMIT');
 const plan=await prepareManagedRecoveryPlanLab({...planOptions,confirmed:true,stillCurrent});
 check(plan.localPlanVerified,'RECOVERY_TICKET_PLAN_BLOCKED');
 const rows=plan.batches.filter(b=>['DATA_CREATE_ONLY','POINTER_CREATE_ONLY'].includes(b.stage)).flatMap(b=>b.rows);
 const archiveSha=plan.planHeader.archiveSha,planSha=plan.planSha,total=rows.length;
 check(total>0&&total<=10000,'RECOVERY_TICKET_COUNT');
 const tickets=rows.map((row,index)=>{
  check(pathOK(row.path)&&['DATA_CREATE_ONLY','POINTER_CREATE_ONLY'].includes(classifyManagedRecoveryPath(row.path)),'RECOVERY_TICKET_PATH');
  const payload=mapFields(row.value[1],0),fields={schema:{stringValue:'atasst-recovery-ticket-lab-v1'},index:{integerValue:String(index)},archiveSha:{stringValue:archiveSha},planSha:{stringValue:planSha},target:{referenceValue:root+row.path},payload:{mapValue:{fields:payload}}};
  const ticket={name:root+'recoveryTicketsLab/'+index,fields};
  check(size(ticket)<=maxTicketBytes,'RECOVERY_TICKET_CAPACITY');return ticket;
 });
 const authority={name:root+'recoveryAuthorityLab/current',fields:{schema:{stringValue:'atasst-recovery-authority-lab-v1'},ownerUid:{stringValue:ownerUid},sourceProject:{stringValue:plan.planHeader.sourceProject},targetProject:{stringValue:project},archiveSha:{stringValue:archiveSha},planSha:{stringValue:planSha},minAuthTime:{integerValue:String(minAuthTime)},enabled:{booleanValue:true},total:{integerValue:String(total)},expiresAt:{timestampValue:expiresAt}}};
 const checkpoint={name:root+'recoveryCheckpointLab/current',fields:checkpointFields({archiveSha,planSha,total,next:0})};
 check(stillCurrent(),'RECOVERY_TICKET_SESSION');
 return {schema:'atasst-recovery-ticket-packet-lab-v1',projectId:project,archiveSha,planSha,total,authority,checkpoint,tickets,authorityDeferred:plan.counts.authorityDeferred,fenceEvidence:plan.counts.fenceEvidence,
  trustedProvisioningVerified:false,targetEmptyVerified:false,operationalRestoreAllowed:false,activationAllowed:false};
}
function checkpointFields({archiveSha,planSha,total,next}){return {schema:{stringValue:'atasst-recovery-authority-cursor-lab-v1'},archiveSha:{stringValue:archiveSha},planSha:{stringValue:planSha},next:{integerValue:String(next)},phase:{stringValue:next===total?'DATA_VERIFIED_AUTHORITY_PENDING':'RESTORING'}};}
export function buildRecoveryRestCommitLab(packet,index){
 check(packet?.schema==='atasst-recovery-ticket-packet-lab-v1'&&packet.projectId===project&&Number.isSafeInteger(index)&&index>=0&&index<packet.total,'RECOVERY_TICKET_COMMIT');
 const ticket=packet.tickets[index],f=ticket?.fields,target=f?.target?.referenceValue;
 check(ticket.name===root+'recoveryTicketsLab/'+index&&f.index.integerValue===String(index)&&f.archiveSha.stringValue===packet.archiveSha&&f.planSha.stringValue===packet.planSha&&target?.startsWith(root)&&pathOK(target.slice(root.length))&&['DATA_CREATE_ONLY','POINTER_CREATE_ONLY'].includes(classifyManagedRecoveryPath(target.slice(root.length))),'RECOVERY_TICKET_BINDING');
 return {writes:[{update:{name:target,fields:f.payload.mapValue.fields},currentDocument:{exists:false}},{update:{name:root+'recoveryCheckpointLab/current',fields:checkpointFields({...packet,next:index+1})},currentDocument:{exists:true}}]};
}
