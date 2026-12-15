// Isolated workbook orchestration. No production enablement, no restore.
// Retain the server reservation on failure, including ambiguous release.
// A verified byte file is exposed only after a confirmed release.
import {scanExactBackupRestLab} from './atasst-managed-backup-rest-candidate.mjs';
import {exportOperationalArchiveWorkbook} from './atasst-operational-archive-xlsx-candidate.mjs';
const check=(v,c)=>{if(!v)throw Error(c)};
export async function createVerifiedBackupWorkbookLab({fence,scanOptions,jobId,confirmed=false,resume=false,createdAt,stillCurrent=()=>true,intake=globalThis.AtSourceIntake105}={}){
 check(scanOptions?.projectId==='demo-atasst-draft-010'&&confirmed===true&&typeof jobId==='string'&&/^[A-Za-z0-9_-]{1,90}$/.test(jobId),'BACKUP_WORKBOOK_DEMO_CONFIRMATION');
 check(typeof fence?.status==='function'&&typeof fence.acquire==='function'&&typeof fence.release==='function'&&typeof intake?.readXlsx==='function'&&typeof intake.compressedArchiveWorkbook==='function','BACKUP_WORKBOOK_ADAPTER');
 check(stillCurrent(),'BACKUP_WORKBOOK_SESSION');
 const lock=resume?await fence.status():await fence.acquire(jobId,{confirmed:true});
 check(lock?.phase==='BACKUP'&&lock.owned===true&&lock.jobId===jobId&&Number.isSafeInteger(lock.version)&&lock.version>0,'BACKUP_WORKBOOK_LOCK');
 const guard=async()=>{check(stillCurrent(),'BACKUP_WORKBOOK_SESSION');const s=await fence.status();check(stillCurrent()&&s?.phase==='BACKUP'&&s.owned===true&&s.jobId===jobId&&s.version===lock.version,'BACKUP_WORKBOOK_LOCK_CHANGED');};
 await guard();
 const scanned=await scanExactBackupRestLab({...scanOptions,readFence:fence.status,lock,stillCurrent});await guard();
 const blob=await exportOperationalArchiveWorkbook(scanned.archive,{createdAt,workbook:intake.compressedArchiveWorkbook});
 await guard();
 const reopened=await intake.readXlsx(await blob.arrayBuffer(),null,{operationalArchive:true});
 check(reopened?.verified===true&&reopened.archive?.sha256===scanned.archive.sha256&&reopened.archive.payload_json===scanned.archive.payload_json&&reopened.manifest?.document_count===scanned.documentCount,'BACKUP_WORKBOOK_ROUNDTRIP');
 await guard();
 const released=await fence.release({...lock,confirmed:true});
 check(stillCurrent()&&released?.phase==='IDLE'&&released.version===lock.version+1,'BACKUP_WORKBOOK_RELEASE_UNKNOWN');
 return {blob,filename:'AtAsst_LAB_'+createdAt.replace(/[:.]/g,'-')+'.xlsx',sha256:scanned.archive.sha256,documentCount:scanned.documentCount,verified:true,liveCompletenessVerified:false,operationalBackupAllowed:false,operationalRestoreAllowed:false};
}
