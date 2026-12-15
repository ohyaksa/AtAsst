// Local read-only backup recovery readiness. No Firebase I/O, no recovery
// authority, no credentials or sensitive values in the returned summary.
import {inspectTypedArchive} from './atasst-operational-archive-xlsx-candidate.mjs';
const check=(x,c)=>{if(!x)throw Error(c)};
const field=(d,k)=>d?.value?.[0]==='map'?d.value[1].find(p=>p[0]===k)?.[1]:undefined;
const val=(d,k)=>field(d,k)?.[1];
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,'0')).join('');
export async function inspectArchiveRecoveryReadiness(parsed,{stillCurrent=()=>true}={}){
 check(parsed?.verified===true&&parsed.operationalRestoreAllowed===false&&['3.0','3.1','3.2'].includes(parsed.specVersion),'ARCHIVE_VERIFIED_FILE_REQUIRED');
 check(stillCurrent(),'ARCHIVE_SESSION_CHANGED');
 const {manifest:m,documents:rows}=await inspectTypedArchive(parsed.archive);check(stillCurrent(),'ARCHIVE_SESSION_CHANGED');
 check(JSON.stringify(m)===JSON.stringify(parsed.manifest),'ARCHIVE_MANIFEST_CHANGED');
 const by=new Map(rows.map(d=>[d.path,d])),checks=[],add=(key,status,count)=>checks.push({key,status,count});
 const roots=Object.keys(m.collection_counts),missingParents=new Set(),references=[];
 function walk(v){if(v[0]==='reference')references.push(v[1]);if(v[0]==='array')for(const a of v[1])walk(a);if(v[0]==='map')for(const [,a] of v[1])walk(a);}
 for(const d of rows){const p=d.path.split('/');for(let n=2;n<p.length;n+=2){const ancestor=p.slice(0,n).join('/');if(!by.has(ancestor))missingParents.add(ancestor);}walk(d.value);}
 add('documentInventory','VERIFIED',rows.length);
 add('missingParents','INFORMATION',missingParents.size);
 add('externalOrAbsentReferences','REVIEW',references.filter(p=>!by.has(p)).length);
 const source=by.get('sourceImportState/current'),talk=by.get('publicTalkState/current'),catalog=by.get('publicTalkCatalogAnchor/current');
 const pointer=async(d,root,schema)=>{
  if(!d)return 'ABSENT';
  const h=val(d,'sha256'),raw=by.get(root+'/'+h),payload=val(raw,'payload_json'),r=val(d,'revision');
  if(!sha(h)||!['number','int64'].includes(field(d,'revision')?.[0])||!/^([1-9]\d*)$/.test(r??'')||val(raw,'schema')!==schema||val(raw,'sha256')!==h||typeof payload!=='string'||await hash(payload)!==h)return 'BLOCKED';
  try{if(JSON.parse(payload).schema!==schema)return 'BLOCKED';}catch{return 'BLOCKED';}
  return 'VERIFIED';
 };
 const sourceStatus=await pointer(source,'sourceImportBatches','atasst-private-source-v1'),talkStatus=await pointer(talk,'publicTalkVersionBatches','atasst-public-talk-v1');
 check(stillCurrent(),'ARCHIVE_SESSION_CHANGED');add('sourcePointer',sourceStatus,source?1:0);
 let joined=talkStatus;
 if(talk&&talkStatus==='VERIFIED'){
  const h=val(talk,'sha256'),raw=by.get('publicTalkVersionBatches/'+h),cat=val(talk,'catalog_sha256');
  if(sourceStatus!=='VERIFIED'||val(talk,'source_sha256')!==val(source,'sha256')||val(talk,'source_revision')!==val(source,'revision')||!sha(cat)||val(raw,'catalog_sha256')!==cat||val(catalog,'sha256')!==cat||val(catalog,'schema')!=='atasst-public-talk-catalog-anchor-v1')joined='BLOCKED';
 }
 add('talkBinding',joined,talk?1:0);
 const activity=by.get('sparkSourceActivity/current');
 const idle=activity?.value?.[0]==='map'&&JSON.stringify(field(activity,'schema'))===JSON.stringify(['string','spark-source-activity-v1'])&&
  JSON.stringify(field(activity,'active_meeting_id'))==='["null"]'&&JSON.stringify(field(activity,'active_revision_id'))==='["null"]';
 add('activity',activity?idle?'VERIFIED':'BLOCKED':'ABSENT',activity?1:0);
 const cursor=by.get('phonePreparationState/bootstrap'),authority=by.get('phonePreparationAuthority/current');
 add('initialRegistration',cursor||authority?(val(cursor,'ready')===true&&authority&&val(cursor,'job')===val(authority,'job')&&val(cursor,'next')===val(authority,'count')?'VERIFIED':'BLOCKED'):'ABSENT',cursor||authority?1:0);
 const accounts=rows.filter(d=>/^userAccounts\/[^/]+$/.test(d.path));
 const invalid=accounts.filter(d=>{const p=by.get('people/'+val(d,'person_id')),uid=d.path.split('/')[1];return !p||val(p,'user_account_uid')!==uid||!['MASTER_ADMIN','ADMIN'].includes(val(d,'role'))||!['ACTIVE','SUSPENDED'].includes(val(d,'account_status'))||(val(d,'account_status')==='ACTIVE'&&val(p,'is_active')!==true);});
 add('accountLinks',accounts.length?invalid.length?'BLOCKED':'VERIFIED':'ABSENT',accounts.length);
 add('authCredentials','EXCLUDED',0);
 add('securityRulesAndIndexes','EXCLUDED',0);
 // A valid file does not prove that every live document was collected, that
 // target is empty, or that Firebase Authentication can be restored.
 add('liveCompleteness','UNVERIFIED',0);add('targetAuthority','UNVERIFIED',0);
 check(stillCurrent(),'ARCHIVE_SESSION_CHANGED');
 return {schema:'atasst-archive-recovery-readiness-v1',specVersion:parsed.specVersion,documentCount:rows.length,rootCount:roots.length,collectionCounts:Object.entries(m.collection_counts).map(([collection,count])=>({collection,count})),checks,blockingCount:checks.filter(x=>x.status==='BLOCKED').length,fileIntegrityVerified:true,liveCompletenessVerified:false,targetVerified:false,writes:0,operationalRestoreAllowed:false};
}
export function renderArchiveRecoveryReadiness(parent,{make,button,checkRole,authorized,stillCurrent=()=>true,intake=globalThis.AtSourceIntake105}){
 const box=make('section'),file=make('input'),status=make('p','백업 파일을 선택하세요.','at-intake-status'),out=make('div');
 file.type='file';file.accept='.xlsx';file.setAttribute('aria-label','복원 준비 검증 파일');
 const active=()=>box.isConnected&&authorized()&&stillCurrent();
 let generation=0,busy=false;
 const verify=button('백업 복원 준비 검증',async()=>{
  if(busy||!active())return;const chosen=file.files?.[0],n=++generation,alive=()=>active()&&generation===n&&file.files?.[0]===chosen;
  if(!chosen||!/\.xlsx$/i.test(chosen.name)||chosen.size>80*1024*1024){status.textContent='전체 DB 백업 .xlsx 파일을 선택하세요.';return;}
  busy=true;verify.disabled=true;out.replaceChildren();status.textContent='파일 내부 검증 중 · 서버 저장 없음';
  try{
   await checkRole();if(!alive())return;
   const parsed=await intake.readXlsx(await chosen.arrayBuffer(),null,{operationalArchive:true});if(!alive())return;
   const result=await inspectArchiveRecoveryReadiness(parsed,{stillCurrent:alive});await checkRole();if(!alive())return;
   status.textContent='파일 무결성 확인 · '+result.documentCount+'문서 · '+result.rootCount+'개 최상위 컬렉션';
   const labels={documentInventory:'문서 목록',missingParents:'상위 문서 없는 경로 (정상일 수 있음)',externalOrAbsentReferences:'미포함 참조 (확인 필요)',sourcePointer:'기초자료 원본 연결',talkBinding:'공개강연 원본 연결',activity:'집회 종료 상태',initialRegistration:'최초 등록 완료 상태',accountLinks:'계정 연결',authCredentials:'인증 비밀정보',securityRulesAndIndexes:'Rules 및 인덱스',liveCompleteness:'운영 전체 자료 수집 여부',targetAuthority:'복원 대상 및 쓰기 권한'};
   const names={VERIFIED:'확인',BLOCKED:'차단',ABSENT:'미포함',INFORMATION:'참고',REVIEW:'검토',EXCLUDED:'백업 제외',UNVERIFIED:'미확인'};
   for(const c of result.checks)out.append(make('p',labels[c.key]+' · '+names[c.status]+' · '+c.count+'건'));
   out.append(make('p','운영 복원 불가 · '+result.blockingCount+'개 내부 차단 항목 · 서버 쓰기 0회','hint'));
  }catch(e){if(alive())status.textContent='백업 검증 실패 · 복원 금지: '+String(e.message).slice(0,130);}
  finally{busy=false;if(active())verify.disabled=false;}
 });
 file.onchange=()=>{generation++;out.replaceChildren();status.textContent='선택한 파일은 아직 검증되지 않았습니다.';};
 box.append(make('h4','전체 DB 백업 파일 복원 준비'),make('p','파일 내부 확인 전용. 실제 DB 복원 및 인증 계정 복구가 아닙니다.','hint'),file,verify,status,out);parent.append(box);return box;
}
