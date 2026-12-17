// Fetch-compatible local server entry point. Runtime creation enforces demo-project and loopback Emulator gates.
import {createReferenceExcelLab} from './reference-excel-lab.mjs';
import {createCandidateRuntime} from './candidate-runtime.mjs';
import {createSparkSeatCycleLab} from './spark-seat-cycle-lab.mjs';
import {createArchiveExportLab} from './archive-export-lab.mjs';
export function createCandidateHandler(config){
 const runtime=createCandidateRuntime(config);
 const routes=new Map([
  ['/attendance/provision',runtime.provisioner.create],['/attendance/preview',runtime.finalization.preview],['/attendance/freeze',runtime.finalization.freeze],
  ['/attendance/complete',runtime.finalization.complete],['/attendance/inspect',runtime.finalization.inspectAttempt],
  ['/attendance/recover',runtime.finalization.recover],['/attendance/rotate',runtime.rotateSeats],
  ['/reopen/start',runtime.reopen.start],['/reopen/copy',runtime.reopen.copy],['/reopen/activate',runtime.reopen.activate],
  ['/admin/inspect',runtime.admin.inspect],['/admin/status',runtime.admin.change],
  ['/admin/reserve',runtime.enrollment.reserve],['/admin/link-disabled',runtime.enrollment.linkDisabled],['/admin/reset',runtime.enrollment.prepareReset],
  ['/admin/temporary',runtime.recoveryReview.recordTemporaryCredential],['/admin/complete',runtime.recoveryReview.complete],['/admin/master-grant',runtime.redeemMasterGrant],
  ['/source/versions',runtime.sourceManagement?.versions],['/source/restore',runtime.sourceManagement?.restore],
  ['/source/appointment',runtime.sourceManagement?.saveAppointment],['/settings/appointment-permission/inspect',runtime.sourceManagement?.inspectAppointmentPermission],['/settings/appointment-permission',runtime.sourceManagement?.setAppointmentPermission]
 ]);
 if(config.lifecycleLab===true){
  // No legacy privileged endpoint is callable in the protected lifecycle lab.
  routes.clear();routes.set('/spark/seat-cycle',createSparkSeatCycleLab({...config,enabled:true}));
 }
 if(config.referenceExcelLab===true){
  if(config.lifecycleLab===true)throw Error('SEPARATE_REFERENCE_LAB');
  for(const [name,action] of Object.entries(createReferenceExcelLab(config)))routes.set('/reference/'+name,action);
 }
 if(config.archiveLab===true){if(config.lifecycleLab||config.phonePreparationLab||config.referenceExcelLab)throw Error('SEPARATE_ARCHIVE_LAB');routes.set('/archive/export',createArchiveExportLab(config));}
 return async request=>{
  const headers={'cache-control':'no-store'},reply=(value,status)=>Response.json(value,{status,headers});
  const url=new URL(request.url);
  if(!['localhost','127.0.0.1','[::1]'].includes(url.hostname))return reply({error:'LOCAL_ONLY'},403);
  const action=routes.get(url.pathname);
  if(!action)return reply({error:'UNKNOWN_ROUTE'},404);
  if(request.method!=='POST')return reply({error:'POST_REQUIRED'},405);
  const token=request.headers.get('authorization')?.match(/^Bearer ([^\s]+)$/)?.[1];
  if(!token)return reply({error:'AUTH_REQUIRED'},401);
  if(request.headers.get('content-type')?.split(';')[0]!=='application/json')return reply({error:'JSON_REQUIRED'},415);
  const chunks=[],reader=request.body?.getReader();let size=0;
  if(!reader)return reply({error:'BODY_REQUIRED'},400);
  try{
   for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>(config.referenceExcelLab===true&&url.pathname.startsWith('/reference/')?8*1024*1024:64000)){await reader.cancel();return reply({error:'BODY_TOO_LARGE'},413);}chunks.push(value);}
   const body=JSON.parse(Buffer.concat(chunks).toString('utf8'));
   if(!body||Array.isArray(body)||typeof body!=='object'||'token' in body)return reply({error:'INVALID_BODY'},400);
   return reply(await action({...body,token}),200);
  }catch(error){
   if(error instanceof SyntaxError)return reply({error:'INVALID_JSON'},400);
   const code=String(error.message);
   return reply({error:/^[A-Z_0-9]{3,80}$/.test(code)?code:'REQUEST_REJECTED'}, /MASTER_REQUIRED|ACTIVE_ACCOUNT_REQUIRED|PERMISSION_REQUIRED|FRESH_AUTH_REQUIRED|PASSWORD_CHANGE_REQUIRED/.test(code)?403:409);
  }
 };
}
