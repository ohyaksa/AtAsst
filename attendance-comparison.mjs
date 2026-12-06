/* Read-only comparison and finalization planning. NOT a canonical writer.
   Mode 1 cannot establish regular/guest identity. Guest zone allocation remains unknown. */
import {guestTotals} from './attendance-mode-store.mjs';
const count=x=>Number.isSafeInteger(x)&&x>=0&&x<=9999;
const assert=(x,msg)=>{if(!x)throw Error(msg);};
const zones=['platform','left','center','right','other'];
export const GUEST_CATEGORIES=Object.freeze([
 ['SPECIAL_PIONEER_COUPLE','순감부부'],['MINISTRY_SCHOOL_STUDENT','전파자학교학생'],['PUBLIC_SPEAKER','공강연사'],['VISITOR_FROM_OTHER_CONGREGATION','타회중 방문'],['INTERESTED_PERSON','관심자'],['OTHER','기타']
].map(Object.freeze));
const zoneOf=k=>['stage','podium','auxpodium'].includes(k)?'platform':['left','center','right'].includes(k)?k:['sound','mic','attendant','eldersOther'].includes(k)?'other':null;
export function summarizeMode(n,record,source){
 assert([1,2,3].includes(n)&&record?.mode===n,'INVALID_MODE');
 const zeros=()=>Object.fromEntries(zones.map(k=>[k,0]));
 if(n===1){assert(record.counts?.length===6&&record.counts.every(count),'INVALID_COUNTS');const z=Object.fromEntries(zones.map((k,i)=>[k,record.counts[i]])),inPerson=record.counts.slice(0,5).reduce((a,b)=>a+b,0),zoom=record.counts[5];return {mode:n,ready:record.countRevision>0,inPerson,zoom,total:inPerson+zoom,zones:z,regular:null,guest:null,people:null,missing:null};}
 assert(Array.isArray(source?.people)&&source.people.length>0&&record.values instanceof Map,'INVALID_ROSTER');
 const ids=new Set(source.people.map(p=>p.person_id));assert(ids.size===source.people.length,'DUPLICATE_PERSON');
 const seats=new Map((source.seats??[]).map(s=>[s.seat_id,zoneOf(s.kind)])),people=new Map(),used=new Set(),z=zeros();
 let inPerson=0,zoom=0,absent=0,missing=0;
 for(const k of record.values.keys())assert(ids.has(k),'UNKNOWN_PERSON');
 for(const id of ids){const v=record.values.get(id);if(v==null||v==='UNSELECTED'){missing++;continue;}let status=v;if(n===3&&v!=='ZOOM'&&v!=='ABSENT'){assert(seats.get(v)&&!used.has(v),'INVALID_OR_DUPLICATE_SEAT');used.add(v);z[seats.get(v)]++;status='IN_PERSON';}assert(['IN_PERSON','ZOOM','ABSENT'].includes(status),'INVALID_STATUS');people.set(id,status);if(status==='IN_PERSON')inPerson++;else if(status==='ZOOM')zoom++;else absent++;}
 const regular={inPerson,zoom,absent,total:inPerson+zoom};
 // Legacy mode2 total or explicit category details; never infer an absent aggregate.
 const details=record.guestCounts??null;
 if(details!=null){const totals=guestTotals(details);assert(record.counts?.length===2&&totals.every((v,i)=>v===record.counts[i]),'GUEST_TOTAL_MISMATCH');}
 const guest=(n===2&&record.countRevision>0)||details!=null?(assert(record.counts?.length===2&&record.counts.every(count),'INVALID_GUEST_COUNTS'),{inPerson:record.counts[0],zoom:record.counts[1],...(details!=null?{categories:GUEST_CATEGORIES.map(([id,label],i)=>({id,label,inPerson:details[i*2],zoom:details[i*2+1]}))}:{})}):null;
 const combined=guest?{inPerson:inPerson+guest.inPerson,zoom:zoom+guest.zoom}:null;
 return {mode:n,ready:missing===0&&record.countRevision>0,regular,guest,people,missing,zones:n===3?z:null,inPerson:combined?.inPerson??null,zoom:combined?.zoom??null,total:combined?combined.inPerson+combined.zoom:null};
}
export function compareSavedModes(selected,records,source){
 assert(Array.isArray(selected)&&selected.length>0&&selected.length<=3&&new Set(selected).size===selected.length&&selected.every(n=>[1,2,3].includes(n)),'INVALID_SELECTED_MODES');
 const modes=[...selected].sort(),summaries=Object.fromEntries(modes.map(n=>[n,summarizeMode(n,records[n],source)])),checks=[];
 const add=(pair,label,a,b)=>checks.push({pair,label,a,b,state:a==null||b==null?'PENDING':a===b?'MATCH':'MISMATCH'});
 for(const n of modes)if(!summaries[n].ready)add(String(n),'입력 미완료',null,null);
 for(let i=0;i<modes.length;i++)for(let j=i+1;j<modes.length;j++){const x=modes[i],y=modes[j],a=summaries[x],b=summaries[y],pair=x+'+'+y;if(x===1&&!a.ready||y===1&&!b.ready||a.missing>0||b.missing>0)continue;
  for(const [k,label] of [['inPerson','대면'],['zoom','줌'],['total','총 참석']])add(pair,label,a[k],b[k]);
  if(x===1&&y===3){for(const k of zones)add(pair,'구역 '+k,a.zones[k],b.guest?.inPerson===0?b.zones[k]:null);} // No fabricated guest zone.
  if(x===2&&y===3){let diff=0;for(const [p,v] of a.people)if(b.people.get(p)!==v)diff++;add(pair,'성원별 불일치 건수',diff,0);add(pair,'임시 대면',a.guest?.inPerson,b.guest?.inPerson);add(pair,'임시 줌',a.guest?.zoom,b.guest?.zoom);if(a.guest?.categories&&b.guest?.categories)for(let i=0;i<GUEST_CATEGORIES.length;i++){add(pair,GUEST_CATEGORIES[i][1]+' 대면',a.guest.categories[i].inPerson,b.guest.categories[i].inPerson);add(pair,GUEST_CATEGORIES[i][1]+' 줌',a.guest.categories[i].zoom,b.guest.categories[i].zoom);}}
 }
 return {state:checks.some(c=>c.state==='MISMATCH')?'MISMATCH':checks.some(c=>c.state==='PENDING')?'PENDING':modes.length===1?'SINGLE':'MATCH',checks,summaries,official:false};
}
// Never derive a CLOSED record from a preview. Trusted finalization contract is a separate gate.
export function assessFinalization(comparison,{modeSelectionApproved=false,serverFrozen=false,guestContractApproved=false,canonicalContractApproved=false}={}){
 const blockers=[];if(!['MATCH','SINGLE'].includes(comparison.state))blockers.push('COMPARISON_INCOMPLETE');if(!modeSelectionApproved)blockers.push('MODE_SELECTION_NOT_CONFIRMED');if(!serverFrozen)blockers.push('SERVER_SNAPSHOT_NOT_FROZEN');if(!guestContractApproved)blockers.push('GUEST_CONTRACT_PENDING');if(!canonicalContractApproved)blockers.push('CANONICAL_CONTRACT_PENDING');return {eligibleForTrustedFinalizer:blockers.length===0,blockers,official:false};
}
// Statistics are aggregate-only, latest CLOSED per meeting. A new OPEN revision must not displace an older CLOSED.
export function periodSummary(rows,from,to,view='all'){
 assert(['all','regular'].includes(view)&&/^\d{4}-\d{2}-\d{2}$/.test(from)&&/^\d{4}-\d{2}-\d{2}$/.test(to)&&from<=to,'INVALID_PERIOD');
 const latest=new Map();for(const r of rows){if(r.state!=='CLOSED'||r.meeting_date<from||r.meeting_date>to)continue;assert(typeof r.meeting_id==='string'&&Number.isSafeInteger(r.revision_no)&&r.revision_no>0,'INVALID_CLOSED');const old=latest.get(r.meeting_id);if(!old||old.revision_no<r.revision_no)latest.set(r.meeting_id,r);else if(old.revision_no===r.revision_no)throw Error('DUPLICATE_CLOSED_REVISION');}
 const result={meetingCount:latest.size,inPerson:0,zoom:0,total:0,absent:0};for(const r of latest.values()){const x=r.summary?.[view];assert(x&&['inPerson','zoom','absent'].every(k=>count(x[k])),'SUMMARY_UNAVAILABLE');for(const k of ['inPerson','zoom','absent'])result[k]+=x[k];}result.total=result.inPerson+result.zoom;return result;
}

