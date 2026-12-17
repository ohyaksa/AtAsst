/* Existing participant/summary contract; does not create identities or assign spaces. */
import {GUEST_CATEGORIES} from '../attendance-comparison.mjs';
const check=(v,code)=>{if(!v)throw Error(code);};
const id=v=>typeof v==='string'&&v.length>0&&v.length<=150&&!/[\\/]/.test(v)&&v.trim()===v;
const validDate=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!Number.isNaN(Date.parse(v))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
export const SUMMARY_KEYS=Object.freeze(['item_count','in_person_count','zoom_count','absent_count','unconfirmed_count','audience_count','platform_count','other_space_count','audience_seat_assigned_count','audience_seat_unassigned_count']);
const categoryIds=new Set(GUEST_CATEGORIES.map(x=>x[0]));
const spaceFor=k=>['stage','podium','auxpodium'].includes(k)?'PLATFORM':['left','center','right'].includes(k)?'AUDIENCE':['sound','mic','attendant','eldersOther'].includes(k)?'OTHER_SPACE':null;
function countRows(items){const r=Object.fromEntries(SUMMARY_KEYS.map(k=>[k,0]));r.item_count=items.length;
 for(const i of items){if(i.attendance_status==='IN_PERSON'){r.in_person_count++;if(i.space==='AUDIENCE'){r.audience_count++;r[i.seat_id==null?'audience_seat_unassigned_count':'audience_seat_assigned_count']++;}else if(i.space==='PLATFORM')r.platform_count++;else r.other_space_count++;}else if(i.attendance_status==='ZOOM')r.zoom_count++;else if(i.attendance_status==='ABSENT')r.absent_count++;else r.unconfirmed_count++;}
 return r;
}
export function validateCanonicalClose(candidate,{items,memberships,groups,source,meetingDate}){
 check(candidate?.preferred_mode!==1,'AGGREGATE_ONLY_CANONICAL_CONTRACT_PENDING');
 check(candidate?.totals&&candidate.regular&&candidate.guest&&candidate.blockers.length===0,'INCOMPLETE_FINALIZATION_INPUT');
 check(validDate(meetingDate)&&meetingDate===candidate.snapshot.meeting_date,'MEETING_DATE_MISMATCH');
 check(Array.isArray(items)&&Array.isArray(memberships)&&Array.isArray(groups)&&Array.isArray(source?.people)&&Array.isArray(source?.seats),'CANONICAL_INPUTS_REQUIRED');
 const expected=new Map(candidate.person_statuses.map(x=>[x.person_id,x])),roster=new Map(source.people.map(x=>[x.person_id,x])),seats=new Map(source.seats.map(x=>[x.seat_id,x]));
 const groupIds=new Set(groups.map(x=>x.group_id)),keys=new Set(),seenPeople=new Set(),seenSeats=new Set(),guestCounts=new Map();
 check(expected.size===candidate.person_statuses.length&&expected.size===roster.size&&groupIds.size===groups.length,'CANONICAL_MANIFEST_MISMATCH');
 for(const i of items){
  check(i&&id(i.participant_key)&&!keys.has(i.participant_key)&&typeof i.display_name==='string'&&i.display_name.trim()&&['IN_PERSON','ZOOM','ABSENT'].includes(i.attendance_status),'INVALID_CANONICAL_ITEM');keys.add(i.participant_key);
  if(i.attendance_status==='IN_PERSON'){
   check(['AUDIENCE','PLATFORM','OTHER_SPACE'].includes(i.space),'IN_PERSON_SPACE_REQUIRED');
   if(i.seat_id!=null){check(i.space==='AUDIENCE'&&seats.has(i.seat_id)&&spaceFor(seats.get(i.seat_id).kind)==='AUDIENCE'&&!seenSeats.has(i.seat_id),'INVALID_OR_DUPLICATE_CANONICAL_SEAT');seenSeats.add(i.seat_id);}
  }else check(i.space==null&&i.seat_id==null,'NON_IN_PERSON_SPACE');
  if(i.participant_type==='PERSON'){
   const e=expected.get(i.person_id);check(e&&roster.has(i.person_id)&&!seenPeople.has(i.person_id)&&i.participant_key==='person_'+i.person_id&&i.guest_attendance_id==null&&i.guest_category==null&&i.attendance_status===e.status,'CANONICAL_PERSON_MISMATCH');seenPeople.add(i.person_id);
   const history=memberships.filter(m=>m.person_id===i.person_id);check(history.every(m=>id(m.membership_id)&&id(m.group_id)&&validDate(m.valid_from)&&(m.valid_to==null||validDate(m.valid_to)&&m.valid_from<m.valid_to)),'INVALID_MEMBERSHIP_HISTORY');
   const matches=history.filter(m=>m.valid_from<=meetingDate&&(m.valid_to==null||meetingDate<m.valid_to));
   check(matches.length===1&&groupIds.has(matches[0].group_id)&&i.snapshot_state==='RESOLVED'&&i.group_id_at_meeting===matches[0].group_id&&i.membership_id_at_meeting===matches[0].membership_id,'MEMBERSHIP_AT_MEETING_UNRESOLVED');
   if(e.seatId){const sp=spaceFor(seats.get(e.seatId)?.kind);check(sp&&i.space===sp&&i.seat_id===(sp==='AUDIENCE'?e.seatId:null),'CANONICAL_POSITION_MISMATCH');}
  }else{
   check(i.participant_type==='GUEST'&&id(i.guest_attendance_id)&&i.participant_key==='guest_'+i.guest_attendance_id&&i.person_id==null&&categoryIds.has(i.guest_category)&&i.snapshot_state==='NOT_APPLICABLE'&&i.group_id_at_meeting==null&&i.membership_id_at_meeting==null&&i.attendance_status!=='ABSENT','CANONICAL_GUEST_MISMATCH');
   const k=i.guest_category+':'+i.attendance_status;guestCounts.set(k,(guestCounts.get(k)??0)+1);
  }
 }
 check(seenPeople.size===expected.size,'CANONICAL_PERSON_MISSING');
 const regular=countRows(items.filter(i=>i.participant_type==='PERSON')),all=countRows(items);
 check(regular.in_person_count===candidate.regular.inPerson&&regular.zoom_count===candidate.regular.zoom&&regular.absent_count===candidate.regular.absent&&all.in_person_count===candidate.totals.inPerson&&all.zoom_count===candidate.totals.zoom&&all.absent_count===regular.absent_count,'CANONICAL_TOTAL_MISMATCH');
 if(candidate.guest.categories){for(const x of candidate.guest.categories)check((guestCounts.get(x.id+':IN_PERSON')??0)===x.inPerson&&(guestCounts.get(x.id+':ZOOM')??0)===x.zoom,'CANONICAL_GUEST_CATEGORY_MISMATCH');}else check(candidate.guest.inPerson===0&&candidate.guest.zoom===0,'GUEST_CATEGORY_UNCONFIRMED');
 return {all,regular};
}
// First close only: mode 3 gives exact positions; verified membership history is mandatory.
// Never synthesize guest identities, seat choices, names, or membership dates.
export function buildInitialMode3Items(candidate,{source,memberships,groups,meetingDate}){
 check(candidate?.preferred_mode===3&&candidate.blockers?.length===0,'MODE3_INITIAL_MAPPING_REQUIRED');
 check(candidate.guest?.inPerson===0&&candidate.guest?.zoom===0&&candidate.guest.categories?.length===6&&candidate.guest.categories.every(x=>x.inPerson===0&&x.zoom===0),'GUEST_IDENTITY_MAPPING_REQUIRED');
 check(validDate(meetingDate)&&candidate.snapshot.meeting_date===meetingDate&&Array.isArray(source?.people)&&source.people.length<=150&&Array.isArray(source?.seats)&&Array.isArray(memberships)&&Array.isArray(groups),'CANONICAL_INPUTS_REQUIRED');
 const people=new Map(source.people.map(x=>[x.person_id,x])),seats=new Map(source.seats.map(x=>[x.seat_id,x]));
 check(people.size===source.people.length&&seats.size===source.seats.length&&candidate.person_statuses?.length===people.size,'CANONICAL_MANIFEST_MISMATCH');
 const items=candidate.person_statuses.map(x=>{
  const p=people.get(x.person_id);check(p&&typeof p.display_name==='string'&&p.display_name.trim().length>0&&p.display_name.length<=300,'CANONICAL_NAME_REQUIRED');
  const history=memberships.filter(m=>m.person_id===x.person_id);
  check(history.every(m=>id(m.membership_id)&&id(m.group_id)&&validDate(m.valid_from)&&(m.valid_to==null||validDate(m.valid_to)&&m.valid_from<m.valid_to)),'INVALID_MEMBERSHIP_HISTORY');
  const matches=history.filter(m=>m.valid_from<=meetingDate&&(m.valid_to==null||meetingDate<m.valid_to));check(matches.length===1,'MEMBERSHIP_AT_MEETING_UNRESOLVED');
  check(['IN_PERSON','ZOOM','ABSENT'].includes(x.status),'CANONICAL_PERSON_MISMATCH');
  const space=x.status==='IN_PERSON'?spaceFor(seats.get(x.seatId)?.kind):null;
  check(x.status==='IN_PERSON'?!!space:x.seatId==null,'CANONICAL_POSITION_MISMATCH');
  return {participant_type:'PERSON',participant_key:'person_'+x.person_id,person_id:x.person_id,guest_attendance_id:null,guest_category:null,display_name:p.display_name,attendance_status:x.status,space,seat_id:space==='AUDIENCE'?x.seatId:null,group_id_at_meeting:matches[0].group_id,membership_id_at_meeting:matches[0].membership_id,snapshot_state:'RESOLVED'};
 });
 validateCanonicalClose(candidate,{items,memberships,groups,source,meetingDate});
 return items;
}
// Reopened mode3 revision only. Keep historical identity/metadata, change observed status/space/seat.
export function buildCorrectedMode3Items(candidate,{items,memberships,groups,source,meetingDate}){
 check(candidate?.preferred_mode===3&&candidate.blockers?.length===0,'MODE3_CORRECTION_REQUIRED');
 check(candidate.guest?.inPerson===0&&candidate.guest?.zoom===0&&candidate.guest.categories?.length===6&&candidate.guest.categories.every(x=>x.inPerson===0&&x.zoom===0),'GUEST_IDENTITY_MAPPING_REQUIRED');
 check(Array.isArray(items)&&items.length===candidate.person_statuses.length&&items.length<=150&&items.every(i=>i?.participant_type==='PERSON'),'CORRECTION_MANIFEST_MISMATCH');
 const byPerson=new Map(candidate.person_statuses.map(x=>[x.person_id,x])),seats=new Map(source.seats.map(x=>[x.seat_id,x]));
 check(byPerson.size===items.length&&new Set(items.map(x=>x.person_id)).size===items.length,'CORRECTION_MANIFEST_MISMATCH');
 const next=items.map(i=>{
  const x=byPerson.get(i.person_id);check(x&&['IN_PERSON','ZOOM','ABSENT'].includes(x.status),'CANONICAL_PERSON_MISMATCH');
  const space=x.status==='IN_PERSON'?spaceFor(seats.get(x.seatId)?.kind):null;
  check(x.status==='IN_PERSON'?!!space:x.seatId==null,'CANONICAL_POSITION_MISMATCH');
  return {...i,attendance_status:x.status,space,seat_id:space==='AUDIENCE'?x.seatId:null};
 });
 validateCanonicalClose(candidate,{items:next,memberships,groups,source,meetingDate});return next;
}
export function groupAttendanceReport(items,groupId){
 check(id(groupId)&&Array.isArray(items),'INVALID_GROUP_REPORT');
 const rows=items.filter(i=>i.participant_type==='PERSON'&&i.group_id_at_meeting===groupId);check(rows.every(i=>i.snapshot_state==='RESOLVED'&&['IN_PERSON','ZOOM','ABSENT'].includes(i.attendance_status)),'GROUP_SNAPSHOT_UNRESOLVED');
 const result={group_id:groupId,inPerson:[],zoom:[],absent:[]},seen=new Set();for(const i of rows){check(id(i.person_id)&&!seen.has(i.person_id)&&typeof i.display_name==='string'&&i.display_name.trim(),'INVALID_GROUP_ITEM');seen.add(i.person_id);result[({IN_PERSON:'inPerson',ZOOM:'zoom',ABSENT:'absent'})[i.attendance_status]].push({person_id:i.person_id,name:i.display_name});}
 for(const k of ['inPerson','zoom','absent'])result[k].sort((a,b)=>a.name.localeCompare(b.name,'ko'));return result;
}
