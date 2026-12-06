// Version 2 is a development contract. Individual rows represent observed roster members only.
import {GUEST_CATEGORIES} from '../attendance-comparison.mjs';
import {SUMMARY_KEYS} from './canonical-close.mjs';

const requireValue=(ok,reason)=>{if(!ok)throw Error(reason);};
const validCount=n=>Number.isSafeInteger(n)&&n>=0;
const validId=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(s);
const blank=()=>Object.fromEntries(SUMMARY_KEYS.map(key=>[key,null]));
const spaces={stage:'PLATFORM',podium:'PLATFORM',auxpodium:'PLATFORM',left:'AUDIENCE',center:'AUDIENCE',right:'AUDIENCE',sound:'OTHER_SPACE',mic:'OTHER_SPACE',attendant:'OTHER_SPACE',eldersOther:'OTHER_SPACE'};

function day(value){
 if(typeof value!=='string'){
  requireValue(typeof value?.toMillis==='function'&&value.nanoseconds===0,'INVALID_MEMBERSHIP_DATE');
  const kst=new Date(value.toMillis()+9*3600000).toISOString();
  requireValue(kst.endsWith('T00:00:00.000Z'),'INVALID_MEMBERSHIP_DATE');
  value=kst.slice(0,10);
 }
 requireValue(/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value,'INVALID_MEMBERSHIP_DATE');
 return value;
}

export function buildModeItems(candidate,{items,memberships,groups,source,meetingDate},correction){
 const prior=new Map(items.map(item=>[item.person_id,item]));
 const people=new Map(source.people.map(p=>[p.person_id,p]));
 const seats=new Map(source.seats.map(s=>[s.seat_id,s.kind]));
 const groupIds=new Set(groups.map(g=>g.group_id));
 requireValue(groupIds.size===groups.length&&groupIds.size<=150,'INVALID_GROUPS');
 requireValue(candidate.person_statuses.length===(candidate.preferred_mode===1?0:people.size),'PERSON_MANIFEST_MISMATCH');
 requireValue(correction?prior.size===candidate.person_statuses.length:prior.size===0,'CORRECTION_MANIFEST_MISMATCH');
 return candidate.person_statuses.map(status=>{
  const p=people.get(status.person_id),history=memberships.filter(h=>h.person_id===status.person_id);
  const matches=history.filter(h=>{
   const start=day(h.valid_from),end=h.valid_to===null?null:day(h.valid_to);
   requireValue(validId(h.membership_id)&&validId(h.group_id)&&(end===null||start<end),'INVALID_MEMBERSHIP_HISTORY');
   return start<=meetingDate&&(end===null||meetingDate<end);
  });
  requireValue(matches.length===1&&groupIds.has(matches[0].group_id),'MEMBERSHIP_AT_MEETING_UNRESOLVED');
  requireValue(p&&typeof p.display_name==='string'&&p.display_name.trim()&&p.display_name.length<=300&&validId('person_'+p.person_id),'INVALID_PERSON');
  const h=matches[0],old=prior.get(p.person_id);
  if(correction)requireValue(old?.participant_type==='PERSON'&&old.participant_key==='person_'+p.person_id&&old.membership_id_at_meeting===h.membership_id&&old.group_id_at_meeting===h.group_id,'HISTORICAL_MEMBERSHIP_CHANGED');
  const seat=status.seatId,space=seat?spaces[seats.get(seat)]:null;
  requireValue(['ZOOM','IN_PERSON','ABSENT'].includes(status.status)&&(seat?status.status==='IN_PERSON'&&space:status.status!=='IN_PERSON'||candidate.preferred_mode===2),'INVALID_OBSERVED_POSITION');
  return {...(old??{participant_type:'PERSON',participant_key:'person_'+p.person_id,person_id:p.person_id,display_name:p.display_name,group_id_at_meeting:h.group_id,membership_id_at_meeting:h.membership_id,snapshot_state:'RESOLVED'}),
   attendance_status:status.status,space,seat_id:space==='AUDIENCE'?seat:null};
 });
}