// Preferred-record preview is separate from independent comparison and canonical writes.
export function resolvePriorityPreview(selected,records,source){
 const independent=compareSavedModes(selected,records,source),priority=[3,2,1].filter(n=>selected.includes(n)),highest=priority[0];
 const result={priority,preferredMode:highest,official:false,people:new Map(),conflicts:[],pendingSeats:[],unselected:[],regular:null,guest:null,guestSource:null,totals:null,zones:null,blockers:[]};
 if(highest===1){const a=independent.summaries[1];if(a.ready){result.totals={inPerson:a.inPerson,zoom:a.zoom,total:a.total};result.zones={...a.zones};}else result.blockers.push('MODE1_NOT_SAVED');result.blockers.push('NO_PERSON_LEVEL_SOURCE');return result;}
 const s2=independent.summaries[2],s3=independent.summaries[3],seats=new Map((source.seats??[]).map(s=>[s.seat_id,s.kind]));
 const regular={inPerson:0,zoom:0,absent:0,total:0};
 for(const p of source.people){const id=p.person_id,v3=s3?.people.get(id),v2=s2?.people.get(id);
  if(v3&&v2&&v3!==v2)result.conflicts.push({personId:id,preferredMode:3,mode3:v3,mode2:v2});
  const status=v3??v2;if(!status){result.unselected.push(id);continue;}
  const raw=v3?records[3].values.get(id):null,seatId=v3==='IN_PERSON'&&seats.has(raw)?raw:null;
  result.people.set(id,{status,sourceMode:v3?3:2,seatId});
  if(status==='IN_PERSON'){regular.inPerson++;if(highest===3&&!seatId)result.pendingSeats.push(id);}else if(status==='ZOOM')regular.zoom++;else regular.absent++;
 }
 regular.total=regular.inPerson+regular.zoom;result.regular=regular;
 if(s3?.guest&&records[3].countRevision>0){result.guest={...s3.guest};result.guestSource=3;}else if(s2?.guest&&records[2].countRevision>0){result.guest={...s2.guest};result.guestSource=2;}
 if(result.unselected.length)result.blockers.push('UNSELECTED_PERSONS');
 if(result.pendingSeats.length)result.blockers.push('SEAT_ASSIGNMENT_PENDING');
 if(result.conflicts.length)result.blockers.push('INDEPENDENT_RECORD_CONFLICT');
 if(highest===3&&result.guestSource!==3)result.blockers.push('MODE3_GUEST_CONTRACT_PENDING');
 if(!result.guest)result.blockers.push('GUEST_TOTAL_UNCONFIRMED');
 if(!result.unselected.length&&result.guest){const inPerson=regular.inPerson+result.guest.inPerson,zoom=regular.zoom+result.guest.zoom;result.totals={inPerson,zoom,total:inPerson+zoom};}
 if(independent.state==='MISMATCH')result.blockers.push('MODE_COMPARISON_MISMATCH');
 return result;
}