export function modeSummary(candidate,items){
 const all={...blank(),in_person_count:candidate.totals.inPerson,zoom_count:candidate.totals.zoom};
 const mode=candidate.preferred_mode;
 let regular=null;
 if(mode!==1){
  regular={...blank(),item_count:items.length,in_person_count:candidate.regular.inPerson,zoom_count:candidate.regular.zoom,absent_count:candidate.regular.absent,unconfirmed_count:0};
  all.absent_count=regular.absent_count;all.unconfirmed_count=0;
  if(mode===3){
   const inPerson=items.filter(i=>i.attendance_status==='IN_PERSON');
   for(const [key,space] of [['audience_count','AUDIENCE'],['platform_count','PLATFORM'],['other_space_count','OTHER_SPACE']])regular[key]=inPerson.filter(i=>i.space===space).length;
   regular.audience_seat_assigned_count=regular.audience_count;regular.audience_seat_unassigned_count=0;
   if(candidate.guest.inPerson===0)for(const key of SUMMARY_KEYS.slice(5))all[key]=regular[key];
  }
 }else{
  const counts=candidate.snapshot.evidence.find(e=>e.mode===1).aggregate.counts;
  all.platform_count=counts[0];all.audience_count=counts[1]+counts[2]+counts[3];all.other_space_count=counts[4];
 }
 const result={schema_version:2,preferred_mode:mode,all,regular,guest:candidate.guest};
 validateModeSummary(result);return result;
}

export function validateModeSummary(s){
 const ok=v=>v&&SUMMARY_KEYS.every(k=>v[k]===null||validCount(v[k]));
 requireValue([1,2,3].includes(s.preferred_mode)&&ok(s.all)&&validCount(s.all.in_person_count)&&validCount(s.all.zoom_count)&&s.all.item_count===null,'INVALID_MODE_SUMMARY');
 if(s.preferred_mode===1){
  requireValue(s.regular===null&&s.guest===null&&s.all.absent_count===null&&s.all.unconfirmed_count===null&&s.all.audience_seat_assigned_count===null&&s.all.audience_seat_unassigned_count===null,'AGGREGATE_ONLY_SUMMARY');
  requireValue(['audience_count','platform_count','other_space_count'].every(k=>validCount(s.all[k]))&&s.all.audience_count+s.all.platform_count+s.all.other_space_count===s.all.in_person_count,'INVALID_ZONE_TOTAL');
  return;
 }
 const r=s.regular,g=s.guest;
 requireValue(ok(r)&&['item_count','in_person_count','zoom_count','absent_count'].every(k=>validCount(r[k]))&&r.unconfirmed_count===0&&r.item_count===r.in_person_count+r.zoom_count+r.absent_count,'INVALID_REGULAR_TOTAL');
 requireValue(validCount(g?.inPerson)&&validCount(g.zoom)&&s.all.in_person_count===r.in_person_count+g.inPerson&&s.all.zoom_count===r.zoom_count+g.zoom&&s.all.absent_count===r.absent_count,'INVALID_GUEST_TOTAL');
 const zoneKeys=SUMMARY_KEYS.slice(5);
 requireValue(s.all.unconfirmed_count===0,'INVALID_UNCONFIRMED_COUNT');
 if(s.preferred_mode===2){
  requireValue(zoneKeys.every(k=>r[k]===null&&s.all[k]===null),'UNOBSERVED_ZONE');
 }else{
  requireValue(zoneKeys.every(k=>validCount(r[k]))&&r.audience_count+r.platform_count+r.other_space_count===r.in_person_count&&r.audience_seat_assigned_count===r.audience_count&&r.audience_seat_unassigned_count===0,'INVALID_REGULAR_ZONES');
  requireValue(zoneKeys.every(k=>s.all[k]===(g.inPerson===0?r[k]:null)),'INVALID_GUEST_ZONES');
 }
 if(g.categories!=null){
  requireValue(Array.isArray(g.categories)&&g.categories.length===6&&g.categories.every((c,i)=>c.id===GUEST_CATEGORIES[i][0]&&validCount(c.inPerson)&&validCount(c.zoom)),'INVALID_GUEST_CATEGORIES');
  for(const key of ['inPerson','zoom'])requireValue(g.categories.reduce((sum,c)=>sum+c[key],0)===g[key],'GUEST_CATEGORY_MISMATCH');
 }
}
